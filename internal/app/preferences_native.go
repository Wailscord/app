//go:build !android

package app

import "errors"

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
