//go:build linux && !android

package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/xdg"
)

const fakeMime = `#!/bin/sh
printf '[Default Applications]\n%s=%s\n' "$3" "$2" >"$XDG_CONFIG_HOME/mimeapps.list"
`

func TestDiscordLinksReturnToThePreviousApp(t *testing.T) {
	root := t.TempDir()
	data := filepath.Join(root, "data")
	applications := filepath.Join(data, "applications")
	config, bin := filepath.Join(root, "config"), filepath.Join(root, "bin")
	for _, dir := range []string{applications, config, bin} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for path, content := range map[string]string{
		filepath.Join(bin, "xdg-mime"):                 fakeMime,
		filepath.Join(applications, "discord.desktop"): "[Desktop Entry]\n",
		filepath.Join(config, "mimeapps.list"):         "[Default Applications]\nx-scheme-handler/discord=discord.desktop\n",
	} {
		if err := os.WriteFile(path, []byte(content), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", bin+":"+os.Getenv("PATH"))
	t.Setenv("XDG_DATA_HOME", data)
	t.Setenv("XDG_DATA_DIRS", filepath.Join(root, "system"))
	t.Setenv("XDG_CONFIG_HOME", config)
	t.Setenv("XDG_CONFIG_DIRS", filepath.Join(root, "none"))
	t.Setenv("XDG_CURRENT_DESKTOP", "")

	entry := filepath.Join(applications, linkEntry)
	step := func(name string, claim bool, handler string, exists bool) {
		t.Helper()
		if err := updateLinkEntry("/opt/a b/wailscord", false, claim); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if got := xdg.SchemeHandler("discord"); got != handler {
			t.Fatalf("%s: handler = %q; want %q", name, got, handler)
		}
		if _, err := os.Stat(entry); (err == nil) != exists {
			t.Fatalf("%s: entry exists = %t; want %t", name, err == nil, exists)
		}
	}
	step("never claimed", false, "discord.desktop", false)
	step("claim", true, linkEntry, true)
	step("claim again", true, linkEntry, true)
	raw, err := os.ReadFile(entry)
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range []string{`Exec="/opt/a b/wailscord" %u`, "MimeType=x-scheme-handler/discord;", "X-Wailscord-Previous=discord.desktop"} {
		if !strings.Contains(string(raw), line+"\n") {
			t.Errorf("the entry misses %q:\n%s", line, raw)
		}
	}
	step("release", false, "discord.desktop", false)
}
