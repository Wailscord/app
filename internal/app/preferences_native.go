//go:build !android

package app

import (
	"errors"

	"github.com/Wailscord/app/internal/session"
)

func (c *Core) applyHostPreferences(previous, next Preferences) error {
	if previous.LoginLinks != next.LoginLinks {
		if err := claimDiscordLinks(next.LoginLinks); err != nil {
			return err
		}
	}
	if previous.OpenAtLogin != next.OpenAtLogin {
		return c.setOpenAtLogin(next.OpenAtLogin)
	}
	return nil
}

func (c *Core) readHostPreferences(p *Preferences) { p.OpenAtLogin = c.opensAtLogin() }

func (c *Core) restoreHostPreferences(p Preferences) error {
	return errors.Join(claimDiscordLinks(p.LoginLinks), c.refreshOpenAtLogin())
}

func (c *Core) hostConnection(session.ConnectionEvent) {}

func (c *Core) hostSignedOut() { c.revealHiddenStart() }

func (c *Core) hostGate() { c.revealHiddenStart() }

func (c *Core) revealHiddenStart() {
	if c.hidden.Load() {
		c.ShowMainWindow()
	}
}
