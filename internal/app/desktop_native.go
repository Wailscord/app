//go:build !android

package app

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"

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

func chooseFolder(a *application.App) (string, error) {
	return a.Dialog.OpenFile().CanChooseFiles(false).CanChooseDirectories(true).CanCreateDirectories(true).
		ResolvesAliases(true).SetMessage("Choose a folder for the files").PromptForSingleSelection()
}

func folderName(folder string) string { return filepath.Base(folder) }

func createInFolder(folder, name string) (string, error) {
	ext := filepath.Ext(name)
	free := name
	for n := 1; n < 10_000; n++ {
		f, err := os.OpenFile(filepath.Join(folder, free), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if err == nil {
			return f.Name(), f.Close()
		}
		if !errors.Is(err, fs.ErrExist) {
			return "", err
		}
		free = fmt.Sprintf("%s (%d)%s", strings.TrimSuffix(name, ext), n, ext)
	}
	return "", errors.New("too many files with this name")
}

func startNotifications(ctx context.Context, o application.ServiceOptions) (notificationCenter, error) {
	notes := notifications.New()
	if err := notes.ServiceStartup(ctx, o); err != nil {
		return nil, err
	}
	center := &threadedNotes{systemNotes: notes}
	return center, center.RemoveAllDeliveredNotifications()
}

func (s *AppService) HostStatus() (HostStatus, error) {
	status := HostStatus{Tray: trayVisible()}
	notes := s.c.desktop.notes
	if notes == nil {
		return status, nil
	}
	var err error
	status.Notifications, err = notes.CheckNotificationAuthorization()
	return status, err
}

func (s *AppService) OpenNotificationSettings() error {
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
