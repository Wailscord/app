//go:build !android

package app

import (
	"cmp"
	_ "embed"

	"github.com/wailsapp/wails/v3/pkg/application"
)

var (
	//go:embed trayicons/idle.png
	trayIdle []byte
	//go:embed trayicons/connected.png
	trayConnected []byte
	//go:embed trayicons/speaking.png
	traySpeaking []byte
	//go:embed trayicons/muted.png
	trayMuted []byte
	//go:embed trayicons/deafened.png
	trayDeafened []byte
)

func (t *CallTray) image() []byte {
	switch t.Icon {
	case "":
		return trayIdle
	case "deafened":
		return trayDeafened
	case "muted":
		return trayMuted
	case "speaking":
		return traySpeaking
	default:
		return trayConnected
	}
}

type callTray struct {
	item       *application.SystemTray
	state      CallTray
	open, quit string
	badge      int
}

func (s *AppService) setTrayBadge(count int) {
	s.trayMu.Lock()
	defer s.trayMu.Unlock()
	tray := &s.tray
	if tray.badge == count {
		return
	}
	tray.badge = count
	if tray.item != nil {
		tray.showIcon()
	}
}

func (t *callTray) showIcon() {
	setTrayIcon(t.item, t.state.image(), t.state.Icon != "", t.badge)
}

func (s *AppService) startTray(a *application.App) error {
	if !trayPersistent {
		return nil
	}
	s.trayMu.Lock()
	defer s.trayMu.Unlock()
	return s.showCallTray(a, nil)
}

func (s *AppService) SetTrayLabels(open, quit string) error {
	a := s.c.app.Load()
	if a == nil || !trayPersistent {
		return nil
	}
	s.trayMu.Lock()
	defer s.trayMu.Unlock()
	s.tray.open, s.tray.quit = open, quit
	if s.tray.state.Icon != "" {
		return nil
	}
	return s.showCallTray(a, nil)
}

func (t *callTray) idle() *CallTray {
	return &CallTray{Open: cmp.Or(t.open, "Open "+appName), Quit: cmp.Or(t.quit, "Quit "+appName)}
}

func (s *AppService) showCallTray(a *application.App, state *CallTray) error {
	tray := &s.tray
	if state == nil && !trayPersistent {
		if tray.item != nil {
			tray.item.Destroy()
			*tray = callTray{}
		}
		return nil
	}
	if state == nil {
		state = tray.idle()
	}
	if tray.item != nil && tray.state == *state {
		return nil
	}
	created := tray.item == nil
	if created {
		tray.item = a.SystemTray.New()
		tray.item.SetTooltip(appName)
		if trayPersistent {
			tray.item.OnClick(s.c.ShowMainWindow)
		}
	}
	previous := tray.state
	tray.state = *state
	if created || previous.Icon != state.Icon {
		tray.showIcon()
	}
	inCall := previous.Icon != "" && state.Icon != ""
	previous.Icon = state.Icon
	if created || !inCall || previous != *state {
		tray.item.SetMenu(s.callTrayMenu(a, state))
	}
	return nil
}

func (s *AppService) callTrayMenu(a *application.App, state *CallTray) *application.Menu {
	menu := a.Menu.New()
	menu.Add(state.Open).OnClick(func(*application.Context) { s.c.ShowMainWindow() })
	menu.AddSeparator()
	if state.Icon != "" {
		s.addCallItems(menu, state)
		menu.AddSeparator()
	}
	menu.Add(state.Quit).OnClick(func(*application.Context) { a.Quit() })
	return menu
}

func (s *AppService) addCallItems(menu *application.Menu, state *CallTray) {
	checkbox := func(item CallTrayItem, action string) {
		menu.AddCheckbox(item.Label, item.Checked).SetEnabled(item.Enabled).OnClick(func(*application.Context) { s.c.emit(EventCallTray, action) })
	}
	checkbox(state.Mute, "mute")
	checkbox(state.Deafen, "deafen")
	menu.Add(state.Settings).OnClick(func(*application.Context) {
		s.c.ShowMainWindow()
		s.c.emit(EventCallTray, "settings")
	})
}
