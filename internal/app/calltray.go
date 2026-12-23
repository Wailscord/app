package app

const EventCallTray = "app:call-tray"

type CallTrayItem struct {
	Label   string `json:"label"`
	Checked bool   `json:"checked"`
	Enabled bool   `json:"enabled"`
}

type CallTray struct {
	Icon       string       `json:"icon"`
	Mute       CallTrayItem `json:"mute"`
	Deafen     CallTrayItem `json:"deafen"`
	Open       string       `json:"open"`
	Settings   string       `json:"settings"`
	Quit       string       `json:"quit"`
	Disconnect string       `json:"disconnect"`
	Channel    string       `json:"channel"`
}

func (s *AppService) SetCallTray(state *CallTray) error {
	a := s.c.app.Load()
	if a == nil {
		return nil
	}
	s.trayMu.Lock()
	defer s.trayMu.Unlock()
	return s.showCallTray(a, state)
}
