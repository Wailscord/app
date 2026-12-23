package spotify

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

const PartyPrefix = "spotify:"

const (
	connectionPrefix = "hm://pusher/v1/connections/"
	pingEvery        = 30 * time.Second
	maxBackoff       = time.Minute
	devicesEvery     = 3 * time.Second
	startDrift       = 1500
	grace            = 5 * time.Second
)

type Config struct {
	Account string
	Token   func(context.Context) (string, error)
	Changed func()
	Log     *slog.Logger
}

type playing struct {
	track   *track
	start   int64
	repeat  bool
	context string
}

type Player struct {
	cfg         Config
	http        *http.Client
	api, dealer string
	retry       time.Duration

	mu         sync.Mutex
	ctx        context.Context
	token      string
	connected  bool
	premium    *bool
	devices    []device
	now        *playing
	last       string
	syncing    *syncing
	autoPaused int64
	arrival    chan struct{}

	expire, end, lost *time.Timer
	devicesAt         time.Time
	devicesPending    bool
}

func New(cfg Config) *Player {
	return &Player{cfg: cfg, http: &http.Client{}, api: apiRoot, dealer: dealerRoot, retry: grace, ctx: context.Background(), arrival: make(chan struct{})}
}

func (p *Player) Run(ctx context.Context) {
	p.mu.Lock()
	p.ctx = ctx
	p.mu.Unlock()
	defer p.close()
	wait := time.Second
	for ctx.Err() == nil {
		opened, err := p.connect(ctx)
		if ctx.Err() != nil {
			return
		}
		if errors.Is(err, ErrRevoked) {
			return
		}
		if opened {
			wait = time.Second
		}
		p.cfg.Log.Debug("spotify disconnected", "err", err, "retry", wait)
		if !sleep(ctx, wait) {
			return
		}
		wait = min(2*wait, maxBackoff)
	}
}

func (p *Player) close() {
	p.mu.Lock()
	for _, timer := range []*time.Timer{p.expire, p.end, p.lost} {
		stopTimer(timer)
	}
	p.connected, p.now, p.syncing, p.devices, p.token = false, nil, nil, nil, ""
	p.mu.Unlock()
	p.cfg.Changed()
}

func stopTimer(timer *time.Timer) {
	if timer != nil {
		timer.Stop()
	}
}

func (p *Player) connect(ctx context.Context) (opened bool, err error) {
	if _, err := p.refresh(ctx); err != nil {
		return false, err
	}
	p.readPlayer(ctx)
	p.mu.Lock()
	address := p.dealer + "?" + url.Values{"access_token": {p.token}}.Encode()
	p.mu.Unlock()
	dial, cancel := context.WithTimeout(ctx, 20*time.Second)
	conn, _, err := websocket.Dial(dial, address, nil)
	cancel()
	if err != nil {
		return false, errors.New("spotify: could not connect")
	}
	defer conn.CloseNow()
	conn.SetReadLimit(maxBody)
	p.setConnected(true)
	defer p.setConnected(false)
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	go p.ping(ctx, conn)
	go func() {
		if err := p.readProfile(ctx); err != nil {
			p.cfg.Log.Debug("spotify profile", "err", err)
		}
		p.readDevices(ctx)
	}()
	for {
		_, raw, err := conn.Read(ctx)
		if err != nil {
			return true, errors.New("spotify: connection closed")
		}
		var message dealerMessage
		if json.Unmarshal(raw, &message) == nil && message.Type == "message" {
			p.handle(ctx, &message)
		}
	}
}

func (p *Player) setConnected(connected bool) {
	p.mu.Lock()
	p.connected = connected
	p.mu.Unlock()
	p.cfg.Changed()
}

func (p *Player) ping(ctx context.Context, conn *websocket.Conn) {
	for sleep(ctx, pingEvery) {
		if conn.Write(ctx, websocket.MessageText, []byte(`{"type":"ping"}`)) != nil {
			return
		}
	}
}

func (p *Player) handle(ctx context.Context, message *dealerMessage) {
	if escaped, ok := strings.CutPrefix(message.URI, connectionPrefix); ok {
		if id, err := url.PathUnescape(escaped); err == nil {
			go p.subscribe(ctx, id)
		}
		return
	}
	for _, payload := range message.Payloads {
		for _, event := range payload.Events {
			switch event.Type {
			case "PLAYER_STATE_CHANGED":
				if event.Event != nil && event.Event.State != nil {
					p.report(ctx, event.Event.State)
				}
			case "DEVICE_STATE_CHANGED":
				p.devicesChanged(ctx)
			}
		}
	}
}

func (p *Player) subscribe(ctx context.Context, id string) {
	for range 3 {
		if p.do(ctx, call{method: http.MethodPut, path: "/me/notifications/player", query: url.Values{"connection_id": {id}}}, nil) == nil || !sleep(ctx, p.retry) {
			return
		}
	}
}

func (p *Player) devicesChanged(ctx context.Context) {
	p.mu.Lock()
	if p.devicesPending {
		p.mu.Unlock()
		return
	}
	p.devicesPending = true
	wait := max(0, time.Until(p.devicesAt.Add(devicesEvery)))
	p.mu.Unlock()
	go func() {
		current := sleep(ctx, wait)
		p.mu.Lock()
		p.devicesPending, p.devicesAt = false, time.Now()
		p.mu.Unlock()
		if current {
			p.readDevices(ctx)
			p.readPlayer(ctx)
		}
	}()
}

func (p *Player) readProfile(ctx context.Context) error {
	var profile struct {
		Product string `json:"product"`
	}
	if err := p.do(ctx, call{method: http.MethodGet, path: "/me"}, &profile); err != nil {
		return err
	}
	premium := profile.Product == "premium"
	p.mu.Lock()
	p.premium = &premium
	p.mu.Unlock()
	return nil
}

func (p *Player) readDevices(ctx context.Context) {
	var answer struct {
		Devices []device `json:"devices"`
	}
	if err := p.do(ctx, call{method: http.MethodGet, path: "/me/player/devices"}, &answer); err != nil {
		return
	}
	p.mu.Lock()
	p.devices = answer.Devices
	p.arrivedLocked()
	p.mu.Unlock()
	p.cfg.Changed()
}

func (p *Player) arrivedLocked() {
	close(p.arrival)
	p.arrival = make(chan struct{})
}

func (p *Player) readPlayer(ctx context.Context) {
	var state playerState
	err := p.do(ctx, call{method: http.MethodGet, path: "/me/player", query: url.Values{"additional_types": {"track,episode"}}, authOnly: true}, &state)
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		state = playerState{}
	}
	p.report(ctx, &state)
}
