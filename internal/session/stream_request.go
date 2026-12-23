package session

import (
	"context"
	"encoding/json"
	"time"

	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

type streamRequest struct {
	cancel context.CancelFunc
	until  time.Time
}

func (s *Session) AskToStream(ctx context.Context, account snowflake.ID, sessionID, callID string, req state.StreamRequest, valid func() error) (json.RawMessage, error) {
	scope, err := s.captureRequestScope()
	if err != nil {
		return nil, err
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err := valid(); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	pending := &streamRequest{cancel: cancel}
	v := s.reserveStreamRequest(scope, account, sessionID, callID, req, pending)
	if v == nil {
		return nil, errActivityUnavailable
	}
	stop := context.AfterFunc(v.ctx, cancel)
	defer stop()
	sent := false
	defer func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.streamRequests[req.UserID] != pending {
			return
		}
		if !sent {
			delete(s.streamRequests, req.UserID)
			return
		}
		pending.cancel = nil
		pending.until = time.Now().Add(30 * time.Second)
	}()

	rc := s.rest.WithHeader("Authorization", scope.token)
	activity, ok := scope.st.StreamRequestSession(account, sessionID, req)
	if !ok || v.ctx.Err() != nil || ctx.Err() != nil {
		return nil, errActivityUnavailable
	}
	raw, err := rc.AskToStream(ctx, req.ChannelID, req.UserID, req.ApplicationID, activity, req.PartyID)
	sent = err == nil
	if ctx.Err() != nil || v.ctx.Err() != nil || !s.requestCurrent(scope) || valid() != nil {
		return nil, context.Canceled
	}
	return raw, err
}

func (s *Session) reserveStreamRequest(scope requestScope, account snowflake.ID, sessionID, callID string, req state.StreamRequest, pending *streamRequest) *voiceCall {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	v := s.call
	if v == nil || callID == "" || v.id != callID || v.st != scope.st || v.account != account || v.channel != req.ChannelID ||
		v.session != sessionID || !v.joined || v.stageID != 0 || v.ctx.Err() != nil || v.link == nil || !v.link.Connected() {
		return nil
	}
	if v.guild == 0 {
		a, ok := v.st.VoiceAccess(account, v.channel)
		if !ok || !a.Active || a.MessageID != v.message {
			return nil
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.activeAccount(account) || scope.generation != s.loginGeneration || !s.requestCurrentLocked(scope) {
		return nil
	}
	now := time.Now()
	for peer, r := range s.streamRequests {
		if r.cancel == nil && !now.Before(r.until) {
			delete(s.streamRequests, peer)
		}
	}
	if s.streamRequests[req.UserID] != nil || len(s.streamRequests) >= 256 {
		return nil
	}
	if s.streamRequests == nil {
		s.streamRequests = make(map[snowflake.ID]*streamRequest)
	}
	s.streamRequests[req.UserID] = pending
	return v
}
