package games

import (
	"cmp"
	"context"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"unicode"
	"unicode/utf16"

	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk/snowflake"
)

type Candidate struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Game struct {
	Candidate
	Enabled    bool  `json:"enabled"`
	LastPlayed int64 `json:"lastPlayed"`
}

type Snapshot struct {
	Games   []Game `json:"games"`
	Current string `json:"current"`
}

type Edit struct {
	Kind    string `json:"kind"`
	ID      string `json:"id"`
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
}

type Library struct {
	mu        sync.Mutex
	file      *storage.File
	locations *storage.File
	done      <-chan struct{}
	changed   chan struct{}
	games     []Game
	current   detected
	offered   map[Candidate]bool
	list      func() ([]Candidate, error)
	lookup    func(string) (int64, bool)
	locate    func(string) (path string, running bool)
	catalog   Catalog
	automatic bool
	skipped   map[string]bool
}

func Open(dir string, account snowflake.ID, done <-chan struct{}) (*Library, error) {
	l := &Library{
		file:      storage.NewFile(filepath.Join(dir, "games", account.String()+".json")),
		locations: storage.NewFile(filepath.Join(dir, "games", account.String()+".locations.json")),
		done:      done, changed: make(chan struct{}, 1), games: []Game{},
		list: runningApps, lookup: runningApp, locate: locateApp, skipped: map[string]bool{},
	}
	if err := l.file.Load(&l.games); err != nil {
		return nil, err
	}
	return l, nil
}

func (l *Library) closed() bool {
	select {
	case <-l.done:
		return true
	default:
		return false
	}
}

func validName(s string) bool {
	units := 0
	for _, r := range s {
		units += utf16.RuneLen(r)
		if unicode.IsControl(r) || units > 128 {
			return false
		}
	}
	return units > 0
}

func (l *Library) Candidates() ([]Candidate, error) {
	if l.closed() {
		return nil, context.Canceled
	}
	apps, err := l.list()
	if err != nil {
		return nil, err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.closed() {
		return nil, context.Canceled
	}
	seen := make(map[string]bool, len(l.games)+len(apps))
	for _, g := range l.games {
		seen[g.ID] = true
	}
	l.offered = make(map[Candidate]bool, len(apps))
	out := apps[:0]
	for _, app := range apps {
		app.Name = strings.TrimSpace(app.Name)
		if seen[app.ID] || !validName(app.Name) {
			continue
		}
		seen[app.ID] = true
		l.offered[app] = true
		out = append(out, app)
	}
	slices.SortFunc(out, func(a, b Candidate) int {
		return cmp.Or(strings.Compare(a.Name, b.Name), strings.Compare(a.ID, b.ID))
	})
	return out, nil
}

func (l *Library) Registered(edit *Edit) (Snapshot, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.closed() {
		return Snapshot{}, context.Canceled
	}
	if edit != nil {
		if err := l.apply(*edit); err != nil {
			return Snapshot{}, err
		}
		l.wake()
	}
	return Snapshot{Games: slices.Clone(l.games), Current: l.current.id}, nil
}

func (l *Library) apply(e Edit) error {
	i := slices.IndexFunc(l.games, func(g Game) bool { return g.ID == e.ID })
	if i < 0 && e.Kind != "add" {
		return errors.New("game is no longer registered")
	}
	var updated []Game
	var current detected
	if e.Kind != "add" {
		updated = slices.Clone(l.games)
	}
	switch e.Kind {
	case "add":
		app := Candidate{ID: e.ID, Name: e.Name}
		if i >= 0 || !l.offered[app] {
			return errors.New("select a running app from the list")
		}
		launch, _ := l.lookup(app.ID)
		if launch == 0 {
			return errors.New("that app is no longer running")
		}
		updated = make([]Game, 1, len(l.games)+1)
		updated[0] = Game{Candidate: app, Enabled: true}
		updated = append(updated, l.games...)
		current = l.playing(updated, 0, launch)
	case "rename":
		name := strings.TrimSpace(e.Name)
		if !validName(name) {
			return errors.New("enter a game name of 1 to 128 characters")
		}
		updated[i].Name = name
	case "detect":
		updated[i].Enabled = e.Enabled
	case "remove":
		updated = slices.Delete(updated, i, i+1)
	default:
		return errors.New("unknown game edit")
	}
	if e.Kind != "add" {
		current, _ = l.detect(updated)
	}
	if l.closed() {
		return context.Canceled
	}
	if err := l.file.Save(updated); err != nil {
		return err
	}
	if e.Kind == "remove" {
		l.skipped[e.ID] = true
	}
	l.games, l.current = updated, current
	if e.Kind == "add" {
		l.offered = nil
	}
	return nil
}
