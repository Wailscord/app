package main

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/Wailscord/app/internal/storage"
)

func TestWindowRestoreAcrossDisplays(t *testing.T) {
	primary := &application.Screen{
		Bounds:   application.Rect{Width: 1440, Height: 900},
		WorkArea: application.Rect{Y: 28, Width: 1440, Height: 810},
	}
	left := &application.Screen{
		Bounds:   application.Rect{X: -1920, Y: -180, Width: 1920, Height: 1080},
		WorkArea: application.Rect{X: -1920, Y: -152, Width: 1920, Height: 1052},
	}
	file := storage.NewFile(filepath.Join(t.TempDir(), "window.json"))
	saved := windowState{
		Bounds:    application.Rect{X: -1600, Y: -100, Width: 1200, Height: 790},
		Maximized: true,
		Minimized: true,
	}
	if err := file.Save(saved); err != nil {
		t.Fatal(err)
	}
	if got := loadWindowState(file, []*application.Screen{primary, left}); got != saved {
		t.Errorf("window on secondary display = %+v, want %+v", got, saved)
	}
	if got := loadWindowState(file, []*application.Screen{primary}); got != (windowState{}) {
		t.Errorf("window on disconnected display = %+v, want centered window", got)
	}
}

func TestWindowRestoreWorkArea(t *testing.T) {
	file := storage.NewFile(filepath.Join(t.TempDir(), "window.json"))
	screens := []*application.Screen{{
		Bounds:   application.Rect{Width: 1440, Height: 900},
		WorkArea: application.Rect{X: 60, Y: 28, Width: 1380, Height: 872},
	}}
	for _, tc := range []struct {
		name string
		json string
		want application.Rect
	}{
		{"partial write", `{"bounds":{"X":10,"Y":30,"Width":1080,"Height":640},`, application.Rect{}},
		{"tiny window", `{"bounds":{"X":10,"Y":32,"Width":440,"Height":250}}`, application.Rect{X: 10, Y: 32, Width: 940, Height: 500}},
		{"too large for native frame", `{"bounds":{"Width":4294967300,"Height":720}}`, application.Rect{}},
		{"only margin visible", `{"bounds":{"X":-908,"Y":40,"Width":1000,"Height":530}}`, application.Rect{}},
		{"crosses margin", `{"bounds":{"X":-907,"Y":40,"Width":1000,"Height":530}}`, application.Rect{X: -907, Y: 40, Width: 1000, Height: 530}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := os.WriteFile(file.Path(), []byte(tc.json), 0o600); err != nil {
				t.Fatal(err)
			}
			if got := loadWindowState(file, screens); got.Bounds != tc.want {
				t.Errorf("restored bounds = %+v, want %+v", got.Bounds, tc.want)
			}
		})
	}
}
