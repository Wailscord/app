//go:build linux && !android

package app

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/internal/xdg"
)

func (s *AppService) showAppIcon(_ *application.App, icon []byte) error {
	data := xdg.DataHome()
	if data == "" {
		return errors.New("the icon folder is unknown")
	}
	return saveThemeIcon(filepath.Join(data, "icons", "hicolor"), icon)
}

func saveThemeIcon(theme string, icon []byte) error {
	path := filepath.Join(theme, "512x512", "apps", "io.github.wailscord.png")
	if len(icon) == 0 {
		if err := os.Remove(path); errors.Is(err, fs.ErrNotExist) {
			return nil
		} else if err != nil {
			return err
		}
	} else {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return err
		}
		if err := storage.WriteAtomic(path, icon, 0o644); err != nil {
			return err
		}
	}
	now := time.Now()
	return os.Chtimes(theme, now, now)
}
