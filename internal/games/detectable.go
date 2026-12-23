package games

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"path"
	"strings"

	"github.com/Wailscord/app/sdk/snowflake"
)

type Catalog map[string]snowflake.ID

func ReadCatalog(r io.Reader) (Catalog, error) { return readCatalog(r, catalogOS) }

func readCatalog(r io.Reader, system string) (Catalog, error) {
	dec := json.NewDecoder(r)
	if start, err := dec.Token(); err != nil {
		return nil, err
	} else if start != json.Delim('[') {
		return nil, errors.New("games: Discord's game list is not an array")
	}
	catalog := make(Catalog)
	for dec.More() {
		var game struct {
			ID          snowflake.ID `json:"id"`
			Executables []struct {
				OS         string `json:"os"`
				Name       string `json:"name"`
				IsLauncher bool   `json:"is_launcher"`
			} `json:"executables"`
		}
		if err := dec.Decode(&game); err != nil {
			return nil, err
		}
		for _, app := range game.Executables {
			if (app.OS == system || system == "linux" && app.OS == "win32") && !app.IsLauncher && app.Name != "" && app.Name[0] != '>' {
				catalog[strings.ToLower(app.Name)] = game.ID
			}
		}
	}
	_, err := dec.Token()
	return catalog, err
}

func (c Catalog) find(app string) (snowflake.ID, string) {
	app = strings.ToLower(path.Clean(strings.ReplaceAll(app, `\`, "/")))
	short := path.Join(path.Base(path.Dir(app)), path.Base(app))
	for start := strings.LastIndexByte(app, '/'); ; start = strings.LastIndexByte(app[:start], '/') {
		if id := c[app[start+1:]]; id != 0 || start < 0 {
			return id, short
		}
	}
}

type Recognized struct {
	ID     string       `json:"id"`
	GameID snowflake.ID `json:"gameId"`
	Path   string       `json:"path,omitempty"`
}

func (l *Library) SetCatalog(c Catalog) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.catalog = c
	if l.automatic {
		l.wake()
	}
}

func (l *Library) Recognized() ([]Recognized, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.closed() {
		return nil, context.Canceled
	}
	out := []Recognized{}
	for _, g := range l.games {
		if !g.Enabled {
			continue
		}
		app, running := l.locate(g.ID)
		if app == "" {
			continue
		}
		id, short := l.catalog.find(app)
		if id == 0 {
			continue
		}
		if !running {
			short = ""
		}
		out = append(out, Recognized{ID: g.ID, GameID: id, Path: short})
	}
	return out, nil
}
