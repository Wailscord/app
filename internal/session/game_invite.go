package session

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *Session) AskToJoinGame(ctx context.Context, account snowflake.ID, sessionID string, target state.GameJoinTarget, valid func() error) (json.RawMessage, error) {
	scope, err := s.captureRequestScope()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(scope.login, cancel)
	defer stop()
	available := func(dm *types.Channel) bool {
		return ctx.Err() == nil && valid() == nil && scope.userID == account.String() && s.ready.Load() && s.requestCurrent(scope) &&
			scope.st.CanAskToJoin(account, sessionID, target, dm)
	}
	if !available(nil) {
		return nil, errActivityUnavailable
	}
	rc := s.rest.WithHeader("Authorization", scope.token)
	raw, err := rc.CreateDM(ctx, []snowflake.ID{target.UserID}, "")
	if err != nil {
		return nil, err
	}
	var dm types.Channel
	if json.Unmarshal(raw, &dm) != nil || !available(&dm) {
		return nil, errActivityUnavailable
	}
	err = rc.AskToJoinGame(ctx, dm.ID, target.ApplicationID, target.ActivitySessionID, target.PartyID)
	if !s.requestCurrent(scope) || valid() != nil {
		return nil, context.Canceled
	}
	if err != nil {
		return nil, err
	}
	return raw, nil
}

func (s *Session) SendGameInvite(ctx context.Context, account snowflake.ID, sessionID string, req state.GameInviteRequest, valid func() error) error {
	return s.sendPartyInvite(ctx, account, valid, func(st *state.State) (string, bool) {
		return st.GameInviteSession(account, sessionID, req, time.Now())
	}, func(ctx context.Context, rc *rest.Client, session string) error {
		return rc.SendGameInvite(ctx, req.ChannelID, req.ApplicationID, session, req.PartyID)
	})
}

func (s *Session) SendWatchInvite(ctx context.Context, account snowflake.ID, sessionID string, req state.WatchInviteRequest, valid func() error) error {
	return s.sendPartyInvite(ctx, account, valid, func(st *state.State) (string, bool) {
		return st.WatchInviteSession(account, sessionID, req)
	}, func(ctx context.Context, rc *rest.Client, session string) error {
		return rc.SendWatchInvite(ctx, req.ChannelID, req.ApplicationID, session, req.PartyID)
	})
}

func (s *Session) sendPartyInvite(ctx context.Context, account snowflake.ID, valid func() error,
	resolve func(*state.State) (string, bool), post func(context.Context, *rest.Client, string) error) error {
	scope, err := s.captureRequestScope()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(scope.login, cancel)
	defer stop()
	if err := valid(); err != nil {
		return err
	}
	current := func() bool {
		s.mu.Lock()
		defer s.mu.Unlock()
		return s.ready.Load() && s.loginGeneration == scope.generation && s.requestCurrentLocked(scope)
	}
	if scope.userID != account.String() || !current() {
		return ErrNotLoggedIn
	}
	if _, ok := resolve(scope.st); !ok || ctx.Err() != nil || valid() != nil || !current() {
		return errors.New("game invitation no longer available")
	}
	activitySession, ok := resolve(scope.st)
	if !ok || ctx.Err() != nil {
		return errors.New("game invitation no longer available")
	}
	rc := s.rest.WithHeader("Authorization", scope.token)
	err = post(ctx, rc, activitySession)
	if !s.requestCurrent(scope) || valid() != nil {
		return context.Canceled
	}
	return err
}
