package spotify

import (
	"context"
	"net/http"
	"strings"
	"time"
)

func (p *Player) report(ctx context.Context, state *playerState) {
	within := p.publicContext(ctx, state.Context)
	p.mu.Lock()
	if state.Device != nil {
		p.mergeDeviceLocked(*state.Device)
	}
	current := readTrack(state.Item)
	if !state.Playing {
		current = nil
	}
	starting := state.Device != nil && p.syncing != nil && state.Progress == 0 && !state.Playing
	if !starting {
		p.now = p.nowLocked(current, state, within)
	}
	stopTimer(p.expire)
	if current != nil && !starting {
		p.expire = time.AfterFunc(time.Duration(current.duration-state.Progress)*time.Millisecond+grace, func() { p.clear() })
	}
	stopTimer(p.end)
	if p.syncing != nil && (!state.Playing && state.Progress > 0 || state.Device == nil || !starting && p.now != nil && p.now.track.id != p.syncing.track) {
		p.end = time.AfterFunc(grace, func() {
			p.Stop(p.ctx)
			p.clear()
		})
	}
	p.mu.Unlock()
	p.cfg.Changed()
}

func (p *Player) clear() {
	p.mu.Lock()
	changed := p.now != nil
	p.now = nil
	p.mu.Unlock()
	if changed {
		p.cfg.Changed()
	}
}

func (p *Player) mergeDeviceLocked(d device) {
	found := false
	for i := range p.devices {
		if p.devices[i].ID == d.ID {
			p.devices[i], found = d, true
		}
	}
	if !found {
		p.devices = append(p.devices, d)
		p.arrivedLocked()
	}
	p.activateLocked(d.ID)
}

func (p *Player) nowLocked(t *track, state *playerState, within string) *playing {
	if t == nil {
		return nil
	}
	start := time.Now().UnixMilli() - state.Progress
	if old := p.now; old != nil && start-old.start <= startDrift && old.start-start <= startDrift {
		start = old.start
	}
	return &playing{track: t, start: start, repeat: state.Repeat != "" && state.Repeat != "off", context: within}
}

func (p *Player) publicContext(ctx context.Context, c *playContext) string {
	if c == nil {
		return ""
	}
	if c.Type == "album" {
		return c.URI
	}
	path := p.playlistPath(c)
	if c.Type != "playlist" || path == "" {
		return ""
	}
	p.mu.Lock()
	known := p.now != nil && p.now.context == c.URI
	p.mu.Unlock()
	if known {
		return c.URI
	}
	var playlist playContext
	if p.do(ctx, call{method: http.MethodGet, path: path}, &playlist) != nil || !playlist.Public {
		return ""
	}
	return c.URI
}

func (p *Player) Activity() map[string]any {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.now == nil {
		return nil
	}
	t := p.now.track
	artists := t.artists[:min(5, len(t.artists))]
	names, ids := make([]string, len(artists)), make([]string, len(artists))
	for i, a := range artists {
		names[i], ids[i] = strings.ReplaceAll(a.Name, ";", ""), a.ID
	}
	assets := map[string]string{}
	if len(t.album.Images) > 0 {
		if hash, ok := strings.CutPrefix(t.album.Images[0].URL, "https://i.scdn.co/image/"); ok {
			assets["large_image"] = PartyPrefix + hash
		}
	}
	if t.album.Type != "single" {
		assets["large_text"] = t.album.Name
	}
	party := PartyPrefix + p.cfg.Account
	if p.syncing != nil && p.syncing.party != "" {
		party = p.syncing.party
	}
	activity := map[string]any{
		"name": "Spotify", "type": 2, "assets": assets, "details": shorten(t.name),
		"timestamps": map[string]int64{"start": p.now.start, "end": p.now.start + t.duration}, "party": map[string]string{"id": party},
	}
	if len(names) > 0 {
		activity["state"] = strings.Join(names, "; ")
	}
	if t.local {
		return activity
	}
	metadata := map[string]any{"album_id": t.album.ID, "artist_ids": ids, "type": t.kind, "button_urls": []string{}}
	if p.now.context != "" {
		metadata["context_uri"] = p.now.context
	}
	const syncFlag, playFlag = 16, 32
	activity["sync_id"], activity["flags"], activity["metadata"] = t.id, syncFlag|playFlag, metadata
	return activity
}

func shorten(name string) string {
	runes := []rune(name)
	if len(runes) <= 128 {
		return name
	}
	return string(runes[:125]) + "..."
}
