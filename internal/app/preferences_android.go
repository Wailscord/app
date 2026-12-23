package app

import "github.com/Wailscord/app/internal/androidhost"

func (c *Core) applyHostPreferences(previous, next Preferences) error {
	if previous.LoginLinks != next.LoginLinks {
		return androidhost.ClaimLinks(next.LoginLinks)
	}
	return nil
}

func (c *Core) readHostPreferences(*Preferences) {}

func (c *Core) restoreHostPreferences(Preferences) error { return nil }
