//go:build linux && !android

package app

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/internal/xdg"
)

func startupEntry() string {
	return filepath.Join(xdg.ConfigHome(), "autostart", "io.github.wailscord.desktop")
}

func (c *Core) setOpenAtLogin(on bool) error {
	if !on {
		if err := os.Remove(startupEntry()); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		return nil
	}
	program, _, err := installedProgram()
	if err != nil {
		return err
	}
	entry := "[Desktop Entry]\nType=Application\nName=Wailscord\nIcon=io.github.wailscord\nExec=" +
		xdg.QuoteExec(program) + " " + loginArgument + "\nTerminal=false\n"
	return storage.WriteAtomic(startupEntry(), []byte(entry), 0o644)
}

func (c *Core) opensAtLogin() bool {
	raw, err := os.ReadFile(startupEntry())
	if err != nil {
		return false
	}
	entry := xdg.Section(string(raw), "Desktop Entry")
	return entry["Hidden"] != "true" && entry["X-GNOME-Autostart-enabled"] != "false"
}

func (c *Core) refreshOpenAtLogin() error {
	if !c.opensAtLogin() {
		return nil
	}
	return c.setOpenAtLogin(true)
}
