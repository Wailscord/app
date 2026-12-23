//go:build !android

package app

import (
	"context"
	"errors"
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

func openURL(a *application.App, url string) error { return a.Browser.OpenURL(url) }

func quit(a *application.App) error {
	a.Quit()
	return nil
}

func saveDialog(a *application.App, name, message string) (string, error) {
	return a.Dialog.SaveFile().SetFilename(name).SetMessage(message).PromptForSingleSelection()
}

func finishDownload(_ string, err error) error { return err }

func startNotifications(ctx context.Context, o application.ServiceOptions) (notificationCenter, error) {
	notes := notifications.New()
	if err := notes.ServiceStartup(ctx, o); err != nil {
		return nil, err
	}
	center := &threadedNotes{systemNotes: notes}
	return center, center.RemoveAllDeliveredNotifications()
}

func (s *AppService) HostStatus() (HostStatus, error) {
	status := HostStatus{Tray: trayVisible(), BatteryExempt: true}
	notes := s.c.desktop.notes
	if notes == nil {
		return status, nil
	}
	var err error
	status.Notifications, err = notes.CheckNotificationAuthorization()
	return status, err
}

func (s *AppService) OpenHostSettings(string) error {
	a := s.c.app.Load()
	if a == nil {
		return errNoApp
	}
	if runtime.GOOS != "darwin" {
		return errors.ErrUnsupported
	}
	return openURL(a, "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=io.github.wailscord")
}

func (c *Core) startHost(ctx context.Context) {
	c.restorePreferences()
	rpc, err := startGameRPC(ctx, c)
	if err != nil {
		c.log.Warn("game RPC unavailable", "err", err)
		return
	}
	c.gameRPC.Store(rpc)
}

func (c *Core) loginServer(context.Context) *gameRPCServer { return c.gameRPC.Load() }
