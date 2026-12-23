package spotify

import (
	"net/url"
	"strings"
)

type device struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Type       string `json:"type"`
	Active     bool   `json:"is_active"`
	Restricted bool   `json:"is_restricted"`
}

type image struct {
	URL string `json:"url"`
}

type collection struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Type   string  `json:"type"`
	Images []image `json:"images"`
}

type artist struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type item struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Type     string `json:"type"`
	Duration int64  `json:"duration_ms"`
	Local    bool   `json:"is_local"`
	Linked   *struct {
		ID string `json:"id"`
	} `json:"linked_from"`
	Album   *collection `json:"album"`
	Show    *collection `json:"show"`
	Artists []artist    `json:"artists"`
}

type playContext struct {
	Type   string `json:"type"`
	URI    string `json:"uri"`
	Href   string `json:"href"`
	Public bool   `json:"public"`
}

type playerState struct {
	Device   *device      `json:"device"`
	Progress int64        `json:"progress_ms"`
	Playing  bool         `json:"is_playing"`
	Repeat   string       `json:"repeat_state"`
	Item     *item        `json:"item"`
	Context  *playContext `json:"context"`
}

type dealerMessage struct {
	Type     string `json:"type"`
	URI      string `json:"uri"`
	Payloads []struct {
		Events []struct {
			Type  string `json:"type"`
			Event *struct {
				State *playerState `json:"state"`
			} `json:"event"`
		} `json:"events"`
	} `json:"payloads"`
}

type track struct {
	id, name, kind string
	duration       int64
	local          bool
	album          collection
	artists        []artist
}

func readTrack(i *item) *track {
	if i == nil {
		return nil
	}
	t := &track{id: i.ID, name: i.Name, kind: i.Type, duration: i.Duration}
	switch i.Type {
	case "track":
		if i.Linked != nil && i.Linked.ID != "" {
			t.id = i.Linked.ID
		}
		t.local = i.Local
		t.album.Type = "album"
		if i.Album != nil {
			t.album = *i.Album
		}
		for _, a := range i.Artists {
			if a.ID != "" && a.Name != "" {
				t.artists = append(t.artists, a)
			}
		}
	case "episode":
		if i.Show != nil {
			t.album = *i.Show
		}
		t.album.Type = "show"
	default:
		return nil
	}
	return t
}

func (p *Player) playlistPath(c *playContext) string {
	path, ok := strings.CutPrefix(c.Href, apiRoot)
	if u, err := url.Parse(path); !ok || err != nil || u.RawQuery != "" || !strings.HasPrefix(path, "/playlists/") {
		return ""
	}
	return path
}
