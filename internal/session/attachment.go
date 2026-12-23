package session

import (
	"context"
	"encoding/json/v2"
	"errors"

	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *Session) activeAccount(accountID snowflake.ID) bool {
	return accountID != 0 && s.conn != nil && s.ready.Load() && s.userID == accountID.String()
}

func (s *Session) withDownload(ctx context.Context, accountID snowflake.ID, download func(context.Context, *state.State, string, func() error) (bool, error)) (bool, error) {
	s.mu.Lock()
	st, token, login := s.st, s.token, s.runCtx
	active := s.activeAccount(accountID)
	s.mu.Unlock()
	if !active || login.Err() != nil {
		return false, ErrNotLoggedIn
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(login, cancel)
	defer stop()
	check := func() error {
		if err := ctx.Err(); err != nil {
			return err
		}
		s.mu.Lock()
		current := s.st == st && s.runCtx == login && s.activeAccount(accountID)
		s.mu.Unlock()
		if !current || login.Err() != nil {
			return context.Canceled
		}
		return nil
	}
	return download(ctx, st, token, check)
}

func (s *Session) WithAttachment(ctx context.Context, accountID, channelID, messageID, attachmentID snowflake.ID, save func(context.Context, types.Attachment, func() error) (bool, error)) (bool, error) {
	return s.withDownload(ctx, accountID, func(ctx context.Context, st *state.State, token string, current func() error) (bool, error) {
		file, allowed, err := st.BeginAttachment(accountID, channelID, messageID, attachmentID)
		if err != nil {
			return false, err
		}
		check := func() error {
			if err := current(); err != nil {
				return err
			}
			return allowed()
		}
		if file.ID == 0 {
			raw, err := s.rest.WithHeader("Authorization", token).Message(ctx, channelID, messageID)
			if err != nil {
				return false, errors.New("could not load the attachment's message")
			}
			item, ok := types.AttachmentJSON(raw, channelID, messageID, attachmentID)
			if !ok || json.Unmarshal(item, &file) != nil {
				return false, errors.New("invalid or missing attachment on message")
			}
		}
		if err := check(); err != nil {
			return false, err
		}
		return save(ctx, file, check)
	})
}

func (s *Session) WithBackupCodes(ctx context.Context, accountID snowflake.ID, save func(check func() error) (bool, error)) (bool, error) {
	scope, err := s.captureRequestScope()
	if err != nil {
		return false, err
	}
	if accountID == 0 || scope.userID != accountID.String() {
		return false, ErrNotLoggedIn
	}
	current := scope.st.BeginRecoveryExport()
	check := func() error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if !s.ready.Load() || !s.requestCurrent(scope) || !current() {
			return context.Canceled
		}
		return nil
	}
	if err := check(); err != nil {
		return false, err
	}
	return save(check)
}

func (s *Session) WithSound(ctx context.Context, accountID, guildID snowflake.ID, save func(context.Context, func() error) (bool, error)) (bool, error) {
	return s.withDownload(ctx, accountID, func(ctx context.Context, st *state.State, _ string, current func() error) (bool, error) {
		check := func() error {
			if err := current(); err != nil {
				return err
			}
			me, permissions := st.ExpressionPermissions(guildID)
			if me != accountID {
				return ErrNotLoggedIn
			}
			if permissions == 0 {
				return errors.New("missing access to guild expressions")
			}
			return nil
		}
		if err := check(); err != nil {
			return false, err
		}
		return save(ctx, check)
	})
}
