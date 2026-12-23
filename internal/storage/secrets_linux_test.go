//go:build linux && !android

package storage

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestSecretFileFallback(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("WAILSCORD_DATA_DIR", dir)
	t.Setenv("DBUS_SESSION_BUS_ADDRESS", "unix:path="+filepath.Join(dir, "missing"))
	secrets := Secrets{Service: "test"}
	if _, err := secrets.Get("token"); !errors.Is(err, ErrNoSecret) {
		t.Fatalf("Get before Set = %v; want ErrNoSecret", err)
	}
	if err := secrets.Set("token", "first-value"); err != nil {
		t.Fatal(err)
	}
	if err := secrets.Set("token", "second-value"); err != nil {
		t.Fatal(err)
	}
	if got, err := secrets.Get("token"); err != nil || got != "second-value" {
		t.Fatalf("Get = %q, %v; want second-value", got, err)
	}
	for _, name := range []string{"secrets.json", "secrets.key"} {
		info, err := os.Stat(filepath.Join(dir, name))
		if err != nil || info.Mode().Perm() != 0o600 {
			t.Fatalf("%s: mode %v, error %v; want 0600", name, info, err)
		}
	}
	raw, err := os.ReadFile(filepath.Join(dir, "secrets.json"))
	if err != nil || bytes.Contains(raw, []byte("second-value")) {
		t.Fatalf("the file holds the plain secret (error %v)", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "secrets.key"), make([]byte, 32), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := secrets.Get("token"); !errors.Is(err, ErrNoSecret) {
		t.Fatalf("Get with another key = %v; want ErrNoSecret", err)
	}
	if err := secrets.Delete("token"); err != nil {
		t.Fatal(err)
	}
}
