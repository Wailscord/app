package session

import (
	"context"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

type GameCommand struct {
	REST       *rest.Client
	session    *Session
	conn       *gateway.Conn
	generation uint64
	account    snowflake.ID
	sessionID  string
}

func (s *Session) BeginGameCommand(account snowflake.ID, sessionID string) (*GameCommand, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := &GameCommand{session: s, conn: s.conn, generation: s.loginGeneration, account: account, sessionID: sessionID}
	if !c.currentLocked() {
		return nil, ErrNotLoggedIn
	}
	c.REST = s.rest.WithHeader("Authorization", s.token)
	return c, nil
}

func (c *GameCommand) currentLocked() bool {
	s := c.session
	return c.sessionID != "" && c.generation == s.loginGeneration && c.conn == s.conn && s.activeAccount(c.account) &&
		s.runCtx != nil && s.runCtx.Err() == nil && c.conn.SessionID() == c.sessionID
}

func (c *GameCommand) Current() bool {
	c.session.mu.Lock()
	defer c.session.mu.Unlock()
	return c.currentLocked()
}

func (c *GameCommand) Commit(ctx context.Context, action func() error) error {
	c.session.mu.Lock()
	defer c.session.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	if !c.currentLocked() {
		return ErrNotLoggedIn
	}
	return action()
}

func (s *Session) LibraryLaunch(account, app, sku snowflake.ID, dispatch func() error) func() error {
	st := s.State()
	return func() error {
		changed, err := st.WithLibraryLaunch(app, sku, dispatch)
		if changed {
			go s.libraryBranchChanged(account, app, app)
		}
		return err
	}
}

func (s *Session) libraryBranchChanged(account, app, branch snowflake.ID) {
	s.bus.Publish(localActivityTopic, nil)
	uid := account.String()
	var p persisted
	if err := s.file.Update(&p, func() error {
		if p.LibraryBranches == nil {
			p.LibraryBranches = make(map[string]map[snowflake.ID]snowflake.ID)
		}
		if p.LibraryBranches[uid] == nil {
			p.LibraryBranches[uid] = make(map[snowflake.ID]snowflake.ID)
		}
		p.LibraryBranches[uid][app] = branch
		return nil
	}); err != nil {
		s.log.Warn("save library branch", "err", err)
	}
}
