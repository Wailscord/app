package app

import (
	"errors"
	"slices"
)

type Preferences struct {
	Background      bool `json:"background"`
	BackgroundAsked bool `json:"backgroundAsked"`
	MinimizeToTray  bool `json:"minimizeToTray"`
	OpenAtLogin     bool `json:"openAtLogin"`
	StartMinimized  bool `json:"startMinimized"`
	DetectGames     bool `json:"detectGames"`
	LoginLinks      bool `json:"loginLinks"`
}

func (s *AppService) Preferences() (Preferences, error) {
	s.c.preferencesMu.Lock()
	defer s.c.preferencesMu.Unlock()
	return s.c.currentPreferences()
}

func (c *Core) currentPreferences() (Preferences, error) {
	p, err := c.loadPreferences()
	if err == nil {
		c.readHostPreferences(&p)
	}
	return p, err
}

func (c *Core) loadPreferences() (Preferences, error) {
	p := Preferences{MinimizeToTray: true}
	if c.opts.Preferences == nil {
		return p, errors.New("preferences are unavailable")
	}
	err := c.opts.Preferences.Load(&p)
	return p, err
}

func (s *AppService) SetPreferences(p Preferences) error {
	s.c.preferencesMu.Lock()
	defer s.c.preferencesMu.Unlock()
	previous, err := s.c.currentPreferences()
	if err != nil {
		return err
	}
	if err := s.c.applyHostPreferences(previous, p); err != nil {
		return err
	}
	if err := s.c.opts.Preferences.Save(p); err != nil {
		return err
	}
	s.c.sess.SetAutomaticGames(p.DetectGames)
	return nil
}

func (c *Core) restorePreferences() {
	c.preferencesMu.Lock()
	defer c.preferencesMu.Unlock()
	p, err := c.loadPreferences()
	if err != nil {
		c.log.Warn("load preferences", "err", err)
		return
	}
	c.sess.SetAutomaticGames(p.DetectGames)
	if err := c.restoreHostPreferences(p); err != nil {
		c.log.Warn("restore preferences", "err", err)
	}
}

func (c *Core) acceptsLoginLinks() bool {
	c.preferencesMu.Lock()
	defer c.preferencesMu.Unlock()
	p, err := c.loadPreferences()
	return err == nil && p.LoginLinks
}

type HostStatus struct {
	Tray          bool `json:"tray"`
	Notifications bool `json:"notifications"`
	BatteryExempt bool `json:"batteryExempt"`
	Restricted    bool `json:"restricted"`
}

const loginArgument = "--opened-at-login"

func (c *Core) StartsHidden(args []string) bool {
	if !slices.Contains(args, loginArgument) && !openedAtLogin() {
		return false
	}
	c.preferencesMu.Lock()
	defer c.preferencesMu.Unlock()
	p, err := c.loadPreferences()
	hidden := err == nil && p.StartMinimized
	c.hidden.Store(hidden)
	return hidden
}

func (c *Core) ClosesToTray() bool {
	c.preferencesMu.Lock()
	defer c.preferencesMu.Unlock()
	p, err := c.loadPreferences()
	return err == nil && p.MinimizeToTray && trayVisible()
}
