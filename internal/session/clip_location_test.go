package session

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"testing"

	"github.com/Wailscord/app/internal/clips"
)

func moveClips(t *testing.T, b *broadcast, folder string) clips.Location {
	t.Helper()
	location, err := b.MoveClips(t.Context(), 1, "here", folder)
	if err != nil {
		t.Fatal(err)
	}
	return location
}

func fileNames(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	return names
}

func TestMoveClips(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	home, folder := filepath.Join(b.opts.DataDir, "clips-1"), t.TempDir()
	gallery := filepath.Join(folder, "Wailscord Clips 1")
	clip := saveTaggedClip(t, b)
	clip, err := b.EditLocalClip(t.Context(), 1, "here", clip.ID, clipRender(500))
	if err != nil {
		t.Fatal(err)
	}
	foreign := filepath.Join(home, "0b0e7a52-6f0c-4c43-9a55-6d3c3f1f7a11.clip")
	if err := os.WriteFile(foreign, []byte("not ours"), 0600); err != nil {
		t.Fatal(err)
	}
	if got, want := moveClips(t, b, folder), (clips.Location{Folder: folder, Chosen: true}); got != want {
		t.Fatalf("MoveClips() = %+v, want %+v", got, want)
	}
	checkClipMovies(t, b, clip, clipRender(500).Data, clipRender(500).Edits)
	if names := fileNames(t, home); !slices.Contains(names, filepath.Base(foreign)) || slices.Contains(names, clip.ID+".clip") {
		t.Fatalf("app data holds %v, want the foreign file and no copy of the clip", names)
	}
	for _, name := range []string{gallery, filepath.Join(gallery, clip.ID+".clip"), filepath.Join(gallery, ".integrity")} {
		if info, err := os.Stat(name); err != nil || runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0 {
			t.Fatalf("%s is not private: %v, %v", name, info.Mode(), err)
		}
	}
	for _, same := range []string{folder, gallery} {
		moveClips(t, b, same)
		checkClipMovies(t, b, clip, clipRender(500).Data, clipRender(500).Edits)
	}
	if got := moveClips(t, b, ""); got != (clips.Location{Folder: home}) {
		t.Fatalf("reset = %+v, want %s", got, home)
	}
	checkClipMovies(t, b, clip, clipRender(500).Data, clipRender(500).Edits)
	if _, err := os.Stat(gallery); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("left an empty gallery behind: %v", err)
	}
}

func TestMoveClipsKeepsEmptyGallery(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	folder := t.TempDir()
	moveClips(t, b, folder)
	moveClips(t, b, folder)
	clip := saveTaggedClip(t, b)
	checkClipMovies(t, b, clip, clipInput().Data, "")
}

func TestMoveClipsFailureKeepsGallery(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	folder := t.TempDir()
	gallery := filepath.Join(folder, "Wailscord Clips 1")
	first, second := saveTaggedClip(t, b), saveTaggedClip(t, b)
	keep := func(err error) {
		t.Helper()
		if err == nil {
			t.Fatal("moved")
		}
		list, listErr := b.LocalClips(t.Context(), 1, "here")
		if listErr != nil || len(list) != 2 {
			t.Fatalf("gallery after %v = %+v, %v", err, list, listErr)
		}
		if location, err := b.ClipLocation(t.Context(), 1, "here"); err != nil || location.Chosen {
			t.Fatalf("location = %+v, %v, want the app data directory", location, err)
		}
	}
	checks := 0
	keep(clips.Move(b.opts.DataDir, 1, folder, func() error {
		if checks++; checks == 2 {
			return context.Canceled
		}
		return nil
	}))
	if names := fileNames(t, folder); len(names) != 0 {
		t.Fatalf("a canceled move left %v", names)
	}
	if err := os.Mkdir(gallery, 0700); err != nil {
		t.Fatal(err)
	}
	blocked := filepath.Join(gallery, first.ID+".clip")
	if err := os.WriteFile(blocked, []byte("not ours"), 0600); err != nil {
		t.Fatal(err)
	}
	_, err := b.MoveClips(t.Context(), 1, "here", folder)
	keep(err)
	if data, err := os.ReadFile(blocked); err != nil || string(data) != "not ours" {
		t.Fatalf("overwrote another file: %q, %v", data, err)
	}
	if slices.Contains(fileNames(t, gallery), second.ID+".clip") {
		t.Fatal("left half of the gallery behind")
	}
	if err := os.Chmod(gallery, 0755); err != nil {
		t.Fatal(err)
	}
	_, err = b.MoveClips(t.Context(), 1, "here", folder)
	keep(err)
}

func TestMissingClipFolder(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	disk := filepath.Join(t.TempDir(), "disk")
	if err := os.Mkdir(disk, 0700); err != nil {
		t.Fatal(err)
	}
	moveClips(t, b, disk)
	clip := saveTaggedClip(t, b)
	if err := os.Rename(disk, disk+"-away"); err != nil {
		t.Fatal(err)
	}
	if _, err := b.LocalClips(t.Context(), 1, "here"); !errors.Is(err, clips.ErrFolder) {
		t.Fatalf("a missing disk looked like an empty gallery: %v", err)
	}
	if location, err := b.ClipLocation(t.Context(), 1, "here"); err != nil || location != (clips.Location{Folder: disk, Chosen: true, Missing: true}) {
		t.Fatalf("location = %+v, %v", location, err)
	}
	if _, err := os.Stat(disk); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("recreated the folder of a missing disk")
	}
	moveClips(t, b, "")
	if list, err := b.LocalClips(t.Context(), 1, "here"); err != nil || len(list) != 0 {
		t.Fatalf("gallery = %+v, %v", list, err)
	}
	if err := os.Rename(disk+"-away", disk); err != nil {
		t.Fatal(err)
	}
	moveClips(t, b, disk)
	checkClipMovies(t, b, clip, clipInput().Data, "")
}

func TestClipFolderPerAccount(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	folder := t.TempDir()
	saveTaggedClip(t, b)
	moveClips(t, b, folder)
	b.beginEmbeddedActivityReady(json.RawMessage(`{"session_id":"next"}`))
	b.userID = "2"
	if location, err := b.ClipLocation(t.Context(), 2, "next"); err != nil || location.Chosen {
		t.Fatalf("location = %+v, %v, want the default", location, err)
	}
	if _, err := b.MoveClips(t.Context(), 2, "next", folder); err != nil {
		t.Fatal(err)
	}
	if list, err := b.LocalClips(t.Context(), 2, "next"); err != nil || len(list) != 0 {
		t.Fatalf("another account's gallery = %+v, %v", list, err)
	}
	if _, err := b.MoveClips(t.Context(), 1, "next", ""); err == nil {
		t.Fatal("moved the gallery of an account that isn't active")
	}
}
