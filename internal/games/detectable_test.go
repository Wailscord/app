package games

import (
	"slices"
	"strings"
	"testing"
)

const gameList = `[
	{"id":"501","name":"Puzzle","executables":[{"os":"win32","name":"puzzle.exe"},{"os":"darwin","name":"Puzzle.app"}]},
	{"id":"502","name":"Race","executables":[{"os":"darwin","name":"race/game.app"},{"os":"darwin","name":"Race Launcher.app","is_launcher":true}]},
	{"id":"503","name":"Other","executables":null}
]`

func TestCatalogKeepsMacGames(t *testing.T) {
	catalog, err := readCatalog(strings.NewReader(gameList), "darwin")
	if err != nil || len(catalog) != 2 {
		t.Fatalf("catalog = %v, %v", catalog, err)
	}
	for app, want := range map[string]struct {
		id   uint64
		path string
	}{
		"/Applications/Puzzle.app":             {501, "applications/puzzle.app"},
		"/Users/kim/Games/Race/Game.app/":      {502, "race/game.app"},
		"/Users/kim/Games/Chess/Game.app":      {0, "chess/game.app"},
		"/Applications/Race Launcher.app":      {0, "applications/race launcher.app"},
		"/Applications/My Puzzle.app":          {0, "applications/my puzzle.app"},
		"/Applications/Puzzle.app/Helper.appx": {0, "puzzle.app/helper.appx"},
	} {
		if id, short := catalog.find(app); uint64(id) != want.id || short != want.path {
			t.Errorf("find(%q) = %d, %q; want %d, %q", app, id, short, want.id, want.path)
		}
	}
	for _, broken := range []string{`{}`, `[{"id":"1"}`, ``} {
		if catalog, err := ReadCatalog(strings.NewReader(broken)); err == nil {
			t.Errorf("ReadCatalog(%q) = %v; want an error", broken, catalog)
		}
	}
}

func TestCatalogFindsWindowsPrograms(t *testing.T) {
	catalog, err := readCatalog(strings.NewReader(`[
		{"id":"1","executables":[{"os":"win32","name":"game.exe"},{"os":"win32","name":">hl2.exe","arguments":"-game tf"}]},
		{"id":"2","executables":[{"os":"win32","name":"Deep/Binaries/Win64/Run.exe"}]}]`), "win32")
	if err != nil {
		t.Fatal(err)
	}
	for app, want := range map[string]struct {
		id   uint64
		path string
	}{
		`C:\Games\Puzzle\Game.exe`:              {1, "puzzle/game.exe"},
		`D:\Steam\Deep\Binaries\Win64\run.EXE`:  {2, "win64/run.exe"},
		`D:\Steam\Other\Binaries\Win64\Run.exe`: {0, "win64/run.exe"},
		`C:\Source\hl2.exe`:                     {0, "source/hl2.exe"},
	} {
		if id, short := catalog.find(app); uint64(id) != want.id || short != want.path {
			t.Errorf("find(%q) = %d, %q; want %d, %q", app, id, short, want.id, want.path)
		}
	}
}

func TestAutomaticDetection(t *testing.T) {
	d := desktop{open: map[string]int64{puzzle.ID: 12, race.ID: 18}}
	l := d.library(t, t.TempDir(), 42, t.Context())
	paths := map[string]string{puzzle.ID: "/Applications/Puzzle.app", race.ID: "/Applications/Editor.app"}
	l.locate = func(id string) (string, bool) { return paths[id], d.open[id] != 0 }
	poll := func(name string, want ...string) {
		t.Helper()
		playing, _, err := l.Poll()
		if err != nil || playing.Name != name {
			t.Fatalf("playing %+v, %v; want %q", playing, err, name)
		}
		snapshot, err := l.Registered(nil)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, g := range snapshot.Games {
			got = append(got, g.ID)
		}
		if !slices.Equal(got, want) {
			t.Fatalf("registered %v; want %v", got, want)
		}
	}
	catalog, err := readCatalog(strings.NewReader(gameList), "darwin")
	if err != nil {
		t.Fatal(err)
	}
	l.SetCatalog(catalog)
	poll("")
	if d.listed != 0 {
		t.Fatal("listed every app while detection was off")
	}
	l.SetAutomatic(true)
	poll("Puzzle", puzzle.ID)
	if _, err := l.Registered(&Edit{Kind: "detect", ID: puzzle.ID}); err != nil {
		t.Fatal(err)
	}
	poll("", puzzle.ID)
	if _, err := l.Registered(&Edit{Kind: "remove", ID: puzzle.ID}); err != nil {
		t.Fatal(err)
	}
	poll("")
	l.SetAutomatic(false)
	listed := d.listed
	poll("")
	if d.listed != listed {
		t.Fatal("kept listing apps after detection was turned off")
	}
}

func TestRecognizedAsksOnlyAboutEnabledGames(t *testing.T) {
	d := desktop{open: map[string]int64{puzzle.ID: 12, race.ID: 18}}
	l := d.library(t, t.TempDir(), 42, t.Context())
	paths := map[string]string{puzzle.ID: "/Applications/Puzzle.app", race.ID: "/Users/kim/Race/Game.app"}
	var asked []string
	l.locate = func(id string) (string, bool) {
		asked = append(asked, id)
		return paths[id], d.open[id] != 0
	}
	register(t, l, puzzle)
	catalog, err := readCatalog(strings.NewReader(gameList), "darwin")
	if err != nil {
		t.Fatal(err)
	}
	l.SetCatalog(catalog)
	check := func(want ...Recognized) {
		t.Helper()
		asked = nil
		if got, err := l.Recognized(); err != nil || !slices.Equal(got, want) {
			t.Fatalf("recognized = %v, %v; want %v", got, err, want)
		}
	}
	check(Recognized{ID: puzzle.ID, GameID: 501, Path: "applications/puzzle.app"})
	if !slices.Equal(asked, []string{puzzle.ID}) {
		t.Fatalf("asked macOS about %v", asked)
	}
	delete(d.open, puzzle.ID)
	check(Recognized{ID: puzzle.ID, GameID: 501})
	d.open[puzzle.ID] = 20
	if _, err := l.Registered(&Edit{Kind: "detect", ID: puzzle.ID}); err != nil {
		t.Fatal(err)
	}
	check()
	if len(asked) != 0 {
		t.Fatalf("asked macOS about a disabled game: %v", asked)
	}
}
