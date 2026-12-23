package voice

import (
	"context"
	"encoding/json"
	"math/rand/v2"
	"net/netip"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/discord/voice/drawing"
	"github.com/Wailscord/app/sdk/snowflake"
)

const AllowStreamDrawing = 1 << 4

type DrawingInput struct {
	Epoch  uint32          `json:"epoch,omitempty"`
	Points []drawing.Point `json:"points,omitempty"`
	Retry  bool            `json:"retry,omitempty"`
}

type DrawingBatch struct {
	Status string          `json:"status"`
	Epoch  uint32          `json:"epoch,omitempty"`
	Events []drawing.Event `json:"events,omitempty"`
}

type DrawingRelay struct {
	mu                   sync.Mutex
	ctx                  context.Context
	guild, channel, self snowflake.ID
	wake                 chan struct{}
	allowed              map[snowflake.ID]bool
	streams              map[snowflake.ID]*DrawingStream
	current              *drawingAttempt
	sequence             uint32
	failures             int
	failedAt, retryAt    time.Time
}

type drawingAttempt struct {
	ctx         context.Context
	cancel      context.CancelFunc
	timeout     *time.Timer
	send        chan drawing.Outgoing
	requested   bool
	connectedAt time.Time
}

type DrawingStream struct {
	relay  *DrawingRelay
	key    drawing.Key
	valid  func() bool
	epoch  uint32
	events []drawing.Event
	last   time.Time
	credit float64
}

func (l *Link) Drawings() *DrawingRelay { return &l.drawings }

func (r *DrawingRelay) init(ctx context.Context, auth Credentials) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.ctx, r.guild, r.channel, r.self = ctx, auth.ServerID, auth.ChannelID, auth.UserID
	r.wake = make(chan struct{}, 1)
}

func (r *DrawingRelay) shutdown() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.stop()
	r.ctx, r.allowed, r.streams = nil, nil, nil
}

func (r *DrawingRelay) permission(user string, allowed bool) {
	id, err := snowflake.Parse(user)
	if err != nil || id == 0 {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.ctx == nil || id == r.self {
		return
	}
	if !allowed {
		delete(r.allowed, id)
		r.remove(id)
		return
	}
	if r.allowed == nil {
		r.allowed = make(map[snowflake.ID]bool)
	}
	r.allowed[id] = true
}

func (r *DrawingRelay) stop() {
	if a := r.current; a != nil {
		a.timeout.Stop()
		a.cancel()
		r.current = nil
	}
}

func (r *DrawingRelay) remove(id snowflake.ID) {
	delete(r.streams, id)
	if len(r.streams) == 0 {
		r.stop()
		r.failures = 0
	}
}

func (s *DrawingStream) Close() {
	r := s.relay
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.streams[s.key.Owner] == s {
		r.remove(s.key.Owner)
	}
}

func (r *DrawingRelay) Subscribe(key drawing.Key, valid func() bool) *DrawingStream {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.ctx == nil || r.ctx.Err() != nil || key.Guild != r.guild || key.Channel != r.channel ||
		key.Owner != r.self && !r.allowed[key.Owner] {
		return nil
	}
	if r.streams == nil {
		r.streams = make(map[snowflake.ID]*DrawingStream)
	}
	s := &DrawingStream{relay: r, key: key, valid: valid, credit: 16}
	r.streams[key.Owner] = s
	return s
}

func (r *DrawingRelay) start(now time.Time, retry bool) {
	if r.failures != 0 && !retry && (r.failures > 6 || now.Sub(r.failedAt) >= 2*time.Minute || now.Before(r.retryAt)) {
		return
	}
	ctx, cancel := context.WithCancel(r.ctx)
	a := &drawingAttempt{ctx: ctx, cancel: cancel}
	r.current = a
	a.timeout = time.AfterFunc(10*time.Second, func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		if r.current == a && a.connectedAt.IsZero() {
			r.failed(time.Now())
		}
	})
	select {
	case r.wake <- struct{}{}:
	default:
	}
}

func (c *control) requestDrawing() error {
	if next := c.link.drawings.request(); next != nil {
		c.grant = next
		return c.send(34, struct{}{})
	}
	return nil
}

func (r *DrawingRelay) request() *drawingAttempt {
	r.mu.Lock()
	defer r.mu.Unlock()
	a := r.current
	if a == nil || a.requested || a.ctx.Err() != nil {
		return nil
	}
	a.requested = true
	return a
}

func (r *DrawingRelay) ack(a *drawingAttempt, addr netip.AddrPort, grant json.RawMessage) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.current != a || a.ctx.Err() != nil || !a.requested || a.send != nil {
		return
	}
	a.send = make(chan drawing.Outgoing, 32)
	go func() {
		drawing.Run(a.ctx, addr, grant, r.self, func() {
			r.mu.Lock()
			defer r.mu.Unlock()
			if r.current == a {
				a.timeout.Stop()
				a.connectedAt = time.Now()
			}
		}, a.send, func(key drawing.Key, e drawing.Event) {
			r.receive(a, key, e)
		})
		r.mu.Lock()
		defer r.mu.Unlock()
		if r.current == a {
			r.failed(time.Now())
		}
	}()
}

func (r *DrawingRelay) failed(now time.Time) {
	if at := r.current.connectedAt; !at.IsZero() && now.Sub(at) >= 30*time.Second {
		r.failures = 0
	}
	r.stop()
	for _, s := range r.streams {
		s.epoch, s.events = 0, nil
	}
	if r.failures == 0 {
		r.failedAt = now
	}
	delay := min(time.Second<<min(5, r.failures), 30*time.Second)
	r.retryAt = now.Add(delay/2 + rand.N(delay/2))
	r.failures++
}

func (r *DrawingRelay) receive(a *drawingAttempt, key drawing.Key, e drawing.Event) {
	r.mu.Lock()
	defer r.mu.Unlock()
	s := r.streams[key.Owner]
	if a != r.current || s == nil || s.key != key || e.SenderID == r.self || len(s.events) >= 64 {
		return
	}
	s.events = append(s.events, e)
}

func (s *DrawingStream) Exchange(input *DrawingInput) *DrawingBatch {
	r := s.relay
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.streams[s.key.Owner] != s || r.ctx.Err() != nil {
		return nil
	}
	now := time.Now()
	if r.current == nil {
		r.start(now, input.Retry)
	}
	a := r.current
	if a == nil {
		return &DrawingBatch{Status: "failed"}
	}
	if a.connectedAt.IsZero() {
		return &DrawingBatch{Status: "connecting"}
	}
	if s.epoch == 0 {
		r.sequence++
		s.epoch = r.sequence
	}
	out := &DrawingBatch{Status: "ready", Epoch: s.epoch, Events: s.events}
	s.events = nil
	if input.Epoch == s.epoch && len(input.Points) > 0 && len(input.Points) <= 16 {
		s.enqueue(a, input.Points, now)
	}
	return out
}

func (s *DrawingStream) enqueue(a *drawingAttempt, points []drawing.Point, now time.Time) {
	s.credit = min(16, s.credit+now.Sub(s.last).Seconds()*75)
	s.last = now
	valid := func() bool {
		if !s.valid() {
			return false
		}
		r := s.relay
		r.mu.Lock()
		defer r.mu.Unlock()
		return r.current == a && r.streams[s.key.Owner] == s && time.Since(now) < 250*time.Millisecond
	}
	for _, p := range points {
		if s.credit < 1 || !p.Valid() {
			return
		}
		s.credit--
		select {
		case a.send <- drawing.Outgoing{Key: s.key, Point: p, Valid: valid}:
		default:
			return
		}
	}
}
