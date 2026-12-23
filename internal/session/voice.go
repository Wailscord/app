package session

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/discord/voice"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

var errVoiceEnded = errors.New("voice connection ended")

type VoiceUpdate struct {
	voice.Batch
	CanSpeak         bool              `json:"canSpeak"`
	CanPriority      bool              `json:"canPriority,omitempty"`
	CanHear          bool              `json:"canHear"`
	CanShare         bool              `json:"canShare"`
	DrawingAvailable bool              `json:"drawingAvailable,omitempty"`
	ScreenPerks      state.ScreenPerks `json:"screenPerks,omitempty"`
	RequiresPTT      bool              `json:"requiresPTT"`
	ClipsMayRecord   bool              `json:"clipsMayRecord,omitempty"`
	Video            *voice.VideoBatch `json:"video,omitempty"`
}

type voiceServer struct {
	GuildID   snowflake.ID `json:"guild_id"`
	ChannelID snowflake.ID `json:"channel_id"`
	Endpoint  string       `json:"endpoint"`
	Token     string       `json:"token"`
}

type voiceMedia interface {
	Connected() bool
	Restrict(voice.AudioGate)
	Exchange(voice.AudioGate, [][]byte) (voice.Batch, error)
	ExchangeVideo(voice.VideoInput) voice.VideoBatch
	PrivacyCode(verificationID string) string
	EpochCode() string
	Roster() voice.Roster
	Drawings() *voice.DrawingRelay
	SetPriority(enabled bool)
}

type voiceCall struct {
	id                               string
	account, channel, guild, message snowflake.ID
	stageID                          snowflake.ID
	stageArmed                       bool
	stageRevocations                 uint64
	session                          string
	loginGeneration                  uint64
	st                               *state.State
	ctx                              context.Context
	cancel                           context.CancelFunc
	update                           func(context.Context, gateway.VoiceState) error
	send                             func(context.Context, int, any) error
	viewers                          streamWatches
	publisher                        streamSlot
	muted, deafened                  bool
	allowVoiceRecording              bool
	drawingEndpoint, allowDrawing    bool
	recording                        *clipAccess
	clipResetPending                 bool
	camera, cameraBlocked            bool
	cameraRequested                  time.Time
	cameraRevocations                uint64
	input                            string
	joined, ring, created            bool
	guildVoice                       bool
	server                           *voiceServer
	link                             voiceMedia
	mediaCtx                         context.Context
	entranceUsed                     bool
	echoes                           []observedEcho
	effectSeq                        int64
	stopMedia                        context.CancelFunc
	started, last                    time.Time
	retries                          int
	interrupted                      string
}

func validIntent(a state.VoiceAccess, intent string, referenceID snowflake.ID) bool {
	if a.StageID != 0 {
		return intent == "stage" && referenceID == a.StageID
	}
	if a.MessageID != referenceID {
		return false
	}
	if a.GuildID != 0 {
		return intent == "join"
	}
	switch intent {
	case "accept":
		return a.Incoming
	case "join":
		return a.Active && !a.Incoming
	case "start", "startSilent":
		return !a.Active && !a.Incoming && referenceID == 0
	}
	return false
}

func (s *Session) JoinVoice(ctx context.Context, account, channel snowflake.ID, intent string, referenceID snowflake.ID, muted, deafened bool) (string, error) {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	if s.call != nil {
		return "", errors.New("leave the current call first")
	}
	s.mu.Lock()
	st, conn, login, generation := s.st, s.conn, s.runCtx, s.loginGeneration
	s.mu.Unlock()
	if conn == nil || !s.ready.Load() || login.Err() != nil {
		return "", ErrNotLoggedIn
	}
	a, ok := st.VoiceJoinAccess(account, channel)
	if !ok || !validIntent(a, intent, referenceID) {
		return "", errors.New("voice channel or call unavailable")
	}
	session := conn.SessionID()
	if session == "" {
		return "", ErrNotLoggedIn
	}
	run, cancel := context.WithCancel(login)
	now := time.Now()
	v := &voiceCall{
		id: rand.Text(), account: account, channel: channel, guild: a.GuildID, message: a.MessageID, stageID: a.StageID,
		session: session, st: st, ctx: run, cancel: cancel, update: conn.UpdateVoiceState, send: conn.Send,
		muted: muted || deafened || a.StageID != 0, deafened: deafened, ring: intent == "start" && a.CanRing, started: now, last: now,
		allowVoiceRecording: a.AllowVoiceRecording,
		loginGeneration:     generation,
		effectSeq:           conn.Seq(),
	}
	if err := v.signal(ctx); err != nil {
		cancel()
		return "", err
	}
	s.call = v
	go s.watchVoice(v)
	return v.id, nil
}

func (v *voiceCall) signal(ctx context.Context) error {
	state := gateway.VoiceState{GuildID: v.guild, ChannelID: v.channel, SelfMute: v.muted, SelfDeaf: v.deafened, SelfVideo: v.camera}
	if v.recording != nil {
		state.Flags |= 1
	}
	if v.allowVoiceRecording {
		state.Flags |= 1 << 1
	}
	if v.allowDrawing {
		state.Flags |= voice.AllowStreamDrawing
	}
	if v.camera && v.stageID != 0 {
		state.Tracks = []gateway.VideoTrack{{Type: "video", RID: "100", Quality: 100}}
	}
	err := v.update(ctx, state)
	v.clipResetPending = err != nil && v.recording == nil
	return err
}

func (s *Session) watchVoice(v *voiceCall) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-v.ctx.Done():
			return
		case now := <-ticker.C:
			s.voiceMu.Lock()
			if s.call == v {
				s.expireVoiceLocked(v, now)
			}
			s.voiceMu.Unlock()
		}
	}
}

func (s *Session) expireVoiceLocked(v *voiceCall, now time.Time) {
	if now.Sub(v.last) > 5*time.Second || v.link == nil && now.Sub(v.started) > 15*time.Second {
		s.endVoiceLocked(true)
		return
	}
	v.expireEchoes(now)
	expire := func(slot *streamSlot) {
		w := slot.active
		if w == nil {
			return
		}
		waiting := w.link == nil || w.generation == 0
		if now.Sub(w.last) > 5*time.Second || waiting && now.Sub(w.started) > 15*time.Second {
			s.finishStreamLocked(v, slot, true, errStreamFailed)
		}
	}
	expire(&v.publisher)
	for _, slot := range v.viewers.open {
		expire(slot)
	}
}

func (s *Session) endVoiceLocked(notify bool) error {
	v := s.call
	if v == nil {
		return nil
	}
	s.call = nil
	v.echoes = nil
	s.closeStreamsLocked(v, notify)
	v.cancel()
	if v.link != nil {
		v.link.Restrict(voice.AudioGate{})
		v.link.ExchangeVideo(voice.VideoInput{})
	}
	if notify && s.ready.Load() {
		return v.update(context.Background(), gateway.VoiceState{GuildID: v.guild, SelfMute: v.muted, SelfDeaf: v.deafened})
	}
	return nil
}

func (s *Session) resetVoice() {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	s.endVoiceLocked(false)
}

func (s *Session) LeaveVoice(id string) error {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	if s.call == nil || s.call.id != id {
		return nil
	}
	return s.endVoiceLocked(true)
}

func (s *Session) VoicePrivacyCode(id, verificationID string) (string, error) {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	v, err := s.secureCallLocked(id)
	if err != nil {
		return "", err
	}
	code := v.link.PrivacyCode(verificationID)
	if code == "" {
		return "", errors.New("voice privacy code unavailable")
	}
	return code, nil
}

type VoicePeer struct {
	Key      []byte `json:"key"`
	Mismatch bool   `json:"mismatch,omitempty"`
}

func (s *Session) secureCallLocked(id string) (*voiceCall, error) {
	v := s.call
	if v == nil || v.id != id || !v.joined || v.stageID != 0 || v.link == nil {
		return nil, errVoiceEnded
	}
	if _, ok := s.voiceAccessLocked(v); !ok {
		return nil, errVoiceEnded
	}
	return v, nil
}

func (v *voiceCall) streamLinks(yield func(snowflake.ID, voiceMedia) bool) {
	if w := v.publisher.active; w != nil && w.link != nil && !yield(v.account, w.link) {
		return
	}
	for _, slot := range v.viewers.open {
		if w := slot.active; w != nil && w.link != nil && !yield(w.owner, w.link) {
			return
		}
	}
}

func (s *Session) SetVoicePriority(enabled bool) {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	s.voicePriority = enabled
	if s.call == nil {
		return
	}
	if s.call.link != nil {
		s.call.link.SetPriority(enabled)
	}
	for _, link := range s.call.streamLinks {
		link.SetPriority(enabled)
	}
}

func (s *Session) VoicePeers(id string) (map[snowflake.ID]VoicePeer, error) {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	v, err := s.secureCallLocked(id)
	if err != nil {
		return nil, err
	}
	peers := make(map[snowflake.ID]VoicePeer)
	for user, key := range v.link.Roster() {
		if user != v.account {
			peers[user] = VoicePeer{Key: key}
		}
	}
	for _, link := range v.streamLinks {
		for user, key := range link.Roster() {
			if peer, ok := peers[user]; ok && !bytes.Equal(peer.Key, key) {
				peer.Mismatch = true
				peers[user] = peer
			}
		}
	}
	return peers, nil
}

func (s *Session) VoicePeerCode(id string, peer snowflake.ID, key []byte) (string, error) {
	s.voiceMu.Lock()
	v, err := s.secureCallLocked(id)
	if err != nil {
		s.voiceMu.Unlock()
		return "", err
	}
	roster, account := v.link.Roster(), v.account
	s.voiceMu.Unlock()
	if peer == account || !bytes.Equal(roster[peer], key) {
		return "", errors.New("voice identity changed")
	}
	return voice.PairCode(account, roster[account], peer, key)
}

func (s *Session) StreamPrivacyCode(id string, owner snowflake.ID) (string, error) {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	v, err := s.secureCallLocked(id)
	if err != nil {
		return "", err
	}
	for user, link := range v.streamLinks {
		if code := link.EpochCode(); user == owner && code != "" && len(link.Roster()) > 1 {
			return code, nil
		}
	}
	return "", errors.New("stream privacy code unavailable")
}

type VoiceSound struct {
	SoundID       snowflake.ID `json:"sound_id"`
	SourceGuildID snowflake.ID `json:"source_guild_id,omitempty"`
	EmojiID       snowflake.ID `json:"emoji_id,omitempty"`
	EmojiName     string       `json:"emoji_name,omitempty"`
}

func (s *Session) voiceSoundTarget(id string, sourceGuild, entranceSound snowflake.ID) (context.Context, snowflake.ID, string) {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	v := s.call
	if v == nil || v.id != id || !v.joined || v.stageID != 0 || v.deafened ||
		v.ctx.Err() != nil || v.link == nil || !v.link.Connected() {
		return nil, 0, ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.st != v.st || !s.activeAccount(v.account) || s.token == "" || s.runCtx.Err() != nil {
		return nil, 0, ""
	}
	var a state.VoiceAccess
	var ok bool
	scope := v.ctx
	if entranceSound != 0 {
		if v.entranceUsed || v.guild == 0 || v.publisher.active != nil || len(v.viewers.open) != 0 {
			return nil, 0, ""
		}
		a, ok = v.st.EntranceSoundAccess(v.account, v.channel, sourceGuild, entranceSound)
		scope = v.mediaCtx
	} else {
		a, ok = v.st.VoiceSoundAccess(v.account, v.channel, sourceGuild)
	}
	if !ok || a.SessionID != v.session || a.GuildID != v.guild || a.MessageID != v.message {
		return nil, 0, ""
	}
	if entranceSound != 0 {
		v.entranceUsed = true
	}
	return scope, v.channel, s.token
}

func (s *Session) SendVoiceSound(ctx context.Context, id string, sound VoiceSound) error {
	if sound.SoundID == 0 {
		return errors.New("missing sound ID")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	scope, channel, token := s.voiceSoundTarget(id, sound.SourceGuildID, 0)
	if scope == nil {
		return errors.New("soundboard unavailable")
	}
	body, err := json.Marshal(sound)
	if err != nil {
		return err
	}
	path := rest.Endpoints.SendSoundboardSound(channel.String())
	return s.postVoiceSound(ctx, scope, token, path, body)
}

func (s *Session) postVoiceSound(ctx, scope context.Context, token, path string, body json.RawMessage) error {
	err := s.postForLogin(ctx, scope, token, path, body)
	if scope.Err() != nil {
		return scope.Err()
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		return errors.New("could not send soundboard sound")
	}
	return nil
}

func (s *Session) voiceAccessLocked(v *voiceCall) (state.VoiceAccess, bool) {
	access, ok := v.st.VoiceAccess(v.account, v.channel)
	if access.CanShare && s.clientOptions().StreamUnlocked {
		access.ScreenPerks = state.AllScreenPerks
	}
	if v.stageID == v.channel && access.StageID != 0 {
		v.stageID = access.StageID
	}
	switched := access.Joined && access.SessionID != v.session
	if switched || v.joined && !access.Joined && ok {
		s.endVoiceLocked(false)
		return state.VoiceAccess{}, false
	}
	if !ok || v.ctx.Err() != nil || !s.ready.Load() || access.GuildID != v.guild ||
		access.StageID != v.stageID || v.message != 0 && access.MessageID != v.message {
		s.endVoiceLocked(true)
		return state.VoiceAccess{}, false
	}
	if w := v.publisher.active; w != nil {
		if !v.canPublish(access, w.screenAudio, w.profile) || access.StageRevocations != v.stageRevocations ||
			w.generation != 0 && w.generation != access.StreamGeneration {
			s.finishStreamLocked(v, &v.publisher, true, nil)
		} else {
			w.generation = access.StreamGeneration
			if w.preview != nil && !v.st.StreamPreviewsAllowed() {
				w.revokePreviews()
			}
			if v.recording != nil && (v.recording.ctx.Err() != nil || !v.st.ClipsAvailable() || !v.livePublisher()) {
				s.resetClipLocked(v)
			}
		}
	}
	if v.camera && (!access.CanVideo || access.CameraRevocations != v.cameraRevocations || !access.SelfVideo && v.cameraRequested.IsZero()) {
		v.cameraBlocked = true
	}
	if v.stageID != 0 && (!access.CanVideo || access.StageRevocations != v.stageRevocations) {
		v.cameraBlocked = true
	}
	if !access.CanSpeak || access.StageRevocations != v.stageRevocations {
		v.stageArmed = false
		v.stageRevocations = access.StageRevocations
	}
	return access, true
}

func (v *voiceCall) gateMedia(a state.VoiceAccess, input string) voice.AudioGate {
	mode, priority := strings.CutSuffix(input, "Priority")
	active := mode == "ptt" || mode == "activity" && !a.RequiresPTT
	if !active || v.muted || !a.CanSpeak || v.stageID != 0 && !v.stageArmed {
		mode = ""
	}
	if mode == "" || !a.CanPriority {
		input, priority = mode, false
	}
	gate := voice.AudioGate{Send: mode != "", Receive: a.CanHear && !v.deafened, Priority: priority}
	if v.link != nil && (v.input != input || !gate.Receive) {
		limit := gate
		limit.Send = gate.Send && strings.TrimSuffix(v.input, "Priority") == mode
		v.link.Restrict(limit)
	}
	if !gate.Receive {
		for _, slot := range v.viewers.open {
			if link := slot.active.link; link != nil {
				link.Restrict(voice.AudioGate{})
			}
		}
	}
	v.input = input
	return gate
}

func (v *voiceCall) exchangeVideo(a state.VoiceAccess, input *voice.VideoInput) *voice.VideoBatch {
	if v.link == nil {
		v.camera = false
		return nil
	}
	var next voice.VideoInput
	if input != nil {
		next = *input
	}
	if v.stageID != 0 {
		for user := range next.Sinks {
			id, err := snowflake.Parse(user)
			if err != nil || !a.Joined || !v.st.StageCamera(v.guild, v.channel, v.stageID, id) {
				delete(next.Sinks, user)
			}
		}
	}
	if !next.Camera && (v.stageID == 0 || a.CanVideo) {
		v.cameraBlocked = false
	}
	if v.camera && !a.SelfVideo && v.last.Sub(v.cameraRequested) >= 5*time.Second {
		v.cameraBlocked = true
	}
	allowed := a.CanVideo && !v.cameraBlocked
	next.Camera = next.Camera && allowed
	if !next.Camera || !v.camera || !a.SelfVideo {
		next.Frame = nil
	}
	batch := v.link.ExchangeVideo(next)
	if !a.SelfVideo {
		batch.Quality = 0
	}
	batch.Available = batch.Available && allowed
	if !v.camera && next.Camera && batch.Available {
		v.cameraRequested = v.last
		v.cameraRevocations = a.CameraRevocations
	} else if a.SelfVideo {
		v.cameraRequested = time.Time{}
	}
	v.camera = next.Camera && batch.Available
	return &batch
}

func (s *Session) ExchangeVoice(ctx context.Context, id string, muted, deafened bool, input string, packets [][]byte, video *voice.VideoInput) (VoiceUpdate, error) {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	v := s.call
	if v == nil || v.id != id {
		return VoiceUpdate{}, errVoiceEnded
	}
	a, ok := s.voiceAccessLocked(v)
	if !ok {
		return VoiceUpdate{}, errVoiceEnded
	}
	v.last = time.Now()
	if v.stageID != 0 {
		if muted && a.CanSpeak {
			v.stageArmed = true
		}
		a.CanSpeak = a.CanSpeak && v.stageArmed
		muted = muted || !a.CanSpeak
	}
	muted = muted || deafened
	camera := v.camera
	batch := v.exchangeVideo(a, video)
	notify := v.muted != muted || v.deafened != deafened || v.camera != camera || v.allowVoiceRecording != a.AllowVoiceRecording || v.clipResetPending
	v.muted, v.deafened, v.allowVoiceRecording = muted, deafened, a.AllowVoiceRecording
	available := v.drawingAvailable(a) && s.drawingLogin(v)
	allow := available && video != nil && video.AllowDrawing
	if v.allowDrawing != allow {
		v.allowDrawing, notify = allow, true
		if w := v.publisher.active; !allow && w != nil {
			w.closeDrawing()
		}
	}
	gate := v.gateMedia(a, input)
	if notify {
		if err := v.signal(ctx); err != nil {
			s.endVoiceLocked(true)
			return VoiceUpdate{}, errVoiceEnded
		}
	}
	out := VoiceUpdate{
		CanSpeak: a.CanSpeak, CanPriority: a.CanSpeak && a.CanPriority, CanHear: a.CanHear,
		RequiresPTT: a.RequiresPTT, Video: batch,
	}
	if v.link == nil {
		out.Phase, out.Step = "connecting", v.interrupted
		if out.Step == "" {
			out.Step = "awaiting"
		}
		return out, nil
	}
	var err error
	out.Batch, err = v.link.Exchange(gate, packets)
	connected := out.Phase == "connected"
	if connected {
		v.retries, v.interrupted = 0, ""
	}
	if !v.guildVoice || !connected {
		out.MediaSessionID = ""
	}
	out.ClipsMayRecord = out.ClipsEnabled && v.allowVoiceRecording
	out.DrawingAvailable = connected && available
	out.CanShare = connected && a.CanShare && (a.StreamGeneration == 0 || v.publisher.active != nil)
	if out.CanShare {
		out.ScreenPerks = a.ScreenPerks
	}
	return out, err
}

func (s *Session) onVoiceDispatch(d gateway.Dispatch, server *voiceServer, stream streamFields) {
	var received time.Time
	if d.Type == "VOICE_CHANNEL_EFFECT_SEND" {
		received = time.Now()
	}
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	v := s.call
	if v == nil {
		return
	}
	a, ok := s.voiceAccessLocked(v)
	if !ok {
		return
	}
	v.gateMedia(a, v.input)
	if d.Type == "AUTH_SESSION_CHANGE" {
		v.releaseDrawings()
	}
	migrating := d.Type == "VOICE_SERVER_UPDATE" && server != nil && server.GuildID == v.guild && (server.ChannelID == v.channel || v.guild != 0 && server.ChannelID == 0)
	if migrating {
		v.echoes = nil
		s.closeStreamsLocked(v, true)
	} else if len(v.viewers.open) != 0 || v.publisher.active != nil {
		s.streamDispatchLocked(v, d, server, stream)
	}
	if d.Type == "VOICE_CHANNEL_EFFECT_SEND" {
		s.observeEchoLocked(v, d, received)
	} else if len(v.echoes) != 0 {
		v.revokeEchoes(d.Type)
	}
	v.effectSeq = max(v.effectSeq, d.Seq)
	if v.camera && (migrating || v.cameraBlocked) {
		v.cameraBlocked = true
		if v.link != nil {
			v.link.ExchangeVideo(voice.VideoInput{})
		}
	} else if v.camera && a.SelfVideo {
		v.cameraRequested = time.Time{}
	}
	if migrating {
		v.replaceServer(server)
	}
	if v.guild == 0 && (d.Type == "CALL_CREATE" || d.Type == "CALL_DELETE") {
		var call struct {
			ID snowflake.ID `json:"channel_id"`
		}
		if json.Unmarshal(d.Data, &call) == nil && call.ID == v.channel {
			if d.Type == "CALL_DELETE" {
				s.endVoiceLocked(false)
				return
			}
			v.message, v.created = a.MessageID, true
		}
	}
	if !a.Joined {
		return
	}
	if !v.joined && v.guild != 0 && v.stageID == 0 {
		scope, ok := v.st.ChannelScope(v.channel)
		v.guildVoice = ok && scope.Type == types.ChannelGuildVoice
	}
	v.joined = true
	if v.ring && v.created {
		v.ring = false
		go s.ringVoice(v)
	}
	if v.server != nil {
		s.openMediaLocked(v)
	}
}

func (s *Session) ringVoice(v *voiceCall) {
	s.voiceMu.Lock()
	if s.call != v {
		s.voiceMu.Unlock()
		return
	}
	access, ok := s.voiceAccessLocked(v)
	s.mu.Lock()
	token := s.token
	s.mu.Unlock()
	s.voiceMu.Unlock()
	if !ok || !access.CanRing {
		return
	}
	path := rest.Endpoints.CallRing(v.channel.String())
	if err := s.postForLogin(v.ctx, v.ctx, token, path, json.RawMessage(`{"recipients":null}`)); err != nil {
		s.voiceMu.Lock()
		defer s.voiceMu.Unlock()
		if s.call == v {
			s.endVoiceLocked(true)
		}
	}
}

func (v *voiceCall) replaceServer(server *voiceServer) {
	v.drawingEndpoint, v.allowDrawing = false, false
	if v.link != nil {
		v.link.Restrict(voice.AudioGate{})
		v.entranceUsed = v.entranceUsed || v.link.Connected()
		v.stopMedia()
		v.link = nil
		v.started = time.Now()
	}
	v.server, v.retries, v.interrupted = nil, 0, ""
	if server.Endpoint != "" && server.Token != "" {
		v.server = server
	}
}

func (s *Session) openMediaLocked(v *voiceCall) {
	server := v.server
	v.drawingEndpoint = strings.HasPrefix(strings.ToLower(server.Endpoint), "enam.")
	v.server = nil
	serverID := v.guild
	if serverID == 0 {
		serverID = v.channel
	}
	auth := voice.Credentials{
		ServerID: serverID, ChannelID: v.channel, UserID: v.account,
		SessionID: v.session, Token: server.Token, Stage: v.stageID != 0, SigningKey: s.voiceKeys[v.account],
	}
	link := &voice.Link{}
	link.SetPriority(s.voicePriority)
	ctx, cancel := context.WithCancel(v.ctx)
	v.link, v.mediaCtx, v.stopMedia = link, ctx, cancel
	go func() {
		err := link.Run(ctx, s.http, server.Endpoint, auth)
		s.voiceMu.Lock()
		defer s.voiceMu.Unlock()
		if s.call == v && v.link == link && err != nil {
			s.retryMediaLocked(v, server, err)
		}
	}()
}

func (s *Session) retryMediaLocked(v *voiceCall, server *voiceServer, cause error) {
	if v.ctx.Err() == nil {
		s.log.Warn("voice connection lost", "attempt", v.retries+1, "err", cause)
	}
	if errors.Is(cause, voice.ErrRejected) || v.retries >= 3 || v.ctx.Err() != nil {
		s.endVoiceLocked(true)
		return
	}
	v.echoes = nil
	s.closeStreamsLocked(v, true)
	v.retries++
	wait := time.Second << (v.retries - 1)
	retries := v.retries
	v.replaceServer(&voiceServer{})
	v.retries, v.interrupted = retries, "disconnected"
	if errors.Is(cause, voice.ErrNoRoute) {
		v.interrupted = "noRoute"
	}
	time.AfterFunc(wait, func() {
		s.voiceMu.Lock()
		defer s.voiceMu.Unlock()
		if s.call != v || v.ctx.Err() != nil || v.link != nil || v.server != nil || v.retries != retries {
			return
		}
		if _, ok := s.voiceAccessLocked(v); ok && v.joined {
			v.server = server
			s.openMediaLocked(v)
		}
	})
}
