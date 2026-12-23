package app

import (
	"context"
	"time"

	"github.com/Wailscord/app/internal/updates"
)

const recheckDelay = 30 * time.Second

func (c *Core) attendGate(st updates.Status) {
	c.mu.Lock()
	open := c.loginAllowed
	c.mu.Unlock()
	if open || c.sess.LoggedIn() {
		return
	}
	if st.Level != updates.LevelNone {
		c.revealHiddenStart()
	} else if len(st.Errors) > 0 {
		time.AfterFunc(recheckDelay, c.recheckUnseen)
	}
}

func (c *Core) revealHiddenStart() {
	if c.hidden.Load() {
		c.ShowMainWindow()
	}
}

func (c *Core) recheckUnseen() {
	c.mu.Lock()
	failed := c.update != nil && !c.loginAllowed && len(c.update.Errors) > 0
	c.mu.Unlock()
	a := c.app.Load()
	if failed && a != nil && a.Context().Err() == nil && !c.sess.Focused() && !c.sess.LoggedIn() {
		c.checkUpdates(context.Background())
	}
}
