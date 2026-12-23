//go:build darwin && !ios

package games

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Wailscord/app/sdk/snowflake"
)

func TestLibraryLocations(t *testing.T) {
	dir := t.TempDir()
	open := func(id snowflake.ID) *Library {
		t.Helper()
		l, err := Open(dir, id, t.Context().Done())
		if err != nil {
			t.Fatal(err)
		}
		return l
	}
	library := open(41)
	drive, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	selected := ""
	pick := func() (string, error) { return selected, nil }
	call := func(edit *LocationEdit) InstallLocations {
		t.Helper()
		result, err := library.Locations(edit, pick, t.Context().Err)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	deny := func(edit LocationEdit) {
		t.Helper()
		if result, err := library.Locations(&edit, pick, t.Context().Err); err == nil || len(result.Folders) > 0 || strings.Contains(err.Error(), drive) {
			t.Fatalf("unexpected result for %+v: %+v, %v", edit, result, err)
		}
	}
	add := LocationEdit{Kind: "add"}
	if got := call(&add); len(got.Folders) != 1 || got.Folders[0].Path != primaryLocation || !got.Folders[0].Default || got.Revision != 0 {
		t.Fatalf("cancelled picker: %+v", got)
	}
	deny(LocationEdit{Kind: "remove"})
	selected = filepath.Join(drive, "missing")
	deny(add)
	selected = filepath.Join(drive, "keep")
	if err := os.WriteFile(selected, []byte("keep"), 0o600); err != nil {
		t.Fatal(err)
	}
	deny(add)
	selected = drive
	got := call(&add)
	if len(got.Folders) != 2 || got.Folders[1].Path != drive || got.Space[1] == nil || got.Space[1].TotalKB == 0 || got.Space[1].AvailableKB > got.Space[1].TotalKB {
		t.Fatalf("selected folder: %+v", got)
	}
	alias := filepath.Join(dir, "link")
	if err := os.Symlink(drive, alias); err != nil {
		t.Fatal(err)
	}
	selected, add.Revision = alias, got.Revision
	if dup := call(&add); len(dup.Folders) != 2 || dup.Revision != got.Revision {
		t.Fatalf("duplicate selection: %+v", dup)
	}
	deny(LocationEdit{Kind: "update", Index: 1, Revision: got.Revision, Label: "a\nb"})
	stale := LocationEdit{Kind: "remove", Index: 1, Revision: got.Revision}
	got = call(&LocationEdit{Kind: "update", Index: 1, Revision: got.Revision, Label: "Archive", Default: true})
	deny(stale)
	deny(LocationEdit{Kind: "remove", Index: 1, Revision: got.Revision})
	library = open(42)
	if got := call(nil); len(got.Folders) != 1 || got.Folders[0].Path != primaryLocation {
		t.Fatal("locations crossed accounts")
	}
	library = open(41)
	got = call(nil)
	if got.Folders[0].Default || !got.Folders[1].Default || got.Folders[1].Label != "Archive" {
		t.Fatalf("reopened: %+v", got)
	}
	got = call(&LocationEdit{Kind: "update", Revision: got.Revision, Default: true})
	got = call(&LocationEdit{Kind: "remove", Revision: got.Revision, Index: 1})
	if b, err := os.ReadFile(filepath.Join(drive, "keep")); err != nil || string(b) != "keep" || len(got.Folders) != 1 {
		t.Fatalf("removing the preference changed the chosen directory: %v", err)
	}
	selected = drive
	add.Revision = got.Revision
	call(&add)
	if err := os.Rename(drive, drive+"-detached"); err != nil {
		t.Fatal(err)
	}
	defer os.Rename(drive+"-detached", drive)
	if got := call(nil); got.Folders[1].Path != drive || got.Space[1] != nil {
		t.Fatalf("missing volume borrowed capacity: %+v", got)
	}
}

func TestLibraryLocationsRetireDuringPicker(t *testing.T) {
	for _, reason := range []string{"logout", "navigation"} {
		t.Run(reason, func(t *testing.T) {
			dir, drive := t.TempDir(), t.TempDir()
			login, logout := context.WithCancel(t.Context())
			defer logout()
			doc, leave := context.WithCancel(login)
			defer leave()
			l, err := Open(dir, 42, login.Done())
			if err != nil {
				t.Fatal(err)
			}
			got, err := l.Locations(&LocationEdit{Kind: "add"}, func() (string, error) {
				if reason == "logout" {
					logout()
				} else {
					leave()
				}
				return drive, nil
			}, doc.Err)
			if !errors.Is(err, context.Canceled) || len(got.Folders) != 0 {
				t.Fatalf("retired picker returned %+v, %v", got, err)
			}
			if _, err := os.Stat(l.locations.Path()); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("retired picker saved a path: %v", err)
			}
		})
	}
}
