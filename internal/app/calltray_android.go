package app

import (
	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/Wailscord/app/internal/androidhost"
)

type callTray struct{ state *CallTray }

func (s *AppService) showCallTray(_ *application.App, state *CallTray) error {
	previous := s.tray.state
	s.tray.state = state
	if state == nil {
		if previous == nil {
			return nil
		}
		return androidhost.SetCall(nil)
	}
	next := callNotification(state)
	if previous != nil && callNotification(previous) == next {
		return nil
	}
	return androidhost.SetCall(&next)
}

func (s *AppService) startTray(*application.App) error { return nil }

func (s *AppService) SetTrayLabels(_, _ string) error { return nil }

func (s *AppService) setTrayBadge(int) {}

func trayVisible() bool { return false }

func callNotification(state *CallTray) androidhost.Call {
	return androidhost.Call{
		Title: state.Channel, Mute: state.Mute.Label, Muted: state.Mute.Checked, CanMute: state.Mute.Enabled, Disconnect: state.Disconnect,
	}
}
