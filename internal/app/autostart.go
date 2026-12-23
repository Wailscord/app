//go:build !android && !linux

package app

import "github.com/wailsapp/wails/v3/pkg/application"

func (c *Core) setOpenAtLogin(on bool) error {
	a := c.app.Load()
	if a == nil {
		return errNoApp
	}
	if !on {
		return a.Autostart.Disable()
	}
	return a.Autostart.EnableWithOptions(application.AutostartOptions{Arguments: []string{loginArgument}})
}

func (c *Core) opensAtLogin() bool {
	a := c.app.Load()
	if a == nil {
		return false
	}
	on, err := a.Autostart.IsEnabled()
	if err != nil {
		c.log.Warn("read login item", "err", err)
	}
	return on
}

func (c *Core) refreshOpenAtLogin() error { return nil }
