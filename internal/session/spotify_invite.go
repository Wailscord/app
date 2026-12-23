package session

import (
	"context"
	"encoding/json/v2"
	"errors"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

func spotifySharingEnabled(raw []byte) bool {
	var connections []struct {
		Type         string `json:"type"`
		Verified     bool   `json:"verified"`
		Revoked      *bool  `json:"revoked"`
		ShowActivity bool   `json:"show_activity"`
	}
	if json.Unmarshal(raw, &connections) != nil {
		return false
	}
	found := false
	for _, c := range connections {
		if c.Type == "" {
			return false
		}
		if c.Type != "spotify" {
			continue
		}
		if found || !c.Verified || c.Revoked == nil || *c.Revoked || !c.ShowActivity {
			return false
		}
		found = true
	}
	return found
}

func (s *Session) SendSpotifyInvite(ctx context.Context, account snowflake.ID, sessionID string, req state.SpotifyInviteRequest, valid func() error) error {
	scope, err := s.captureRequestScope()
	if err != nil {
		return err
	}
	if scope.token == "" || scope.userID != account.String() {
		return ErrNotLoggedIn
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(scope.login, cancel)
	defer stop()
	current := func() error {
		if err := valid(); err != nil {
			return err
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if !s.ready.Load() || scope.generation != s.loginGeneration || !s.requestCurrentLocked(scope) {
			return context.Canceled
		}
		return ctx.Err()
	}
	if err := current(); err != nil {
		return err
	}
	activitySession, ok := scope.st.SpotifyInviteSession(account, sessionID, req)
	if !ok {
		return errActivityUnavailable
	}
	unchanged := func() bool {
		id, ok := scope.st.SpotifyInviteSession(account, sessionID, req)
		return ok && id == activitySession
	}
	rc := s.rest.WithHeader("Authorization", scope.token)
	connections, err := rc.Connections(ctx)
	if err == nil && (!unchanged() || !spotifySharingEnabled(connections)) {
		return errActivityUnavailable
	}
	if stale := current(); stale != nil {
		return stale
	}
	if err != nil {
		return spotifyInviteFailure(err)
	}
	if !unchanged() {
		return errActivityUnavailable
	}
	err = rc.SendSpotifyInvite(ctx, req.ChannelID, account, activitySession)
	if stale := current(); stale != nil {
		return stale
	}
	return spotifyInviteFailure(err)
}

func spotifyInviteFailure(err error) error {
	if err == nil {
		return nil
	}
	if api, ok := errors.AsType[*httpx.APIError](err); ok {
		return &httpx.APIError{Status: api.Status, Code: api.Code}
	}
	return errActivityUnavailable
}
