package games

import (
	"context"
	"errors"
	"os"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

var (
	puzzle = Candidate{ID: "test.puzzle", Name: "Puzzle"}
	race   = Candidate{ID: "test.race", Name: "Race"}
)

type desktop struct {
	front  string
	open   map[string]int64
	listed int
	probes []string
}

func (d *desktop) library(t *testing.T, dir string, id snowflake.ID, ctx context.Context) *Library {
	t.Helper()
	l, err := Open(dir, id, ctx.Done())
	if err != nil {
		t.Fatal(err)
	}
	l.list = func() ([]Candidate, error) {
		d.listed++
		return []Candidate{race, puzzle, race}, nil
	}
	l.lookup = func(id string) (int64, bool) {
		d.probes = append(d.probes, id)
		return d.open[id], id == d.front
	}
	return l
}

func register(t *testing.T, l *Library, app Candidate) {
	t.Helper()
	candidates, err := l.Candidates()
	if err != nil || !slices.Contains(candidates, app) {
		t.Fatalf("candidates = %v, %v, want %v", candidates, err, app)
	}
	if _, err := l.Registered(&Edit{Kind: "add", ID: app.ID, Name: app.Name}); err != nil {
		t.Fatal(err)
	}
}

func TestOnlySelectedApps(t *testing.T) {
	d := desktop{open: map[string]int64{puzzle.ID: 12, race.ID: 18}}
	l := d.library(t, t.TempDir(), 42, t.Context())
	if got, enabled, err := l.Poll(); err != nil || enabled || got.Name != "" || d.listed != 0 || len(d.probes) != 0 {
		t.Fatalf("empty account polled desktop: %+v, %v, %v", d, got, err)
	}
	add := Edit{Kind: "add", ID: puzzle.ID, Name: puzzle.Name}
	if _, err := l.Registered(&add); err == nil {
		t.Fatal("added a running app without a picker selection")
	}
	apps, err := l.Candidates()
	if err != nil || !slices.Equal(apps, []Candidate{puzzle, race}) {
		t.Fatalf("candidates = %v, %v", apps, err)
	}
	if _, err := l.Registered(&Edit{Kind: "add", ID: puzzle.ID, Name: race.Name}); err == nil {
		t.Fatal("allowed a different app under the selected name")
	}
	delete(d.open, puzzle.ID)
	if _, err := l.Registered(&add); err == nil {
		t.Fatal("registered an app that quit while the picker was open")
	}
	d.open[puzzle.ID] = 20
	snapshot, err := l.Registered(&add)
	if err != nil || snapshot.Current != puzzle.ID || len(snapshot.Games) != 1 || !snapshot.Games[0].Enabled {
		t.Fatalf("add = %+v, %v", snapshot, err)
	}
	snapshot.Games[0].Name = "altered"
	d.probes = nil
	playing, enabled, err := l.Poll()
	if err != nil || !enabled || playing.Name != puzzle.Name || d.listed != 1 || !slices.Equal(d.probes, []string{puzzle.ID}) {
		t.Fatalf("background detection = %+v, %v, desktop = %+v", playing, err, d)
	}
	apps, err = l.Candidates()
	if err != nil || !slices.Equal(apps, []Candidate{race}) {
		t.Fatalf("already registered app offered again: %v, %v", apps, err)
	}
	b, err := os.ReadFile(l.file.Path())
	if err != nil || strings.Contains(string(b), race.ID) {
		t.Fatalf("registration file = %s, %v", b, err)
	}
}

func TestRunningGameTransitions(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d := desktop{open: map[string]int64{puzzle.ID: 1, race.ID: 2}}
		l := d.library(t, t.TempDir(), 42, t.Context())
		start := time.Now().UnixMilli()
		register(t, l, puzzle)
		check := func(name string, started int64) {
			t.Helper()
			got, enabled, err := l.Poll()
			if err != nil || !enabled || got.Name != name || got.Started != started {
				t.Fatalf("poll = %+v, %v, %v, want %q at %d", got, enabled, err, name, started)
			}
		}
		check(puzzle.Name, start)
		time.Sleep(time.Minute)
		if _, err := l.Registered(&Edit{Kind: "rename", ID: puzzle.ID, Name: " Tiles "}); err != nil {
			t.Fatal(err)
		}
		check("Tiles", start)
		register(t, l, race)
		check(race.Name, start+60000)
		d.front = puzzle.ID
		time.Sleep(time.Minute)
		check("Tiles", start+120000)
		d.front = ""
		time.Sleep(time.Minute)
		check("Tiles", start+120000)
		d.open[puzzle.ID] = 4
		check("Tiles", start+180000)
		delete(d.open, puzzle.ID)
		check(race.Name, start+180000)
		time.Sleep(time.Minute)
		delete(d.open, race.ID)
		check("", 0)
		snap, err := l.Registered(nil)
		if err != nil || snap.Current != "" || snap.Games[0].LastPlayed != start+240000 {
			t.Fatalf("history after exit = %+v, %v", snap, err)
		}
	})
}

func TestRegistrationLifetime(t *testing.T) {
	dir := t.TempDir()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	d := desktop{open: map[string]int64{puzzle.ID: 10}}
	l := d.library(t, dir, 42, ctx)
	register(t, l, puzzle)
	for _, name := range []string{" ", "Line\nbreak", strings.Repeat("a", 129), strings.Repeat("\U00010400", 65)} {
		if _, err := l.Registered(&Edit{Kind: "rename", ID: puzzle.ID, Name: name}); err == nil {
			t.Errorf("invalid name %q accepted", name)
		}
	}
	name := strings.Repeat("\U00010400", 64)
	if _, err := l.Registered(&Edit{Kind: "rename", ID: puzzle.ID, Name: name}); err != nil {
		t.Fatal(err)
	}
	d.probes = nil
	if got, err := l.Registered(&Edit{Kind: "detect", ID: puzzle.ID, Enabled: false}); err != nil || got.Current != "" {
		t.Fatalf("disable = %+v, %v", got, err)
	}
	cancel()
	if _, err := l.Registered(&Edit{Kind: "remove", ID: puzzle.ID}); !errors.Is(err, context.Canceled) {
		t.Fatalf("stale remove = %v", err)
	}
	if _, err := l.Candidates(); !errors.Is(err, context.Canceled) || d.listed != 1 {
		t.Fatalf("stale picker = %v, workspace reads = %d", err, d.listed)
	}
	other := d.library(t, dir, 24, t.Context())
	if got, err := other.Registered(nil); err != nil || len(got.Games) != 0 {
		t.Fatalf("other account saw %+v, %v", got, err)
	}
	l = d.library(t, dir, 42, t.Context())
	if got, enabled, err := l.Poll(); err != nil || got.Name != "" || enabled || len(d.probes) != 0 {
		t.Fatalf("disabled game polled: %v, %+v, %v", d.probes, got, err)
	}
	got, err := l.Registered(&Edit{Kind: "detect", ID: puzzle.ID, Enabled: true})
	if err != nil || got.Current != puzzle.ID || len(got.Games) != 1 || got.Games[0].Name != name {
		t.Fatalf("re-enable = %+v, %v", got, err)
	}
	if _, err := l.Registered(&Edit{Kind: "remove", ID: puzzle.ID}); err != nil {
		t.Fatal(err)
	}
	l = d.library(t, dir, 42, t.Context())
	if got, err := l.Registered(nil); err != nil || got.Games == nil || len(got.Games) != 0 {
		t.Fatalf("history after removal = %+v, %v", got, err)
	}
}
