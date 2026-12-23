package app

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSaveCalendarEvent(t *testing.T) {
	const text = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR"
	valid := func() error { return nil }
	file := filepath.Join(t.TempDir(), "discord-event.ics")
	for _, bad := range []string{"", "plain text", "BEGIN:VCALENDAR\r\n"} {
		if saved, err := saveCalendarEvent(t.Context(), bad, valid, func() (string, error) { return file, nil }); saved || err == nil {
			t.Fatalf("accepted %q", bad)
		}
	}
	if saved, err := saveCalendarEvent(t.Context(), text, valid, func() (string, error) { return "", nil }); saved || err != nil {
		t.Fatalf("cancellation: %v, %v", saved, err)
	}
	if saved, err := saveCalendarEvent(t.Context(), text, valid, func() (string, error) { return file + ".sh", nil }); saved || err == nil {
		t.Fatal("accepted another file type")
	}
	if saved, err := saveCalendarEvent(t.Context(), text, valid, func() (string, error) { return file, nil }); !saved || err != nil {
		t.Fatalf("save: %v, %v", saved, err)
	}
	if data, err := os.ReadFile(file); err != nil || string(data) != text {
		t.Fatalf("saved %q, %v", data, err)
	}
}
