package app

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/storage"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func folderFixture(t *testing.T, folder, chosen string) (*folderDownload, *int) {
	asked := new(int)
	return &folderDownload{
		file: storage.NewFile(filepath.Join(t.TempDir(), "folder.json")), folder: folder, create: createInFolder,
		choose: func() (string, error) {
			*asked++
			return chosen, nil
		},
	}, asked
}

func saveNamed(t *testing.T, name string, status int) func(snowflake.ID, func(string) (string, error)) (bool, error) {
	return func(id snowflake.ID, prompt func(string) (string, error)) (bool, error) {
		a := types.Attachment{ID: id, Filename: name, URL: signedAttachment, Size: 3}
		return saveAttachment(t.Context(), a, func() error { return nil }, prompt, func(context.Context, *url.URL) (*http.Response, error) {
			if id == 2 && status == 0 {
				return nil, errors.New("offline")
			}
			return &http.Response{StatusCode: 200, ContentLength: 3, Body: io.NopCloser(strings.NewReader("new"))}, nil
		})
	}
}

func contents(t *testing.T, dir string) map[string]string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]string{}
	for _, entry := range entries {
		data, err := os.ReadFile(filepath.Join(dir, entry.Name()))
		if err != nil {
			t.Fatal(err)
		}
		out[entry.Name()] = string(data)
	}
	return out
}

func TestSaveFolderKeepsExistingFiles(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "cat.png"), []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}
	d, asked := folderFixture(t, "", dir)
	result, err := d.save([]snowflake.ID{1, 2, 3}, saveNamed(t, "cat.png", 200))
	if err != nil || result.Saved != 3 || result.Failed != 0 || result.Folder != filepath.Base(dir) || *asked != 1 {
		t.Fatalf("result = %+v, %v, asked %d times", result, err, *asked)
	}
	got := contents(t, dir)
	if len(got) != 4 || got["cat.png"] != "old" || got["cat (1).png"] != "new" || got["cat (2).png"] != "new" || got["cat (3).png"] != "new" {
		t.Fatalf("files = %v", got)
	}
	var last saveFolder
	if err := d.file.Load(&last); err != nil || last.Folder != dir {
		t.Fatalf("remembered %q, %v", last.Folder, err)
	}
}

func TestSaveFolderReportsFailures(t *testing.T) {
	dir := t.TempDir()
	d, asked := folderFixture(t, dir, "")
	result, err := d.save([]snowflake.ID{1, 2, 3}, saveNamed(t, "a.txt", 0))
	if err != nil || result.Saved != 2 || result.Failed != 1 || *asked != 0 {
		t.Fatalf("result = %+v, %v, asked %d times", result, err, *asked)
	}
	if got := contents(t, dir); len(got) != 2 {
		t.Fatalf("a failed download left a file: %v", got)
	}
}

func TestSaveFolderAsksAgainForMissingFolder(t *testing.T) {
	dir := t.TempDir()
	d, asked := folderFixture(t, filepath.Join(dir, "gone"), dir)
	result, err := d.save([]snowflake.ID{1}, saveNamed(t, "a.txt", 200))
	if err != nil || result.Saved != 1 || *asked != 1 {
		t.Fatalf("result = %+v, %v, asked %d times", result, err, *asked)
	}
	d, asked = folderFixture(t, "", "")
	if result, err := d.save([]snowflake.ID{1, 3}, saveNamed(t, "a.txt", 200)); result != nil || err != nil || *asked != 1 {
		t.Fatalf("canceled dialog: %+v, %v, asked %d times", result, err, *asked)
	}
}

func TestSaveFolderNeedsWritableFolder(t *testing.T) {
	if runtime.GOOS == "windows" || os.Geteuid() == 0 {
		t.Skip("needs file permissions")
	}
	dir := t.TempDir()
	if err := os.Chmod(dir, 0o500); err != nil {
		t.Fatal(err)
	}
	d, asked := folderFixture(t, "", dir)
	if result, err := d.save([]snowflake.ID{1, 3}, saveNamed(t, "a.txt", 200)); result != nil || err == nil || *asked != 1 {
		t.Fatalf("result = %+v, %v, asked %d times", result, err, *asked)
	}
}
