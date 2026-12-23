package session

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"encoding/json/jsontext"
	jsonv2 "encoding/json/v2"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/desktopidle"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/games"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
)

const secretToken = "token"

type privateFields struct {
	AuthToken      string            `json:"auth_token,case:ignore"`
	AnalyticsToken string            `json:"analytics_token,case:ignore"`
	QoSToken       jsontext.Value    `json:"qos_token,case:ignore"`
	ResumeURL      jsontext.Value    `json:"resume_gateway_url,case:ignore"`
	Token          jsontext.Value    `json:"token,case:ignore"`
	AccessToken    discardedCallData `json:"access_token,case:ignore"`
	RefreshToken   discardedCallData `json:"refresh_token,case:ignore"`
	Code           jsontext.Value    `json:"code,case:ignore"`
	Installation   string            `json:"-"`
	Stream         streamFields      `json:",embed"`
	Public         jsontext.Value    `json:",embed"`
}

type streamFields struct {
	Viewers jsontext.Value `json:"viewer_ids,case:ignore"`
	Reason  jsontext.Value `json:"reason,case:ignore"`
}

type discardedCallData struct{}

func (*discardedCallData) UnmarshalJSONFrom(d *jsontext.Decoder) error {
	return d.SkipValue()
}

type callField[T any] struct {
	set   bool
	value T
}

func (f *callField[T]) UnmarshalJSONFrom(d *jsontext.Decoder) error {
	f.set = true
	return jsonv2.UnmarshalDecode(d, &f.value)
}

func (f callField[T]) MarshalJSON() ([]byte, error) {
	return json.Marshal(f.value)
}

type callFields struct {
	ChannelID    snowflake.ID                      `json:"channel_id"`
	MessageID    callField[snowflake.ID]           `json:"message_id,omitzero"`
	Region       callField[*string]                `json:"region,omitzero"`
	Unavailable  *bool                             `json:"unavailable,omitzero"`
	Ringing      []snowflake.ID                    `json:"ringing,omitzero"`
	OngoingRings callField[map[string]*ringTarget] `json:"ongoing_rings,omitzero"`
}

type ringTarget struct{ caller snowflake.ID }

func (r *ringTarget) UnmarshalJSONFrom(d *jsontext.Decoder) error {
	if d.PeekKind() != '"' {
		return d.SkipValue()
	}
	token, err := d.ReadToken()
	if err != nil {
		return err
	}
	r.caller, _ = snowflake.Parse(token.String())
	return nil
}

func (ringTarget) MarshalJSON() ([]byte, error) { return []byte(`{}`), nil }

func publicCall(d gateway.Dispatch, st *state.State) (json.RawMessage, error) {
	type voiceFields types.VoiceState
	type participant struct {
		voiceFields
		Member discardedCallData `json:"member,omitzero"`
	}
	var call struct {
		callFields
		VoiceStates []participant `json:"voice_states,omitzero"`
	}
	var payload any = &call.callFields
	if d.Type == "CALL_CREATE" {
		payload = &call
	}
	if err := jsonv2.Unmarshal(d.Data, payload); err != nil {
		return nil, err
	}
	voices := call.VoiceStates[:0]
	for _, v := range call.VoiceStates {
		if v.UserID != 0 && v.GuildID == 0 && v.ChannelID != nil && *v.ChannelID == call.ChannelID {
			voices = append(voices, v)
		}
	}
	call.VoiceStates = voices
	if me, ok := st.Me(); ok {
		rings := call.OngoingRings.value
		if ring := rings[me.ID.String()]; ring != nil && st.BlockedOrIgnored(ring.caller) {
			delete(rings, me.ID.String())
		}
	}
	return json.Marshal(payload)
}

func publicProjectChange(d gateway.Dispatch) json.RawMessage {
	if d.Type == "APPLICATION_FRAME_UPDATE" {
		return publicFrameUpdate(d.Data)
	}
	var change struct {
		ProjectID string `json:"project_id"`
		Removed   bool   `json:"removed,omitempty"`
		Project   *struct {
			ID          string       `json:"id"`
			Application snowflake.ID `json:"application_id"`
			Preview     snowflake.ID `json:"preview_application_id"`
		} `json:"project,omitempty"`
	}
	if jsonv2.Unmarshal(d.Data, &change) != nil || change.ProjectID == "" || len(change.ProjectID) > 128 {
		return nil
	}
	if change.Removed {
		change.Project = nil
	} else if change.Project == nil || change.Project.ID != change.ProjectID {
		return nil
	}
	data, _ := json.Marshal(change)
	return data
}

func publicFrameUpdate(raw json.RawMessage) json.RawMessage {
	var update struct {
		Application snowflake.ID `json:"application_id"`
		UpdatedAt   string       `json:"updated_at,omitempty"`
	}
	if jsonv2.Unmarshal(raw, &update) != nil || update.Application == 0 {
		return nil
	}
	if at, err := time.Parse(time.RFC3339Nano, update.UpdatedAt); err == nil {
		update.UpdatedAt = at.UTC().Format(time.RFC3339Nano)
	} else {
		update.UpdatedAt = ""
	}
	data, _ := json.Marshal(update)
	return data
}

func publicSummaryUpdate(raw json.RawMessage) json.RawMessage {
	var scope struct {
		ChannelID snowflake.ID `json:"channel_id"`
		GuildID   snowflake.ID `json:"guild_id"`
	}
	if jsonv2.Unmarshal(raw, &scope) != nil || scope.ChannelID == 0 || scope.GuildID == 0 {
		return nil
	}
	data, _ := json.Marshal(scope)
	return data
}

func takeInstallation(raw jsontext.Value) (experiments json.RawMessage, installation string, err error) {
	var fields struct {
		Installation string         `json:"installation,case:ignore"`
		Public       jsontext.Value `json:",embed"`
	}
	if err := jsonv2.Unmarshal(raw, &fields); err != nil {
		return nil, "", err
	}
	return json.RawMessage(fields.Public), fields.Installation, nil
}

func publicExperiments(raw json.RawMessage) (data json.RawMessage, installation string, err error) {
	var update struct {
		Experiments jsontext.Value `json:"apex_experiments"`
	}
	if err := jsonv2.Unmarshal(raw, &update); err != nil {
		return nil, "", err
	}
	if len(update.Experiments) == 0 {
		return json.RawMessage(`{}`), "", nil
	}
	experiments, installation, err := takeInstallation(update.Experiments)
	if err != nil {
		return nil, "", err
	}
	data, err = json.Marshal(map[string]json.RawMessage{"apex_experiments": experiments})
	return data, installation, err
}

func splitPrivate(d *gateway.Dispatch, private *privateFields) (*voiceServer, error) {
	switch d.Type {
	case "VOICE_SERVER_UPDATE", "STREAM_SERVER_UPDATE":
		return splitVoiceServer(d, private)
	case "READY", "READY_SUPPLEMENTAL":
		return nil, splitReady(d, private)
	}
	if err := jsonv2.Unmarshal(d.Data, private); err != nil {
		return nil, err
	}
	d.Data = publicData(private)
	return nil, nil
}

func publicData(private *privateFields) json.RawMessage {
	if len(private.Public) == 0 {
		return json.RawMessage(`{}`)
	}
	return json.RawMessage(private.Public)
}

func splitVoiceServer(d *gateway.Dispatch, private *privateFields) (*voiceServer, error) {
	server := &voiceServer{}
	fields := struct {
		Endpoint *string        `json:"endpoint,case:ignore"`
		Fields   *privateFields `json:",embed"`
	}{Endpoint: &server.Endpoint, Fields: private}
	if err := jsonv2.Unmarshal(d.Data, &fields); err != nil {
		return nil, err
	}
	if len(private.Token) != 0 {
		if err := jsonv2.Unmarshal(private.Token, &server.Token); err != nil {
			return nil, err
		}
	}
	d.Data = publicData(private)
	var scope struct {
		GuildID   snowflake.ID `json:"guild_id"`
		ChannelID snowflake.ID `json:"channel_id"`
	}
	if err := jsonv2.Unmarshal(d.Data, &scope); err != nil {
		return nil, err
	}
	server.GuildID, server.ChannelID = scope.GuildID, scope.ChannelID
	return server, nil
}

func splitReady(d *gateway.Dispatch, private *privateFields) error {
	fields := struct {
		Fields       *privateFields    `json:",embed"`
		Experiments  jsontext.Value    `json:"apex_experiments,case:ignore"`
		Accounts     discardedCallData `json:"connected_accounts,case:ignore"`
		Calls        discardedCallData `json:"calls,case:ignore"`
		CachedCalls  discardedCallData `json:"cached_calls,case:ignore"`
		DMActivities discardedCallData `json:"cached_dm_activities,case:ignore"`
		Participants discardedCallData `json:"cached_call_voice_states,case:ignore"`
		Messages     discardedCallData `json:"cached_messages,case:ignore"`
		Sequence     discardedCallData `json:"gateway_seq,case:ignore"`
	}{Fields: private}
	if err := jsonv2.Unmarshal(d.Data, &fields); err != nil {
		return err
	}
	d.Data = publicData(private)
	if len(fields.Experiments) == 0 {
		return nil
	}
	experiments, installation, err := takeInstallation(fields.Experiments)
	if err != nil {
		return nil
	}
	private.Installation = installation
	d.Data, err = jsonv2.Marshal(struct {
		Experiments json.RawMessage `json:"apex_experiments"`
		Public      jsontext.Value  `json:",embed"`
	}{experiments, jsontext.Value(d.Data)})
	return err
}

func (s *Session) onDispatch(d gateway.Dispatch) bool {
	var private privateFields
	var server *voiceServer
	switch d.Type {
	case "USER_CONNECTIONS_CALLBACK":
		s.providerCallback(d.Data)
		return false
	case "OAUTH2_TOKEN_REVOKE":
		s.revokeOAuthToken(d.Data)
		return false
	case "OAUTH2_TOKEN_CREATE", "OAUTH2_TOKEN_DELETE":
		d.Data = publicOAuthChange(d.Data, d.Type == "OAUTH2_TOKEN_CREATE")
		if d.Data == nil {
			return false
		}
	case "CONJURING_PROJECT_CREATE_PROGRESS", "CONJURING_TURN_SETTLED":
		return false
	case "CONJURING_PROJECT_UPDATE", "APPLICATION_FRAME_UPDATE":
		if d.Data = publicProjectChange(d); d.Data == nil {
			return false
		}
	case "CONVERSATION_SUMMARY_UPDATE":
		if d.Data = publicSummaryUpdate(d.Data); d.Data == nil {
			return false
		}
	case "AUTHENTICATOR_CREATE", "AUTHENTICATOR_UPDATE", "AUTHENTICATOR_DELETE", "USER_CONNECTIONS_UPDATE", "FRIEND_SUGGESTION_CREATE", "FRIEND_SUGGESTION_DELETE":
		d.Data = json.RawMessage(`{}`)
	case "STATE_UPDATE":
		data, installation, err := publicExperiments(d.Data)
		if err != nil {
			s.log.Warn("invalid experiment update")
			return false
		}
		d.Data, private.Installation = data, installation
	case "CALL_CREATE", "CALL_UPDATE", "CALL_DELETE":
		data, err := publicCall(d, s.dispatchState(d.Type))
		if err != nil {
			s.log.Warn("invalid call dispatch", "type", d.Type)
			return false
		}
		d.Data = data
	case "READY", "READY_SUPPLEMENTAL", "AUTH_SESSION_CHANGE", "VOICE_SERVER_UPDATE", "STREAM_SERVER_UPDATE",
		"STREAM_CREATE", "STREAM_UPDATE", "STREAM_DELETE", "USER_CONNECTIONS_LINK_CALLBACK":
		var err error
		if server, err = splitPrivate(&d, &private); err != nil {
			s.log.Warn("invalid private dispatch", "type", d.Type)
			return false
		}
	}
	return s.applyDispatch(d, &private, server)
}

func (s *Session) applyDispatch(d gateway.Dispatch, private *privateFields, server *voiceServer) bool {
	if d.Type == "READY" {
		s.beginEmbeddedActivityReady(d.Data)
	}
	st := s.dispatchState(d.Type)
	if err := st.ApplyGateway(d.Type, d.Data, d.Seq); err != nil {
		s.log.Warn("apply dispatch", "type", d.Type, "err", err)
		if d.Type == "READY" {
			return false
		}
	} else if d.Type == "USER_SETTINGS_PROTO_UPDATE" {
		s.refreshLocale(st)
	}
	if !s.onConnectionDispatch(d, private) {
		return false
	}
	if d.Type == "READY" || d.Type == "USER_UPDATE" {
		s.refreshDelegation()
	}
	if d.Type == "USER_UPDATE" && !st.ClipsAvailable() {
		s.mu.Lock()
		s.retireClipsLocked()
		s.mu.Unlock()
	}
	s.onEmbeddedActivityDispatch(d)
	s.onVoiceDispatch(d, server, private.Stream)
	s.bus.Publish(TopicDispatchPrefix+d.Type, d)
	if d.Type == "READY" {
		s.bus.Publish(TopicConnection, ConnectionEvent{State: stateName(gateway.StateReady)})
	}
	return true
}

func (s *Session) onConnectionDispatch(d gateway.Dispatch, private *privateFields) bool {
	switch d.Type {
	case "READY":
		if !s.afterReady(private) {
			return false
		}
		s.ready.Store(true)
	case "READY_SUPPLEMENTAL":
		s.id.TouchHeartbeatSession()
	case "STATE_UPDATE":
		if s.ready.Load() || s.resuming {
			s.applyInstallation(private.Installation)
		}
	}
	return true
}

func (s *Session) applyInstallation(installation string) {
	if err := s.id.SetInstallationID(s.identifyInstallation, installation); err != nil {
		s.log.Warn("store installation id", "err", err)
	}
}

func (s *Session) afterReady(private *privateFields) bool {
	st := s.State()
	me, ok := st.Me()
	if !ok {
		return false
	}
	s.mu.Lock()
	s.userID = me.ID.String()
	s.id.SetLocale(st.InterfaceLocale())
	s.mu.Unlock()
	s.applyInstallation(private.Installation)
	s.adoptToken(me, private.AuthToken)
	s.id.TouchHeartbeatSession()
	branches := s.syncSessionFile()
	consents, _ := st.ReadyField("consents")
	s.mu.Lock()
	s.consentRev++
	s.setTrackingLocked(private.AnalyticsToken, me.ID, usageAllowed(consents))
	ctx, once, c := s.runCtx, s.startupOnce, s.conn
	s.mu.Unlock()
	if c == nil {
		return true
	}
	once.Do(func() {
		st.RestoreLibraryBranches(me.ID, branches)
		library, err := games.Open(s.opts.DataDir, me.ID, ctx.Done())
		s.mu.Lock()
		if s.conn != c {
			s.mu.Unlock()
			return
		}
		s.games, s.gamesErr = library, err
		if library != nil {
			library.SetAutomatic(s.automaticGames)
		}
		s.mu.Unlock()
		s.watchPresence(ctx, library, desktopidle.SinceInput, c.UpdatePresence)
		go s.runStartup(ctx)
		go s.watchSpotify(ctx)
	})
	go s.postReady(ctx, c)
	return true
}

func (s *Session) adoptToken(me types.User, token string) {
	s.mu.Lock()
	previous, stored := s.token, s.stored
	if token == "" {
		token = previous
	}
	s.token = token
	s.mu.Unlock()
	if token != previous {
		s.id.SetAuthToken(token)
		s.http.SetToken(token)
	}
	if stored {
		if err := s.rememberLogin(me, previous, token); err != nil {
			s.log.Warn("update saved login", "err", err)
		}
	}
}

func (s *Session) syncSessionFile() map[snowflake.ID]snowflake.ID {
	s.mu.Lock()
	c, uid := s.conn, s.userID
	s.mu.Unlock()
	if c == nil || uid == "" {
		return nil
	}
	qt := c.QoSToken()
	var p persisted
	err := s.file.Update(&p, func() error {
		if p.QoSTokens == nil {
			p.QoSTokens = map[string]string{}
		}
		if qt == "" {
			delete(p.QoSTokens, uid)
		} else {
			p.QoSTokens[uid] = qt
		}
		return nil
	})
	if err != nil {
		s.log.Warn("sync session state", "err", err)
	}
	return p.LibraryBranches[uid]
}

func (s *Session) postReady(ctx context.Context, c *gateway.Conn) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if uuid, created, ok := s.id.HeartbeatSession(); ok {
		if err := c.UpdateTimeSpentSessionID(ctx, created.UnixMilli(), uuid, s.id.ClientLaunchID()); err != nil {
			s.log.Warn("send time spent session", "err", err)
		}
	}
}

const localActivityTopic = "session:local-activity"

func (s *Session) subscribePresence(ready, changed chan struct{}) func() {
	reset := func(bus.Event) { signalPresence(ready) }
	refresh := func(bus.Event) { signalPresence(changed) }
	unready := s.bus.Subscribe(TopicDispatchPrefix+"READY", reset)
	unresume := s.bus.Subscribe(TopicDispatchPrefix+"RESUMED", reset)
	unsettings := s.bus.Subscribe(TopicDispatchPrefix+"USER_SETTINGS_PROTO_UPDATE", refresh)
	unuser := s.bus.Subscribe(TopicDispatchPrefix+"USER_UPDATE", refresh)
	unlibrary := s.bus.Subscribe(TopicDispatchPrefix+"LIBRARY_APPLICATION_UPDATE", refresh)
	unauth := s.bus.Subscribe(TopicDispatchPrefix+"AUTH_SESSION_CHANGE", refresh)
	unactivity := s.bus.Subscribe(localActivityTopic, refresh)
	return func() {
		unready()
		unresume()
		unsettings()
		unuser()
		unlibrary()
		unauth()
		unactivity()
	}
}

type presenceWindow struct {
	send      func(context.Context, gateway.Presence) error
	last      gateway.Presence
	available [5]time.Time
	slot      int
	pending   <-chan time.Time
}

func (w *presenceWindow) update(ctx context.Context, p gateway.Presence) error {
	last := &w.last
	if p.Status == last.Status && p.Since == last.Since && p.AFK == last.AFK && bytes.Equal(p.Activities, last.Activities) {
		w.pending = nil
		return nil
	}
	now := time.Now()
	if delay := w.available[w.slot].Sub(now); delay > 0 {
		if w.pending == nil {
			w.pending = time.After(delay)
		}
		return nil
	}
	w.pending = nil
	w.available[w.slot] = now.Add(20 * time.Second)
	w.slot = (w.slot + 1) % len(w.available)
	if err := w.send(ctx, p); err != nil {
		return err
	}
	w.last = p
	return nil
}

func (s *Session) watchPresence(ctx context.Context, library *games.Library, sample func() time.Duration, send func(context.Context, gateway.Presence) error) {
	s.mu.Lock()
	input, st := s.activity.wake, s.st
	s.mu.Unlock()
	ready := make(chan struct{}, 1)
	changed := make(chan struct{}, 1)
	unsubscribe := s.subscribePresence(ready, changed)
	go func() {
		defer unsubscribe()
		clock := time.NewTicker(10 * time.Second)
		defer clock.Stop()
		window := presenceWindow{send: send}
		var playing games.Playing
		var edits <-chan struct{}
		var expiry, poll <-chan time.Time
		if library != nil {
			edits = library.Changes()
		}
		for {
			var pollOnly, idleOnly, refresh bool
			select {
			case <-ctx.Done():
				return
			case <-ready:
				window.last = gateway.Presence{}
				refresh = true
			case <-changed:
				refresh = true
			case <-input:
				idleOnly = true
			case <-clock.C:
				idleOnly = true
			case <-edits:
			case <-expiry:
			case <-window.pending:
				window.pending = nil
			case <-poll:
				pollOnly = true
			}
			if idleOnly || refresh {
				if changed := s.refreshIdle(ctx, sample(), st.AFKTimeout()); idleOnly && !changed {
					continue
				}
			}
			if library != nil && !idleOnly {
				current, enabled, err := library.Poll()
				if err != nil {
					s.log.Warn("save game history", "err", err)
				}
				poll = nil
				if enabled {
					poll = time.After(5 * time.Second)
				}
				if pollOnly && current == playing {
					continue
				}
				playing = current
			}
			if ctx.Err() != nil {
				return
			}
			if !s.Connected() {
				continue
			}
			p, next := s.localPresence(playing)
			expiry = nil
			if !next.IsZero() {
				expiry = time.After(time.Until(next))
			}
			if err := window.update(ctx, p); err != nil && ctx.Err() == nil {
				s.log.Warn("send presence", "err", err)
			}
		}
	}()
}

func (s *Session) localPresence(playing games.Playing) (gateway.Presence, time.Time) {
	s.mu.Lock()
	p := gateway.Presence{Status: "online", Activities: json.RawMessage("[]"), Since: s.activity.since, AFK: s.activity.afk}
	cache := s.st
	s.mu.Unlock()
	st := cache.SettingsProto().GetStatus()
	now := time.Now().UnixMilli()
	var next time.Time
	expires := int64(st.GetStatusExpiresAtMs())
	if v := st.GetStatus().GetValue(); v != "" && (expires == 0 || expires > now) {
		p.Status = v
		if expires > 0 {
			next = time.UnixMilli(expires)
		}
	}
	if p.Status == "online" && p.Since != 0 {
		p.Status = "idle"
	}
	if p.Status == "invisible" {
		return p, next
	}
	var activities []any
	if act := s.customStatusActivity(st.GetCustomStatus()); act != nil {
		activities = append(activities, act)
		end := int64(st.GetCustomStatus().GetExpiresAtMs())
		if end > 0 && (next.IsZero() || end < next.UnixMilli()) {
			next = time.UnixMilli(end)
		}
	}
	if p.Since == 0 {
		if act := s.spotifyStatus(); act != nil {
			activities = append(activities, act)
		}
	}
	if st.GetShowCurrentGame().GetValue() && (p.Status == "online" || p.Status == "idle" || p.Status == "dnd") {
		share := func(id snowflake.ID, name string) bool {
			private, change := cache.PlayingStatusPrivate(id, name)
			if !change.IsZero() && (next.IsZero() || change.Before(next)) {
				next = change
			}
			return !private
		}
		if playing.Name != "" && share(0, playing.Name) {
			activities = append(activities, map[string]any{
				"name": playing.Name, "type": 0, "timestamps": map[string]int64{"start": playing.Started},
			})
		}
		for _, publication := range s.localEmbeddedActivities() {
			if share(publication.owner.applicationID, "") {
				activities = append(activities, publication.activity)
			}
		}
		for _, activity := range s.localExtensionActivities() {
			activities = append(activities, activity)
		}
	}
	if len(activities) > 0 {
		b, err := json.Marshal(activities)
		if err != nil {
			s.log.Warn("encode presence", "err", err)
		} else {
			p.Activities = b
		}
	}
	return p, next
}

func (s *Session) customStatusActivity(cs *settingsproto.CustomStatus) map[string]any {
	if cs == nil {
		return nil
	}
	expires := int64(cs.GetExpiresAtMs())
	if expires > 0 && expires <= time.Now().UnixMilli() {
		return nil
	}
	if cs.GetText() == "" && cs.GetEmojiId() == 0 && cs.GetEmojiName() == "" {
		return nil
	}
	var state, details, timestamps, emoji any
	if cs.GetText() != "" {
		state = cs.GetText()
	}
	if expires > 0 {
		timestamps = map[string]any{"end": expires}
	}
	label := cs.GetLabel()
	if label != nil {
		details = label.GetValue()
	}
	switch {
	case cs.GetEmojiId() != 0:
		id := snowflake.ID(cs.GetEmojiId())
		emoji = s.customEmoji(id)
		if emoji == nil {
			emoji = map[string]any{"id": id.String(), "name": cs.GetEmojiName(), "animated": false}
		}
	case cs.GetEmojiName() != "":
		emoji = map[string]any{"id": nil, "name": cs.GetEmojiName(), "animated": false}
	}
	return map[string]any{
		"name":       "Custom Status",
		"type":       4,
		"state":      state,
		"timestamps": timestamps,
		"emoji":      emoji,
		"details":    details,
		"metadata":   map[string]any{"label": details},
	}
}

func (s *Session) customEmoji(id snowflake.ID) any {
	st := s.State()
	for _, g := range st.Guilds() {
		for _, e := range st.Emojis(g.ID) {
			if e.ID != nil && *e.ID == id {
				return map[string]any{"id": id.String(), "name": e.Name, "animated": e.Animated}
			}
		}
	}
	return nil
}

func userIDFromToken(token string) string {
	first, _, _ := strings.Cut(token, ".")
	b, err := base64.RawStdEncoding.DecodeString(strings.TrimRight(first, "="))
	if err != nil {
		return ""
	}
	if _, err := snowflake.Parse(string(b)); err != nil {
		return ""
	}
	return string(b)
}
