package app

import (
	"path/filepath"
	"testing"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/internal/storage"
)

func preferenceCore(t *testing.T) (*Core, *storage.File) {
	t.Helper()
	b := &bus.Bus{}
	sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	file := storage.NewFile(filepath.Join(t.TempDir(), "preferences.json"))
	return NewCore(Options{Bus: b, Session: sess, Preferences: file}), file
}

func TestPreferencesFromOlderVersionsStayInTheTray(t *testing.T) {
	c, file := preferenceCore(t)
	if err := file.Save(map[string]bool{"detectGames": true}); err != nil {
		t.Fatal(err)
	}
	p, err := c.loadPreferences()
	if err != nil || !p.MinimizeToTray || !p.CheckForUpdates || !p.DetectGames || p.OpenAtLogin || p.StartMinimized {
		t.Fatalf("preferences = %+v, %v", p, err)
	}
}

func TestSetPreferencesKeepsQuitOnClose(t *testing.T) {
	c, _ := preferenceCore(t)
	app := &AppService{c: c}
	p, err := app.Preferences()
	if err != nil {
		t.Fatal(err)
	}
	p.MinimizeToTray, p.DetectGames = false, true
	if err := app.SetPreferences(p); err != nil {
		t.Fatal(err)
	}
	if got, err := app.Preferences(); err != nil || got.MinimizeToTray || !got.DetectGames {
		t.Fatalf("saved preferences = %+v, %v", got, err)
	}
	if c.ClosesToTray() {
		t.Fatal("the window still closes to the tray")
	}
}

func TestStartMinimizedOnlyHidesLoginLaunches(t *testing.T) {
	c, file := preferenceCore(t)
	if c.StartsHidden([]string{loginArgument}) {
		t.Fatal("hidden without the switch")
	}
	if err := file.Save(Preferences{StartMinimized: true}); err != nil {
		t.Fatal(err)
	}
	if c.StartsHidden(nil) || c.StartsHidden([]string{"wailscord://-/settings"}) {
		t.Fatal("hidden although the user opened the app")
	}
	if !c.StartsHidden([]string{loginArgument}) || !c.hidden.Load() {
		t.Fatal("visible after a login launch")
	}
}
