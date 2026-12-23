package xdg

import (
	"os"
	"path/filepath"
	"testing"
)

func write(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestSchemeHandlerPrefersTheUsersInstalledChoice(t *testing.T) {
	root := t.TempDir()
	config, data, system := filepath.Join(root, "config"), filepath.Join(root, "data"), filepath.Join(root, "system")
	t.Setenv("XDG_CONFIG_HOME", config)
	t.Setenv("XDG_CONFIG_DIRS", filepath.Join(root, "none"))
	t.Setenv("XDG_DATA_HOME", data)
	t.Setenv("XDG_DATA_DIRS", system)
	t.Setenv("XDG_CURRENT_DESKTOP", "")
	const scheme = "x-scheme-handler/discord"
	if got := SchemeHandler("discord"); got != "" {
		t.Fatalf("SchemeHandler without files = %q; want none", got)
	}
	write(t, filepath.Join(system, "applications/discord.desktop"), "[Desktop Entry]\n")
	write(t, filepath.Join(system, "applications/mimeinfo.cache"), "[MIME Cache]\n"+scheme+"=gone.desktop;discord.desktop;\n")
	if got := SchemeHandler("discord"); got != "discord.desktop" {
		t.Fatalf("SchemeHandler from the cache = %q; want discord.desktop", got)
	}
	write(t, filepath.Join(data, "applications/mine.desktop"), "[Desktop Entry]\n")
	write(t, filepath.Join(config, "mimeapps.list"), "[Added Associations]\n"+scheme+"=discord.desktop;\n[Default Applications]\n"+scheme+"=mine.desktop\n")
	if got := SchemeHandler("discord"); got != "mine.desktop" {
		t.Fatalf("SchemeHandler from the user's list = %q; want mine.desktop", got)
	}
}
