package session

import (
	"context"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

type appChannelIdentity struct {
	account, application, bot snowflake.ID
	sessionID, project        string
	target                    ChannelActivityTarget
}

func (id *appChannelIdentity) allowedLocked(s *Session) bool {
	if id.target.GuildSource {
		return s.st.CanSupplyActivitySource(id.account, id.target.GuildID, id.target.ChannelID, id.application, id.bot)
	}
	return s.st.ActivityRoomPermissions(state.ActivityRoom{
		Account: id.account, SessionID: id.sessionID, Guild: id.target.GuildID, Channel: id.target.ChannelID,
		Application: id.application, Bot: id.bot, AppChannel: id.target.AppChannel, VoiceApp: id.target.VoiceCallID != "",
	}) != 0
}

func (id *appChannelIdentity) currentLocked(s *Session) bool {
	return s.activeActivitySessionLocked(id.account, id.sessionID) && id.allowedLocked(s)
}

type AppChannelWatch struct {
	appChannelIdentity
	session *Session
	ctx     context.Context
	cancel  context.CancelFunc
}

type appChannelPosition struct {
	owner appChannelIdentity
	hash  string
}

func (s *Session) WatchAppChannel(account snowflake.ID, sessionID string, application, bot snowflake.ID, project string, target ChannelActivityTarget) (*AppChannelWatch, error) {
	voice := target.VoiceCallID != ""
	if !target.Frame() || target.BotID != 0 || target.InstanceID != "" || application == whiteboardApplicationID {
		return nil, errActivityUnavailable
	}
	if target.GuildSource && (target.AppChannel || voice) || target.AppChannel && voice {
		return nil, errActivityUnavailable
	}
	if voice {
		s.voiceMu.Lock()
		defer s.voiceMu.Unlock()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.activeActivitySessionLocked(account, sessionID) {
		return nil, ErrNotLoggedIn
	}
	live := &s.embeddedActivities
	parent := live.ctx
	if voice {
		parent = s.activityVoiceLocked(account, sessionID, target)
		if parent == nil {
			return nil, errActivityUnavailable
		}
	}
	id := appChannelIdentity{account: account, application: application, bot: bot, sessionID: sessionID, project: project, target: target}
	if !id.allowedLocked(s) {
		return nil, errActivityUnavailable
	}
	if live.appChannels == nil {
		live.appChannels = make(map[*AppChannelWatch]struct{})
	}
	if saved, ok := live.positions[target.ChannelID]; ok && saved.owner != id {
		delete(live.positions, target.ChannelID)
	}
	ctx, cancel := context.WithCancel(parent)
	watch := &AppChannelWatch{appChannelIdentity: id, session: s, ctx: ctx, cancel: cancel}
	live.appChannels[watch] = struct{}{}
	return watch, nil
}

func (w *AppChannelWatch) Context() context.Context { return w.ctx }

func (w *AppChannelWatch) Close() {
	w.session.mu.Lock()
	defer w.session.mu.Unlock()
	delete(w.session.embeddedActivities.appChannels, w)
	w.cancel()
}

func (w *AppChannelWatch) SetRelaunchHash(hash string) bool {
	if !w.target.AppChannel || w.project == "" {
		return false
	}
	s := w.session
	s.mu.Lock()
	defer s.mu.Unlock()
	if w.ctx.Err() != nil || !w.currentLocked(s) {
		return false
	}
	live := &s.embeddedActivities
	if hash == "" {
		delete(live.positions, w.target.ChannelID)
		return true
	}
	if live.positions == nil {
		live.positions = make(map[snowflake.ID]appChannelPosition)
	}
	live.positions[w.target.ChannelID] = appChannelPosition{w.appChannelIdentity, hash}
	return true
}

func (w *AppChannelWatch) TakeRelaunchHash() string {
	if !w.target.AppChannel {
		return ""
	}
	s := w.session
	s.mu.Lock()
	defer s.mu.Unlock()
	positions := s.embeddedActivities.positions
	saved, ok := positions[w.target.ChannelID]
	if !ok || saved.owner != w.appChannelIdentity || w.ctx.Err() != nil || !w.currentLocked(s) {
		return ""
	}
	delete(positions, w.target.ChannelID)
	return saved.hash
}

func (s *Session) checkAppChannelsLocked(d gateway.Dispatch) {
	live := &s.embeddedActivities
	for watch := range live.appChannels {
		if watch.ctx.Err() != nil || watch.target.lostIdentity(watch.account, d) || !watch.currentLocked(s) {
			watch.cancel()
			delete(live.appChannels, watch)
		}
	}
	for channel, saved := range live.positions {
		if saved.owner.target.lostIdentity(saved.owner.account, d) || !saved.owner.currentLocked(s) {
			delete(live.positions, channel)
		}
	}
}

func (a *embeddedActivityState) cancelAppChannels() {
	for watch := range a.appChannels {
		watch.cancel()
	}
	a.appChannels, a.positions = nil, nil
}
