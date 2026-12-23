package session

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type ChannelActivityTarget struct {
	ChannelID   snowflake.ID `json:"channelId"`
	GuildID     snowflake.ID `json:"guildId,omitempty"`
	InstanceID  string       `json:"instanceId,omitempty"`
	BotID       snowflake.ID `json:"botId,omitempty"`
	GuildSource bool         `json:"guildSource,omitempty"`
	AppChannel  bool         `json:"appChannel,omitempty"`
	VoiceCallID string       `json:"voiceCallId,omitempty"`
}

func (t ChannelActivityTarget) Frame() bool {
	return t.GuildSource || t.AppChannel || t.VoiceCallID != ""
}

var errActivityUnavailable = errors.New("activity or channel is no longer available")

type channelActivityKey struct {
	application snowflake.ID
	location    string
}

func (a *embeddedActivityState) recordChannelInstance(instance types.ActivityInstance) {
	if instance.ApplicationID == 0 || instance.Location.ID == "" {
		return
	}
	key := channelActivityKey{instance.ApplicationID, instance.Location.ID}
	if len(instance.Participants) == 0 || instance.InstanceID == "" || instance.LaunchID == "" {
		delete(a.channelRows, key)
		return
	}
	a.channelRows[key] = instance
}

type ChannelActivity struct {
	session     *Session
	state       *state.State
	client      *rest.Client
	generation  uint64
	account     snowflake.ID
	sessionID   string
	application snowflake.ID
	target      ChannelActivityTarget
	channelType int
	filter      bool
	nonce       string

	ctx         context.Context
	cancel      context.CancelFunc
	voice       context.Context
	stopVoice   func() bool
	unsubscribe func()
	dmCreated   chan struct{}
	confirmed   chan struct{}
	updates     chan struct{}

	waitingDM bool
	armed     bool
	sent      bool
	joined    bool
	abandoned *time.Timer
	instance  types.ActivityInstance
}

func (s *Session) JoinChannelActivity(ctx context.Context, account snowflake.ID, sessionID string, application snowflake.ID, target ChannelActivityTarget, issueTicket func(context.Context) error) (*ChannelActivity, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if target.Frame() || issueTicket == nil || application == 0 || application == whiteboardApplicationID || target.ChannelID == 0 {
		return nil, errActivityUnavailable
	}
	a, err := s.reserveChannelActivity(account, sessionID, application, target)
	if err != nil {
		return nil, err
	}
	startup, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	stop := context.AfterFunc(a.ctx, cancel)
	defer stop()
	if err := a.waitForDM(startup); err != nil {
		a.Close()
		return nil, err
	}
	valid := func() bool {
		s.mu.Lock()
		defer s.mu.Unlock()
		return startup.Err() == nil && a.currentLocked() && !a.joined
	}
	if !valid() {
		a.Close()
		return nil, errActivityUnavailable
	}
	if err := issueTicket(startup); err != nil {
		a.Close()
		return nil, err
	}
	s.mu.Lock()
	a.armed = startup.Err() == nil && a.currentLocked()
	s.mu.Unlock()
	if !a.armed {
		a.Close()
		return nil, errActivityUnavailable
	}
	if err := sendChannelActivity(startup, a.client, a.state, account, sessionID, application, target, a.nonce, valid); err != nil {
		a.Close()
		return nil, err
	}
	select {
	case <-a.confirmed:
	case <-startup.Done():
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	a.sent = true
	if !a.currentLocked() {
		a.releaseLocked(false)
		return nil, errActivityUnavailable
	}
	if err := startup.Err(); err != nil {
		if a.joined {
			a.releaseLocked(true)
		} else {
			a.abandoned = time.AfterFunc(5*time.Second, a.Close)
		}
		return nil, err
	}
	return a, nil
}

func (s *Session) activityVoiceLocked(account snowflake.ID, sessionID string, target ChannelActivityTarget) context.Context {
	v := s.call
	if v == nil || !v.joined || v.ctx.Err() != nil || v.st != s.st || v.account != account || v.session != sessionID ||
		v.channel != target.ChannelID || v.guild != target.GuildID || v.stageID != 0 || target.VoiceCallID != "" && v.id != target.VoiceCallID {
		return nil
	}
	return v.ctx
}

func (s *Session) reserveChannelActivity(account snowflake.ID, sessionID string, application snowflake.ID, target ChannelActivityTarget) (*ChannelActivity, error) {
	client, conn := s.LoginREST()
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	live := &s.embeddedActivities
	if conn != s.conn || !s.activeActivitySessionLocked(account, sessionID) {
		return nil, ErrNotLoggedIn
	}
	if live.channels[application] != nil {
		return nil, errActivityUnavailable
	}
	pendingDM := target.BotID != 0 && target.GuildID == 0 && target.InstanceID == "" && s.st.PendingActivityDM(account, target.ChannelID, target.BotID)
	kind, ok := s.st.ActivityChannel(account, target.GuildID, target.ChannelID, target.BotID, sessionID)
	if !ok && !pendingDM {
		return nil, errActivityUnavailable
	}
	a := &ChannelActivity{
		session: s, state: s.st, client: client, generation: live.generation, account: account,
		sessionID: sessionID, application: application, target: target, channelType: kind,
		filter: s.st.ActivityContentFilter(account),
	}
	if !ok {
		a.channelType, a.waitingDM, a.dmCreated = types.ChannelDM, true, make(chan struct{})
	}
	if kind == types.ChannelGuildVoice {
		a.voice = s.activityVoiceLocked(account, sessionID, target)
		if a.voice == nil {
			return nil, errActivityUnavailable
		}
	}
	instance, self, ok := a.lookupLocked()
	if !ok || self || instance.InstanceID != target.InstanceID {
		return nil, errActivityUnavailable
	}
	a.instance = instance
	a.nonce = client.Nonce()
	a.confirmed = make(chan struct{})
	a.updates = make(chan struct{}, 1)
	a.ctx, a.cancel = context.WithCancel(live.ctx)
	if a.voice != nil {
		a.stopVoice = context.AfterFunc(a.voice, a.cancel)
	}
	a.unsubscribe = s.bus.Subscribe(TopicConnection, func(bus.Event) {
		if !s.ready.Load() {
			a.cancel()
		}
	})
	live.channels[application] = a
	context.AfterFunc(a.ctx, a.Close)
	return a, nil
}

func (a *ChannelActivity) waitForDM(ctx context.Context) error {
	if a.dmCreated == nil {
		return nil
	}
	timer := time.NewTimer(5 * time.Second)
	defer timer.Stop()
	select {
	case <-a.dmCreated:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return errActivityUnavailable
	}
}

func (a *ChannelActivity) loggedInLocked() bool {
	s := a.session
	live := &s.embeddedActivities
	return s.st == a.state && live.generation == a.generation && s.activeActivitySessionLocked(a.account, a.sessionID)
}

func (a *ChannelActivity) currentLocked() bool {
	if a.ctx.Err() != nil || a.voice != nil && a.voice.Err() != nil || !a.loggedInLocked() || a.session.embeddedActivities.channels[a.application] != a {
		return false
	}
	kind, ok := a.state.ActivityChannel(a.account, a.target.GuildID, a.target.ChannelID, a.target.BotID, a.sessionID)
	return ok && kind == a.channelType
}

func (target *ChannelActivityTarget) lostIdentity(account snowflake.ID, d gateway.Dispatch) bool {
	switch d.Type {
	case "AUTH_SESSION_CHANGE":
		return true
	case "USER_UPDATE":
		var user struct {
			ID snowflake.ID `json:"id"`
		}
		return json.Unmarshal(d.Data, &user) != nil || user.ID != account
	case "CHANNEL_RECIPIENT_REMOVE", "GUILD_MEMBER_REMOVE":
		var removed struct {
			GuildID   snowflake.ID `json:"guild_id"`
			ChannelID snowflake.ID `json:"channel_id"`
			User      struct {
				ID snowflake.ID `json:"id"`
			} `json:"user"`
		}
		if json.Unmarshal(d.Data, &removed) == nil && removed.User.ID == account {
			return removed.ChannelID == target.ChannelID || removed.GuildID != 0 && removed.GuildID == target.GuildID
		}
	}
	return false
}

func (a *ChannelActivity) checkAccessLocked(d gateway.Dispatch) bool {
	if a.target.lostIdentity(a.account, d) || a.waitingDM && !a.loggedInLocked() {
		a.releaseLocked(false)
		return false
	}
	if a.waitingDM {
		var channel struct {
			ID snowflake.ID `json:"id"`
		}
		if (d.Type == "CHANNEL_CREATE" || d.Type == "CHANNEL_DELETE") && json.Unmarshal(d.Data, &channel) == nil && channel.ID == a.target.ChannelID {
			if d.Type == "CHANNEL_CREATE" && a.currentLocked() {
				a.waitingDM = false
				close(a.dmCreated)
				return true
			}
		} else if a.state.PendingActivityDM(a.account, a.target.ChannelID, a.target.BotID) {
			return true
		}
		a.releaseLocked(false)
		return false
	}
	if !a.currentLocked() {
		a.releaseLocked(false)
		return false
	}
	return true
}

func (a *ChannelActivity) lookupLocked() (types.ActivityInstance, bool, bool) {
	var found types.ActivityInstance
	self := false
	for key, row := range a.session.embeddedActivities.channelRows {
		if key.application != a.application {
			continue
		}
		target := row.Location.ChannelID == a.target.ChannelID
		if target {
			if found.InstanceID != "" || !a.validInstance(row) {
				return found, false, false
			}
			found = row
		}
		for _, p := range row.Participants {
			if target && (p.UserID == 0 || p.SessionID == "") {
				return found, false, false
			}
			if p.UserID != a.account {
				continue
			}
			if !target || self || p.SessionID != a.sessionID || a.target.InstanceID == "" && p.Nonce != "" && p.Nonce != a.nonce {
				return found, false, false
			}
			if a.abandoned != nil && a.target.InstanceID == "" && p.Nonce == "" {
				return found, false, false
			}
			self = true
		}
	}
	return found, self, true
}

func (a *ChannelActivity) validInstance(row types.ActivityInstance) bool {
	kind := "gc"
	if a.target.GuildID == 0 {
		kind = "pc"
	}
	loc := row.Location
	if loc.Kind != kind || loc.GuildID != a.target.GuildID || loc.MessageID != 0 || !activityPathPart(loc.ID) || !activityPathPart(row.LaunchID) || !activityPathPart(row.InstanceID) {
		return false
	}
	if !a.filter {
		return true
	}
	var classification struct {
		Loaded bool                         `json:"loaded"`
		Data   state.ActivityClassification `json:"data"`
	}
	return json.Unmarshal(row.Classification, &classification) == nil && classification.Loaded && !classification.Data.Restricted()
}

func activityPathPart(part string) bool {
	if part == "" || len(part) > 256 || part == "." || part == ".." {
		return false
	}
	for _, r := range part {
		if r >= '0' && r <= '9' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r == '-' || r == '_' || r == ':' || r == '.' {
			continue
		}
		return false
	}
	return true
}

func sameChannelLaunch(x, y types.ActivityInstance) bool {
	return x.ApplicationID == y.ApplicationID && x.Location == y.Location && x.InstanceID == y.InstanceID && x.LaunchID == y.LaunchID
}

func (a *ChannelActivity) observeLocked(v2 *types.ActivityInstance) {
	if v2 != nil {
		if v2.ApplicationID != a.application {
			return
		}
		if v2.Location.ChannelID == a.target.ChannelID && (v2.Location.ID == "" || a.instance.InstanceID == "" && len(v2.Participants) == 0) {
			a.releaseLocked(false)
			return
		}
	}
	next, self, ok := a.lookupLocked()
	if !ok || a.instance.InstanceID != "" && !sameChannelLaunch(a.instance, next) || a.joined && !self {
		a.releaseLocked(false)
		return
	}
	if !self {
		if a.target.InstanceID == "" && next.InstanceID != "" {
			a.releaseLocked(false)
		}
		return
	}
	if !a.joined {
		if !a.armed || v2 == nil || !sameChannelLaunch(*v2, next) {
			a.releaseLocked(false)
			return
		}
		a.instance, a.joined = next, true
		close(a.confirmed)
		if a.abandoned != nil {
			a.releaseLocked(true)
		}
		return
	}
	changed := participantsChanged(a.instance, next)
	a.instance = next
	if changed {
		select {
		case a.updates <- struct{}{}:
		default:
		}
	}
}

func participantsChanged(x, y types.ActivityInstance) bool {
	if len(x.Participants) != len(y.Participants) {
		return true
	}
	for i, old := range x.Participants {
		next := y.Participants[i]
		if old.UserID != next.UserID || old.SessionID != next.SessionID || old.Nonce != next.Nonce || !bytes.Equal(old.Member, next.Member) {
			return true
		}
	}
	return false
}

func (a *ChannelActivity) Done() <-chan struct{} { return a.ctx.Done() }

func (a *ChannelActivity) Updates() <-chan struct{} { return a.updates }

func (a *ChannelActivity) Instance() (types.ActivityInstance, bool) {
	s := a.session
	s.mu.Lock()
	if !a.sent || !a.joined || !a.currentLocked() {
		a.releaseLocked(false)
		s.mu.Unlock()
		return types.ActivityInstance{}, false
	}
	instance := a.instance
	s.mu.Unlock()
	instance.Classification = slices.Clone(instance.Classification)
	instance.Participants = slices.Clone(instance.Participants)
	for i, p := range instance.Participants {
		instance.Participants[i].Member = slices.Clone(p.Member)
	}
	return instance, true
}

func (a *ChannelActivity) Close() {
	s := a.session
	s.mu.Lock()
	defer s.mu.Unlock()
	a.releaseLocked(true)
}

func (a *ChannelActivity) releaseLocked(leave bool) {
	live := &a.session.embeddedActivities
	if live.channels[a.application] != a {
		return
	}
	delete(live.channels, a.application)
	a.unsubscribe()
	if a.stopVoice != nil {
		a.stopVoice()
	}
	if a.abandoned != nil {
		a.abandoned.Stop()
	}
	a.cancel()
	if leave && a.sent && a.joined {
		go a.leave()
	}
}

func (a *ChannelActivity) leave() {
	s := a.session
	s.mu.Lock()
	if !a.loggedInLocked() || s.embeddedActivities.channels[a.application] != nil {
		s.mu.Unlock()
		return
	}
	row, self, ok := a.lookupLocked()
	if !ok || !self || !sameChannelLaunch(row, a.instance) {
		s.mu.Unlock()
		return
	}
	ctx, cancel := context.WithTimeout(s.embeddedActivities.ctx, 5*time.Second)
	s.mu.Unlock()
	defer cancel()
	body, err := json.Marshal(struct {
		SessionID string `json:"session_id"`
	}{a.sessionID})
	if err != nil {
		return
	}
	path := rest.Endpoints.ActivityLeave(a.application.String(), row.Location.ID, row.LaunchID)
	_, _ = a.client.Do(ctx, http.MethodPost, path, nil, body)
}
