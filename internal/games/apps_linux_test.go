//go:build linux && !android

package games

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Wailscord/app/sdk/snowflake"
)

func addProcess(t *testing.T, proc, pid, program, command, maps string) {
	t.Helper()
	dir := filepath.Join(proc, pid)
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(program, filepath.Join(dir, "exe")); err != nil {
		t.Fatal(err)
	}
	for name, content := range map[string]string{
		"cmdline": command + "\x00--flag\x00", "maps": maps,
		"stat": pid + " (a) b (c) S 1 1 1 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 250 0 0",
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func TestProcessTableListsGames(t *testing.T) {
	const wine = "/home/a/.steam/steamapps/common/Proton 9.0/files/bin/wine64-preloader"
	const windowsGame = `Z:\home\a\.steam\steamapps\common\Hades\x64\Hades.exe`
	proc := t.TempDir()
	if err := os.WriteFile(filepath.Join(proc, "stat"), []byte("cpu 1\nbtime 1000\nprocesses 5\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	addProcess(t, proc, "100", wine, windowsGame, "")
	addProcess(t, proc, "101", wine, `C:\windows\system32\services.exe`, "")
	addProcess(t, proc, "102", "/home/a/.steam/steamapps/common/Factorio/bin/x64/factorio", "factorio", "")
	addProcess(t, proc, "103", "/usr/lib/firefox/firefox", "firefox", "")
	addProcess(t, proc, "104", "/usr/libexec/gvfsd", "gvfsd", "/usr/lib/libX11.so.6")
	addProcess(t, proc, "105", "/home/a/Games/celeste/Celeste", "Celeste", "7f00 /usr/lib/libX11.so.6")
	addProcess(t, proc, "106", "/home/a/go/bin/gopls", "gopls", "7f00 /usr/lib/libc.so.6")
	addProcess(t, proc, "107", "/home/a/.steam/steamapps/common/SteamLinuxRuntime_sniper/pv-bwrap", "pv-bwrap", "")
	addProcess(t, proc, "108", "/opt/wine/bin/wine64-preloader", `D:\Old Games\Tetris.EXE`, "")

	table := processTable(proc)
	got := table.apps(map[string]string{"firefox": "Firefox"})
	slices.SortFunc(got, func(a, b Candidate) int { return strings.Compare(a.Name, b.Name) })
	want := []Candidate{
		{ID: "/home/a/Games/celeste/Celeste", Name: "Celeste"},
		{ID: "/home/a/.steam/steamapps/common/Factorio/bin/x64/factorio", Name: "Factorio"},
		{ID: "/usr/lib/firefox/firefox", Name: "Firefox"},
		{ID: windowsGame, Name: "Hades"},
		{ID: `D:\Old Games\Tetris.EXE`, Name: "Tetris"},
	}
	if !slices.Equal(got, want) {
		t.Fatalf("apps() = %+v; want %+v", got, want)
	}
	if started := table.started(100); started != 1_002_500 {
		t.Fatalf("started() = %d; want 1002500", started)
	}
}

func TestLinuxCatalogRecognizesProtonGames(t *testing.T) {
	catalog, err := ReadCatalog(strings.NewReader(`[
		{"id":"1","executables":[{"os":"win32","name":"x64/hades.exe"},{"os":"darwin","name":"hades.app"}]},
		{"id":"2","executables":[{"os":"linux","name":"x64/factorio"}]}]`))
	if err != nil {
		t.Fatal(err)
	}
	for app, want := range map[string]snowflake.ID{
		`Z:\games\Hades\x64\Hades.exe`: 1, "/games/Factorio/bin/x64/factorio": 2, "/games/hades.app": 0,
	} {
		if got, _ := catalog.find(app); got != want {
			t.Errorf("find(%q) = %d; want %d", app, got, want)
		}
	}
}

func TestRunningAppFindsThisProcess(t *testing.T) {
	program, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	if started, _ := runningApp(program); started == 0 {
		t.Fatalf("runningApp(%q) did not find the test process", program)
	}
	if path, running := locateApp(program); path != program || !running {
		t.Fatalf("locateApp(%q) = %q, %t", program, path, running)
	}
}

func TestLaunchedProgram(t *testing.T) {
	for command, want := range map[string]string{
		"/usr/bin/gimp-3.0 %U":                   "gimp-3.0",
		"env GDK_BACKEND=x11 /opt/tool/tool --x": "tool",
		"/usr/bin/flatpak run --branch=stable --command=obs com.obsproject.Studio": "obs",
		"python3 /usr/share/app/main.py":                                           "",
		"":                                                                         "",
	} {
		if got := launchedProgram(command); got != want {
			t.Errorf("launchedProgram(%q) = %q; want %q", command, got, want)
		}
	}
}
