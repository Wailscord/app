package app

import (
	"path/filepath"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/Wailscord/app/internal/storage"
)

func TestWindowColorSurvivesRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "window-color.json")
	service := &AppService{c: &Core{opts: Options{WindowColor: storage.NewFile(path)}}}
	fallback := SavedWindowColor(storage.NewFile(path))
	if err := service.SetWindowColor("#fb01a0"); err != nil {
		t.Fatal(err)
	}
	want := application.NewRGB(0xfb, 0x01, 0xa0)
	if got := SavedWindowColor(storage.NewFile(path)); got != want || got == fallback {
		t.Fatalf("saved color = %v, want %v", got, want)
	}
	for _, invalid := range []string{"", "fb01a0", "#fff", "#gg0000", "#-1fffe"} {
		if err := service.SetWindowColor(invalid); err == nil {
			t.Errorf("accepted %q", invalid)
		}
	}
	if got := SavedWindowColor(storage.NewFile(path)); got != want {
		t.Errorf("a refused color replaced the saved one: %v", got)
	}
}
