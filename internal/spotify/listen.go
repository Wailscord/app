package spotify

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

var (
	ErrRevoked    = errors.New("spotify: the account is no longer linked")
	ErrNoDevice   = errors.New("spotify: no device")
	ErrNotPremium = errors.New("spotify: not premium")
	errSession    = errors.New("spotify: no listening session")
)

const (
	launchWait = 30 * time.Second
	hostWait   = 5 * time.Minute
)

type Session struct {
	TrackID, PartyID, Kind string
	Start                  int64
}

type syncing struct {
	user, party, track string
	start              int64
}

type State struct {
	Linked     bool   `json:"linked"`
	Available  bool   `json:"available"`
	TrackID    string `json:"trackId"`
	UserID     string `json:"userId"`
	PartyID    string `json:"partyId"`
	AutoPaused int64  `json:"autoPaused"`
}

func (p *Player) State() State {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := State{Linked: true, Available: p.activeLocked() != "", TrackID: p.last, AutoPaused: p.autoPaused}
	if p.now != nil {
		s.TrackID = p.now.track.id
	}
	if p.syncing != nil {
		s.UserID, s.PartyID = p.syncing.user, p.syncing.party
	}
	return s
}

func (p *Player) activeLocked() string {
	if p.connected {
		for i := range p.devices {
			if p.devices[i].Active {
				return p.devices[i].ID
			}
		}
	}
	return ""
}

func (p *Player) computerLocked() string {
	if p.connected {
		for i := range p.devices {
			if d := &p.devices[i]; !d.Restricted && d.Type == "Computer" {
				return d.ID
			}
		}
	}
	return ""
}

func (p *Player) activateLocked(id string) {
	for i := range p.devices {
		p.devices[i].Active = p.devices[i].ID == id
	}
}

type App struct {
	Installed, Running bool
	Open               func() error
}

func (p *Player) Ready(ctx context.Context, app App) error {
	p.mu.Lock()
	before := p.computerLocked()
	if p.activeLocked() != "" {
		p.mu.Unlock()
		return nil
	}
	if app.Installed && app.Running && before != "" {
		p.activateLocked(before)
		p.mu.Unlock()
		p.cfg.Changed()
		return nil
	}
	p.mu.Unlock()
	if !app.Installed {
		return ErrNoDevice
	}
	if err := app.Open(); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, launchWait)
	defer cancel()
	for {
		p.mu.Lock()
		arrival, id := p.arrival, p.computerLocked()
		if id != "" && id != before {
			p.activateLocked(id)
			p.mu.Unlock()
			p.cfg.Changed()
			return nil
		}
		p.mu.Unlock()
		select {
		case <-ctx.Done():
			return ErrNoDevice
		case <-arrival:
		}
	}
}

func (p *Player) Premium(ctx context.Context) error {
	for attempt := range 2 {
		p.mu.Lock()
		premium := p.premium != nil && *p.premium
		p.mu.Unlock()
		if premium {
			return nil
		}
		if attempt == 0 {
			if err := p.readProfile(ctx); err != nil {
				return err
			}
		}
	}
	return ErrNotPremium
}

func (p *Player) Listen(ctx context.Context, user string, s Session) error {
	if s.TrackID == "" || !strings.HasPrefix(s.PartyID, PartyPrefix) {
		return errSession
	}
	kind := playable(s.Kind)
	if kind == "" {
		return errSession
	}
	start := s.Start
	if start == 0 {
		start = time.Now().UnixMilli()
	}
	p.mu.Lock()
	id := p.activeLocked()
	if id == "" {
		p.mu.Unlock()
		return ErrNoDevice
	}
	keepRepeat := p.now != nil && !p.now.repeat
	p.syncing = &syncing{user: user, party: s.PartyID, track: s.TrackID, start: start}
	stopTimer(p.end)
	stopTimer(p.lost)
	p.mu.Unlock()
	p.cfg.Changed()
	if err := p.play(ctx, id, s.TrackID, kind, "", max(0, time.Now().UnixMilli()-start)); err != nil {
		return err
	}
	if keepRepeat {
		return nil
	}
	return p.do(ctx, call{method: http.MethodPut, path: "/me/player/repeat", query: url.Values{"device_id": {id}, "state": {"off"}}}, nil)
}

func playable(kind string) string {
	if kind == "" {
		return "track"
	}
	if slices.Contains([]string{"track", "episode"}, kind) {
		return kind
	}
	return ""
}

func (p *Player) play(ctx context.Context, device, id, kind, within string, position int64) error {
	uri := "spotify:" + kind + ":" + url.PathEscape(id)
	body := map[string]any{"position_ms": position}
	if within == "" {
		body["uris"] = []string{uri}
	} else {
		body["context_uri"], body["offset"] = within, map[string]string{"uri": uri}
	}
	if err := p.do(ctx, call{method: http.MethodPut, path: "/me/player/play", query: url.Values{"device_id": {device}}, body: body}, nil); err != nil {
		return err
	}
	p.mu.Lock()
	p.last = id
	p.mu.Unlock()
	p.cfg.Changed()
	return nil
}

func (p *Player) Play(ctx context.Context, id, kind, within string) error {
	if kind = playable(kind); kind == "" || id == "" {
		return errSession
	}
	p.Stop(ctx)
	p.mu.Lock()
	device := p.activeLocked()
	p.mu.Unlock()
	if device == "" {
		return ErrNoDevice
	}
	return p.play(ctx, device, id, kind, within, 0)
}

func (p *Player) Host() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.syncing == nil {
		return ""
	}
	return p.syncing.user
}

func (p *Player) Follow(ctx context.Context, user string, s *Session) error {
	p.mu.Lock()
	current := p.syncing
	if current == nil || current.user != user || p.activeLocked() == "" {
		p.mu.Unlock()
		return nil
	}
	stopTimer(p.lost)
	if s == nil {
		p.lost = time.AfterFunc(hostWait, func() {
			if p.Host() == user {
				p.Stop(p.ctx)
			}
		})
		p.mu.Unlock()
		return nil
	}
	if s.TrackID != "" && current.track != s.TrackID || s.Start != 0 && current.start != s.Start {
		p.mu.Unlock()
		return p.Listen(ctx, user, *s)
	}
	moved := current.party != s.PartyID
	current.party = s.PartyID
	p.mu.Unlock()
	if moved {
		p.cfg.Changed()
	}
	return nil
}

func (p *Player) Stop(ctx context.Context) {
	p.mu.Lock()
	was := p.syncing
	p.syncing = nil
	stopTimer(p.end)
	stopTimer(p.lost)
	pause := was != nil && p.now != nil && p.now.track.id == was.track && p.activeLocked() != ""
	p.mu.Unlock()
	if was == nil {
		return
	}
	p.cfg.Changed()
	if pause {
		p.pause(ctx)
	}
}

func (p *Player) pause(ctx context.Context) {
	if err := p.do(ctx, call{method: http.MethodPut, path: "/me/player/pause"}, nil); err != nil && ctx.Err() == nil {
		p.cfg.Log.Debug("pause spotify", "err", err)
	}
}

func (p *Player) AutoPause(ctx context.Context) {
	p.mu.Lock()
	active := p.now != nil && p.activeLocked() != ""
	if active {
		p.autoPaused = time.Now().UnixMilli()
	}
	p.mu.Unlock()
	if active {
		p.cfg.Changed()
		p.pause(ctx)
	}
}
