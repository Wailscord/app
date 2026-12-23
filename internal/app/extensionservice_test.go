package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/extension"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/internal/storage"
)

func TestInstallRefusesAnotherSource(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "extensions", "clock"), 0o700); err != nil {
		t.Fatal(err)
	}
	for name, content := range map[string]string{
		"extensions/clock/manifest.json": `{"api":1,"id":"clock","name":"Clock","version":"1.0.0"}`,
		"extensions.json":                `{"repos":{"clock":"a/several"}}`,
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	reg, err := extension.NewRegistry(extension.Options{Dir: filepath.Join(dir, "extensions"), Config: storage.NewFile(filepath.Join(dir, "extensions.json"))})
	if err != nil {
		t.Fatal(err)
	}
	if errs := reg.Load(); len(errs) != 0 {
		t.Fatal(errs)
	}
	sess, err := session.New(session.Options{DataDir: dir})
	if err != nil {
		t.Fatal(err)
	}
	service := ExtensionService{c: NewCore(Options{Bus: &bus.Bus{}, Session: sess, Extensions: reg})}
	if err := service.Install(t.Context(), "b/other", "clock", nil); err == nil || !strings.Contains(err.Error(), "another source") {
		t.Fatalf("installed over another source: %v", err)
	}
}
