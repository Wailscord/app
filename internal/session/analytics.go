package session

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	jsonv2 "encoding/json/v2"
	"math/big"
	"net/http"
	"runtime"
	"sync"
	"time"
	"uuid"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/sdk/snowflake"
)

type prop struct {
	key string
	val any
}

type props []prop

func (p props) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for _, kv := range p {
		if kv.val == nil {
			continue
		}
		if b.Len() > 1 {
			b.WriteByte(',')
		}
		k, err := jsonv2.Marshal(kv.key)
		if err != nil {
			return nil, err
		}
		v, err := jsonv2.Marshal(kv.val)
		if err != nil {
			return nil, err
		}
		b.Write(k)
		b.WriteByte(':')
		b.Write(v)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

type analyticsEvent struct {
	Type       string `json:"type"`
	Properties props  `json:"properties"`
}

type tracker struct {
	s          *Session
	do         func(context.Context, *httpx.Request) (*httpx.Response, error)
	start      time.Time
	drainDelay time.Duration
	now        func() time.Time

	mu                                sync.Mutex
	token                             string
	userID                            snowflake.ID
	queue                             []analyticsEvent
	seq                               int64
	timer                             *time.Timer
	uuid                              clientUUID
	tested                            bool
	scienceRequestID, scienceResponse string
	stats                             telemetryStats
}

type telemetryStats struct {
	success, failure, batches, total int
	minSize, maxSize                 int
	firstSeq                         int64
	periodStart                      int64
}

type clientUUID struct {
	prefix  uint32
	created int64
	seq     uint32
}

func newClientUUID(now time.Time) clientUUID {
	n, _ := rand.Int(rand.Reader, big.NewInt(1<<32))
	return clientUUID{prefix: uint32(n.Uint64()), created: now.UnixMilli()}
}

func (c *clientUUID) generate(userID snowflake.ID) string {
	var b [24]byte
	binary.LittleEndian.PutUint32(b[0:], uint32(uint64(userID)))
	binary.LittleEndian.PutUint32(b[4:], uint32(uint64(userID)>>32))
	binary.LittleEndian.PutUint32(b[8:], c.prefix)
	binary.LittleEndian.PutUint32(b[12:], uint32(uint64(c.created)))
	binary.LittleEndian.PutUint32(b[16:], uint32(uint64(c.created)>>32))
	binary.LittleEndian.PutUint32(b[20:], c.seq)
	c.seq++
	return base64.StdEncoding.EncodeToString(b[:])
}

func newTracker(s *Session, token string, userID snowflake.ID) *tracker {
	now := time.Now()
	return &tracker{s: s, do: s.http.Do, token: token, userID: userID, start: now,
		drainDelay: 50 * time.Millisecond, now: time.Now, uuid: newClientUUID(now),
		stats: telemetryStats{minSize: -1, periodStart: now.UnixMilli()}}
}

func usageAllowed(data []byte) bool {
	var c struct {
		Usage struct {
			Consented bool `json:"consented"`
		} `json:"usage_statistics"`
	}
	return jsonv2.Unmarshal(data, &c) == nil && c.Usage.Consented
}

func (s *Session) setTrackingLocked(token string, uid snowflake.ID, allowed bool) {
	enabled := allowed && !s.usageOptOut && token != "" && s.conn != nil
	if s.stopTracking != nil {
		if enabled && token == s.analyticsToken {
			return
		}
		s.stopTracking()
		s.stopTracking, s.trackUsage = nil, nil
	}
	s.analyticsToken = token
	if enabled {
		ctx, cancel := context.WithCancel(s.runCtx)
		s.stopTracking = cancel
		t := newTracker(s, token, uid)
		s.trackUsage = func(event string, p props) { t.track(ctx, event, p) }
		go runTelemetry(ctx, t)
		go s.runHeartbeat(ctx, t)
	}
}

func (t *tracker) track(ctx context.Context, event string, p props) {
	now := t.now()
	var hb any
	if id, _, ok := t.s.id.HeartbeatSession(); ok {
		hb = id
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	t.seq++
	all := props{
		{"client_track_timestamp", now.UnixMilli()},
		{"client_heartbeat_session_id", hb},
		{"event_sequence_number", t.seq},
	}
	all = append(all, p...)
	all = append(all, t.expandLocked(now)...)
	if t.userID != 0 {
		all = append(all, prop{"client_uuid", t.uuid.generate(t.userID)})
	}
	t.queue = append(t.queue, analyticsEvent{Type: event, Properties: all})
	t.scheduleLocked(ctx)
}

func (t *tracker) expandLocked(now time.Time) props {
	appState := "unfocused"
	if t.s.focused.Load() {
		appState = "focused"
	}
	var sig any
	if v := t.s.id.LaunchSignature(); v != "" {
		sig = v
	}
	var vw, vh any
	if w, h := windowViewport.w.Load(), windowViewport.h.Load(); w > 0 && h > 0 {
		vw, vh = w, h
	}
	return props{
		{"client_performance_memory", 0},
		{"cpu_core_count", runtime.NumCPU()},
		{"accessibility_features", 0},
		{"rendered_locale", t.s.id.Locale()},
		{"uptime_app", int64(now.Sub(t.start) / time.Second)},
		{"launch_signature", sig},
		{"client_rtc_state", "DISCONNECTED"},
		{"client_app_state", appState},
		{"client_viewport_width", vw},
		{"client_viewport_height", vh},
	}
}

func (t *tracker) scheduleLocked(ctx context.Context) {
	if t.timer != nil || len(t.queue) == 0 || ctx.Err() != nil {
		return
	}
	t.timer = time.AfterFunc(t.drainDelay, func() { t.drain(ctx) })
}

func (t *tracker) drain(ctx context.Context) {
	t.mu.Lock()
	t.timer = nil
	if len(t.queue) == 0 || ctx.Err() != nil {
		t.mu.Unlock()
		return
	}
	batch := t.queue
	t.queue = nil
	n := len(batch)
	t.stats.batches++
	t.stats.total += n
	if t.stats.minSize < 0 || n < t.stats.minSize {
		t.stats.minSize = n
	}
	t.stats.maxSize = max(t.stats.maxSize, n)
	t.mu.Unlock()

	err := t.submit(ctx, "/science", batch)

	t.mu.Lock()
	defer t.mu.Unlock()
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		t.stats.failure++
		t.queue = append(batch, t.queue...)
		t.s.log.Debug("analytics batch failed", "err", err)
		return
	}
	t.stats.success++
	t.scheduleLocked(ctx)
}

func (t *tracker) submit(ctx context.Context, path string, events []analyticsEvent) error {
	sendTS := t.now().UnixMilli()
	out := make([]analyticsEvent, len(events))
	for i, e := range events {
		out[i] = analyticsEvent{Type: e.Type, Properties: append(append(props{}, e.Properties...), prop{"client_send_timestamp", sendTS})}
	}
	t.mu.Lock()
	token := t.token
	h := http.Header{}
	if !t.tested {
		t.tested = true
		t.scienceRequestID = uuid.New().String()
		h.Set("x-science-test", t.scienceRequestID)
	}
	t.mu.Unlock()
	body, err := jsonv2.Marshal(struct {
		Token  string           `json:"token"`
		Events []analyticsEvent `json:"events"`
	}{token, out})
	if err != nil {
		return err
	}
	resp, err := t.do(ctx, &httpx.Request{Method: http.MethodPost, Path: path, Body: bytes.NewReader(body), ContentType: "application/json", Header: h})
	if resp != nil && h.Get("x-science-test") != "" {
		t.mu.Lock()
		t.scienceResponse = resp.Header.Get("x-science-test")
		t.mu.Unlock()
	}
	return err
}

func (t *tracker) telemetry(ctx context.Context) {
	now := t.now().UnixMilli()
	t.mu.Lock()
	st := t.stats
	avg := 0.0
	if st.batches > 0 {
		avg = float64(st.total) / float64(st.batches)
	}
	minSize := max(st.minSize, 0)
	var reqID, resp any
	if t.scienceRequestID != "" {
		reqID = t.scienceRequestID
	}
	if t.scienceResponse != "" {
		resp = t.scienceResponse
	}
	var sig any
	if v := t.s.id.LaunchSignature(); v != "" {
		sig = v
	}
	p := props{
		{"client_track_timestamp", now},
		{"rpc_success_count", st.success},
		{"rpc_failure_count", st.failure},
		{"first_seen_event_sequence_number", st.firstSeq},
		{"last_seen_event_sequence_number", t.seq},
		{"telemetry_period_start_timestamp", st.periodStart},
		{"telemetry_period_end_timestamp", now},
		{"event_queue_rejection_count", 0},
		{"event_queue_batch_count", st.batches},
		{"event_queue_batch_min_size", minSize},
		{"event_queue_batch_max_size", st.maxSize},
		{"event_queue_batch_avg_size", avg},
		{"science_request_id", reqID},
		{"science_response", resp},
		{"launch_signature", sig},
	}
	t.stats = telemetryStats{minSize: -1, firstSeq: t.seq, periodStart: now}
	t.mu.Unlock()
	if err := t.submit(ctx, "/beaker", []analyticsEvent{{Type: "client_telemetry", Properties: p}}); err != nil {
		t.s.log.Debug("client telemetry failed", "err", err)
	}
}

func (t *tracker) heartbeat(ctx context.Context) {
	_, created, ok := t.s.id.HeartbeatSession()
	if !ok {
		return
	}
	t.s.mu.Lock()
	a := t.s.activity
	t.s.mu.Unlock()
	t.track(ctx, "client_heartbeat", props{
		{"client_heartbeat_initialization_timestamp", created.UnixMilli()},
		{"client_heartbeat_version", 32},
		{"is_idle", a.since != 0},
		{"idle_duration_ms", t.now().UnixMilli() - a.since},
		{"is_afk", a.afk},
		{"is_system_suspended", a.suspended},
		{"is_system_locked", a.locked},
	})
}
