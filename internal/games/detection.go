package games

import (
	"slices"
	"strings"
	"time"
)

type Playing struct {
	Name    string
	Started int64
}

type detected struct {
	Playing
	id     string
	launch int64
}

func (l *Library) Changes() <-chan struct{} { return l.changed }

func (l *Library) wake() {
	select {
	case l.changed <- struct{}{}:
	default:
	}
}

func (l *Library) Poll() (Playing, bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.closed() {
		return Playing{}, false, nil
	}
	added := l.automatic && l.discover()
	current, enabled := l.detect(l.games)
	if l.closed() {
		return Playing{}, false, nil
	}
	if current == l.current && !added {
		return current.Playing, enabled || l.automatic, nil
	}
	l.current = current
	return current.Playing, enabled || l.automatic, l.file.Save(l.games)
}

func (l *Library) SetAutomatic(on bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.automatic == on {
		return
	}
	l.automatic = on
	clear(l.skipped)
	l.wake()
}

func (l *Library) discover() bool {
	if len(l.catalog) == 0 {
		return false
	}
	apps, err := l.list()
	if err != nil {
		return false
	}
	var added bool
	for _, app := range apps {
		if l.skipped[app.ID] || slices.ContainsFunc(l.games, func(g Game) bool { return g.ID == app.ID }) {
			continue
		}
		app.Name = strings.TrimSpace(app.Name)
		path, running := l.locate(app.ID)
		if id, _ := l.catalog.find(path); path == "" || !running || id == 0 || !validName(app.Name) {
			l.skipped[app.ID] = true
			continue
		}
		l.games = append([]Game{{Candidate: app, Enabled: true}}, l.games...)
		added = true
	}
	return added
}

func (l *Library) detect(games []Game) (detected, bool) {
	best := -1
	var launch int64
	var enabled bool
	for i, g := range games {
		if !g.Enabled {
			continue
		}
		enabled = true
		started, active := l.lookup(g.ID)
		if started == 0 {
			continue
		}
		if active || g.ID == l.current.id || best == -1 || games[best].ID != l.current.id && g.LastPlayed > games[best].LastPlayed {
			best, launch = i, started
		}
		if active {
			break
		}
	}
	return l.playing(games, best, launch), enabled
}

func (l *Library) playing(games []Game, index int, launch int64) detected {
	var next detected
	if index >= 0 {
		next.id, next.Name, next.launch = games[index].ID, games[index].Name, launch
	}
	if next.id == l.current.id && next.launch == l.current.launch {
		next.Started = l.current.Started
		return next
	}
	now := time.Now().UnixMilli()
	if l.current.id != "" {
		for i := range games {
			if games[i].ID == l.current.id {
				games[i].LastPlayed = now
				break
			}
		}
	}
	if index >= 0 {
		next.Started = now
		games[index].LastPlayed = now
	}
	return next
}
