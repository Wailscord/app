package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/klauspost/compress/zstd"

	"github.com/Wailscord/app/internal/discord/etf"
	"github.com/Wailscord/app/sdk/snowflake"
)

type closeFrameError struct {
	code   int
	reason string
}

func (e closeFrameError) Error() string       { return fmt.Sprintf("close %d", e.code) }
func (e closeFrameError) CloseCode() int      { return e.code }
func (e closeFrameError) CloseReason() string { return e.reason }

var errSocketClosed = errors.New("socket closed")

type fakeSocket struct {
	url    string
	in     chan []byte
	remote chan closeFrameError
	out    chan []byte
	closed chan struct{}

	mu        sync.Mutex
	closeCode int
	isClosed  bool

	zbuf bytes.Buffer
	zenc *zstd.Encoder
}

func newFakeSocket(url string) *fakeSocket {
	s := &fakeSocket{
		url:       url,
		in:        make(chan []byte, 16),
		remote:    make(chan closeFrameError, 1),
		out:       make(chan []byte, 64),
		closed:    make(chan struct{}),
		closeCode: -1,
	}
	s.zenc, _ = zstd.NewWriter(&s.zbuf, zstd.WithEncoderConcurrency(1))
	return s
}

func (s *fakeSocket) ReadMessage() ([]byte, bool, error) {
	select {
	case m := <-s.in:
		return m, true, nil
	case cf := <-s.remote:
		return nil, false, cf
	case <-s.closed:
		return nil, false, errSocketClosed
	}
}

func (s *fakeSocket) WriteMessage(data []byte, binary bool) error {
	select {
	case <-s.closed:
		return errSocketClosed
	default:
	}
	s.out <- bytes.Clone(data)
	return nil
}

func (s *fakeSocket) Close(code int, reason string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.isClosed {
		s.isClosed = true
		s.closeCode = code
		close(s.closed)
	}
	return nil
}

func (s *fakeSocket) code() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.closeCode
}

func (s *fakeSocket) send(t *testing.T, v any) {
	t.Helper()
	b, err := etf.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	s.sendRaw(t, b)
}

func (s *fakeSocket) sendRaw(t *testing.T, b []byte) {
	t.Helper()
	if _, err := s.zenc.Write(b); err != nil {
		t.Fatal(err)
	}
	if err := s.zenc.Flush(); err != nil {
		t.Fatal(err)
	}
	s.in <- bytes.Clone(s.zbuf.Bytes())
	s.zbuf.Reset()
}

func (s *fakeSocket) hello(t *testing.T, interval int) {
	s.send(t, etf.Object{{Key: "op", Value: OpHello}, {Key: "d", Value: etf.Object{{Key: "heartbeat_interval", Value: interval}}}})
}

func (s *fakeSocket) dispatch(t *testing.T, seq int, typ string, d any) {
	s.send(t, etf.Object{{Key: "t", Value: typ}, {Key: "s", Value: seq}, {Key: "op", Value: OpDispatch}, {Key: "d", Value: d}})
}

func (s *fakeSocket) next(t *testing.T) string {
	t.Helper()
	select {
	case b := <-s.out:
		js, err := etf.Transcode(nil, b)
		if err != nil {
			t.Fatalf("client sent undecodable ETF % x: %v", b, err)
		}
		return string(js)
	case <-time.After(10 * time.Minute):
		t.Fatal("no payload from client")
		return ""
	}
}

func (s *fakeSocket) nextRaw(t *testing.T) []byte {
	t.Helper()
	select {
	case b := <-s.out:
		return b
	case <-time.After(10 * time.Minute):
		t.Fatal("no payload from client")
		return nil
	}
}

func (s *fakeSocket) expectNothing(t *testing.T) {
	t.Helper()
	synctest.Wait()
	select {
	case b := <-s.out:
		js, _ := etf.Transcode(nil, b)
		t.Fatalf("unexpected payload %s", js)
	default:
	}
}

type harness struct {
	conn   *Conn
	dials  chan *fakeSocket
	states chan StateChange
	events chan Dispatch
	done   chan error
	cancel context.CancelFunc
}

func start(t *testing.T, o Options) *harness {
	t.Helper()
	h := &harness{
		dials:  make(chan *fakeSocket, 8),
		states: make(chan StateChange, 64),
		events: make(chan Dispatch, 64),
		done:   make(chan error, 1),
	}
	if o.Token == "" {
		o.Token = "tok"
	}
	o.Dial = func(ctx context.Context, url string) (Socket, error) {
		s := newFakeSocket(url)
		h.dials <- s
		return s, nil
	}
	o.OnState = func(sc StateChange) { h.states <- sc }
	o.OnDispatch = func(d Dispatch) { h.events <- d }
	h.conn = New(o)
	h.conn.rand = func() float64 { return 0.5 }
	ctx, cancel := context.WithCancel(t.Context())
	h.cancel = cancel
	go func() { h.done <- h.conn.Run(ctx) }()
	return h
}

func (h *harness) dial(t *testing.T) *fakeSocket {
	t.Helper()
	select {
	case s := <-h.dials:
		return s
	case <-time.After(10 * time.Minute):
		t.Fatal("client did not dial")
		return nil
	}
}

func (h *harness) waitState(t *testing.T, want State) StateChange {
	t.Helper()
	for {
		select {
		case sc := <-h.states:
			if sc.State == want {
				return sc
			}
		case <-time.After(10 * time.Minute):
			t.Fatalf("state %v never reported", want)
		}
	}
}

func (h *harness) stop(t *testing.T) {
	t.Helper()
	h.cancel()
	if err := <-h.done; !errors.Is(err, context.Canceled) {
		t.Errorf("Run() = %v; want context.Canceled", err)
	}
}

func ready(t *testing.T, sessionID, resumeURL string) []byte {
	t.Helper()
	b, err := etf.Marshal(etf.Object{
		{Key: "t", Value: "READY"},
		{Key: "s", Value: 1},
		{Key: "op", Value: OpDispatch},
		{Key: "d", Value: etf.Object{
			{Key: "v", Value: 9},
			{Key: "user", Value: etf.Object{{Key: "id", Value: "SNOWFLAKE"}}},
			{Key: "session_id", Value: sessionID},
			{Key: "resume_gateway_url", Value: resumeURL},
		}},
	})
	if err != nil {
		t.Fatal(err)
	}
	return bytes.Replace(b, bin("SNOWFLAKE"), []byte{110, 8, 0, 0x07, 0x00, 0x02, 0xc1, 0x5a, 0x06, 0x71, 0x02}, 1)
}

const wantURL = "wss://gateway.discord.gg/?encoding=etf&v=9&compress=zstd-stream"

func bin(s string) []byte {
	n := len(s)
	return append([]byte{109, byte(n >> 24), byte(n >> 16), byte(n >> 8), byte(n)}, s...)
}

func cat(parts ...[]byte) []byte { return bytes.Join(parts, nil) }

func TestIdentifyBytes(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{Properties: json.RawMessage(`{"os":"Mac OS X","browser":"Discord Client"}`)})
		s := h.dial(t)
		if s.url != wantURL {
			t.Errorf("dial URL = %q; want %q", s.url, wantURL)
		}
		got := s.nextRaw(t)
		atomFalse := []byte{115, 5, 'f', 'a', 'l', 's', 'e'}
		want := cat(
			[]byte{131, 116, 0, 0, 0, 2}, bin("op"), []byte{97, 2}, bin("d"),
			[]byte{116, 0, 0, 0, 7},
			bin("token"), bin("tok"),
			bin("capabilities"), []byte{98, 0, 0x1a, 0xf7, 0xfd},
			bin("properties"), []byte{116, 0, 0, 0, 2}, bin("os"), bin("Mac OS X"), bin("browser"), bin("Discord Client"),
			bin("presence"), []byte{116, 0, 0, 0, 4},
			bin("status"), bin("unknown"), bin("since"), []byte{97, 0}, bin("activities"), []byte{106}, bin("afk"), atomFalse,
			bin("compress"), atomFalse,
			bin("client_state"), []byte{116, 0, 0, 0, 1}, bin("guild_versions"), []byte{116, 0, 0, 0, 0},
			bin("qos_token"), bin("CgA="),
		)
		if !bytes.Equal(got, want) {
			t.Errorf("IDENTIFY\n got % x\nwant % x", got, want)
		}
		h.waitState(t, StateIdentifying)
		h.stop(t)
		if c := s.code(); c != 0 {
			t.Errorf("close code on cancel = %d; want 0 (no status)", c)
		}
	})
}

func TestFastConnectThenFullIdentify(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{
			Properties:            json.RawMessage(`{"os":"Mac OS X"}`),
			FastConnectProperties: json.RawMessage(`{"os":"Mac OS X","is_fast_connect":true}`),
		})
		s := h.dial(t)
		want := `{"op":2,"d":{"token":"tok","capabilities":1767421,"properties":{"os":"Mac OS X","is_fast_connect":true},"client_state":{"guild_versions":{}}}}`
		if got := s.next(t); got != want {
			t.Errorf("fast-connect IDENTIFY = %s; want %s", got, want)
		}
		s.remote <- closeFrameError{code: 4000}
		s2 := h.dial(t)
		want = `{"op":2,"d":{"token":"tok","capabilities":1767421,"properties":{"os":"Mac OS X"},"presence":{"status":"unknown","since":0,"activities":[],"afk":false},"compress":false,"client_state":{"guild_versions":{}},"qos_token":"CgA="}}`
		if got := s2.next(t); got != want {
			t.Errorf("second IDENTIFY = %s; want %s", got, want)
		}
		h.stop(t)
	})
}

func TestHeartbeatAndAckTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{})
		s := h.dial(t)
		s.next(t)
		t0 := time.Now()
		s.hello(t, 41250)
		beat := `{"op":40,"d":{"seq":0,"qos":{"active":false,"ver":32,"reasons":[]}}}`
		if got := s.next(t); got != beat {
			t.Errorf("first heartbeat = %s; want %s", got, beat)
		}
		if d := time.Since(t0); d != 20625*time.Millisecond {
			t.Errorf("first heartbeat after %v; want 20.625s (half the interval, jitter 0.5)", d)
		}
		s.send(t, etf.Object{{Key: "op", Value: OpHeartbeatAck}, {Key: "d", Value: nil}})
		s.next(t)
		if d := time.Since(t0); d != (20625+41250)*time.Millisecond {
			t.Errorf("second heartbeat after %v; want 61.875s", d)
		}
		drain(h.states)
		t1 := time.Now()
		sc := h.waitState(t, StateDisconnected)
		if !errors.Is(sc.Err, ErrHeartbeatTimeout) || sc.RetryIn != 2*time.Second {
			t.Errorf("disconnect = %+v; want heartbeat timeout retrying in 2s", sc)
		}
		if d := time.Since(t1); d != 41250*time.Millisecond {
			t.Errorf("ack timeout after %v; want one interval", d)
		}
		if c := s.code(); c != 4000 {
			t.Errorf("close code = %d; want 4000", c)
		}
		s2 := h.dial(t)
		if d := time.Since(t1); d != 41250*time.Millisecond+2*time.Second {
			t.Errorf("reconnect after %v; want interval + 2s backoff", d)
		}
		if got := s2.next(t); !bytes.Contains([]byte(got), []byte(`"op":2`)) {
			t.Errorf("after timeout without session = %s; want IDENTIFY", got)
		}
		h.stop(t)
	})
}

func drain(ch chan StateChange) {
	for {
		select {
		case <-ch:
		default:
			return
		}
	}
}

func TestResumeAfterReconnect(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{})
		s := h.dial(t)
		s.next(t)
		s.hello(t, 41250)
		s.sendRaw(t, ready(t, "abc", "wss://gateway-us-east1-b.discord.gg/"))
		h.waitState(t, StateReady)
		ev := <-h.events
		if ev.Type != "READY" || ev.Seq != 1 {
			t.Errorf("dispatch = %s #%d; want READY #1", ev.Type, ev.Seq)
		}
		if want := `{"v":9,"user":{"id":"175928847299117063"},"session_id":"abc","resume_gateway_url":"wss://gateway-us-east1-b.discord.gg/"}`; string(ev.Data) != want {
			t.Errorf("READY data = %s; want %s", ev.Data, want)
		}
		s.dispatch(t, 2, "MESSAGE_CREATE", etf.Object{{Key: "content", Value: "hi"}})
		<-h.events
		s.send(t, etf.Object{{Key: "op", Value: OpReconnect}, {Key: "d", Value: nil}})
		s2 := h.dial(t)
		if c := s.code(); c != 4000 {
			t.Errorf("close code = %d; want 4000", c)
		}
		if want := "wss://gateway-us-east1-b.discord.gg/?encoding=etf&v=9&compress=zstd-stream"; s2.url != want {
			t.Errorf("reconnect URL = %q; want %q", s2.url, want)
		}
		if got, want := s2.next(t), `{"op":6,"d":{"token":"tok","session_id":"abc","seq":2}}`; got != want {
			t.Errorf("RESUME = %s; want %s", got, want)
		}
		s2.dispatch(t, 3, "RESUMED", etf.Object{})
		h.waitState(t, StateResumed)
		if h.conn.Seq() != 3 || h.conn.SessionID() != "abc" {
			t.Errorf("seq, session = %d, %q; want 3, abc", h.conn.Seq(), h.conn.SessionID())
		}
		h.stop(t)
	})
}

func TestInvalidSessionReidentifies(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{})
		s := h.dial(t)
		s.next(t)
		s.hello(t, 41250)
		s.sendRaw(t, ready(t, "abc", "wss://gateway-us-east1-b.discord.gg"))
		h.waitState(t, StateReady)
		s.send(t, etf.Object{{Key: "op", Value: OpInvalidSession}, {Key: "d", Value: false}})
		if got := s.next(t); !bytes.Contains([]byte(got), []byte(`{"op":2,`)) {
			t.Errorf("after INVALID_SESSION(false) = %s; want IDENTIFY on the same socket", got)
		}
		if id := h.conn.SessionID(); id != "" {
			t.Errorf("session after INVALID_SESSION(false) = %q; want none", id)
		}
		select {
		case s2 := <-h.dials:
			t.Errorf("unexpected new connection to %s", s2.url)
		default:
		}
		h.stop(t)
	})
}

func TestInvalidSessionResumable(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{})
		s := h.dial(t)
		s.next(t)
		s.hello(t, 41250)
		s.sendRaw(t, ready(t, "abc", ""))
		h.waitState(t, StateReady)
		s.dispatch(t, 5, "TYPING_START", etf.Object{})
		s.send(t, etf.Object{{Key: "op", Value: OpInvalidSession}, {Key: "d", Value: true}})
		if got, want := s.next(t), `{"op":6,"d":{"token":"tok","session_id":"abc","seq":5}}`; got != want {
			t.Errorf("after INVALID_SESSION(true) = %s; want %s", got, want)
		}
		h.stop(t)
	})
}

func TestServerCloseResumesWithBackoff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{})
		s := h.dial(t)
		s.next(t)
		s.hello(t, 41250)
		s.sendRaw(t, ready(t, "abc", ""))
		h.waitState(t, StateReady)
		t0 := time.Now()
		s.remote <- closeFrameError{code: 1001, reason: "going away"}
		sc := h.waitState(t, StateDisconnected)
		var ce CloseError
		if !errors.As(sc.Err, &ce) || ce.Code != 1001 || !ce.Clean {
			t.Errorf("disconnect error = %v; want clean close 1001", sc.Err)
		}
		s2 := h.dial(t)
		if d := time.Since(t0); d != 2*time.Second {
			t.Errorf("reconnect after %v; want 2s", d)
		}
		if s2.url != wantURL {
			t.Errorf("reconnect URL = %q; want default without a resume URL", s2.url)
		}
		if got := s2.next(t); !bytes.Contains([]byte(got), []byte(`{"op":6,`)) {
			t.Errorf("after close = %s; want RESUME", got)
		}
		h.stop(t)
	})
}

func TestHelloTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{})
		s := h.dial(t)
		s.next(t)
		t0 := time.Now()
		sc := h.waitState(t, StateDisconnected)
		if d := time.Since(t0); d != 30*time.Second {
			t.Errorf("hello timeout after %v; want 30s", d)
		}
		var ce CloseError
		if !errors.As(sc.Err, &ce) || ce.Code != 0 || sc.RetryIn != 2*time.Second {
			t.Errorf("disconnect = %+v; want code 0 retrying in 2s", sc)
		}
		h.dial(t)
		if c := s.code(); c != -1 {
			t.Errorf("timed out socket closed with %d; want it left open like the client", c)
		}
		h.stop(t)
		if c := s.code(); c != 0 {
			t.Errorf("abandoned socket after Run = %d; want closed without status", c)
		}
	})
}

func TestStopWhileDialing(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		conn := New(Options{Token: "tok", Dial: func(ctx context.Context, _ string) (Socket, error) {
			<-ctx.Done()
			var none *fakeSocket
			return none, ctx.Err()
		}})
		ctx, cancel := context.WithCancel(t.Context())
		done := make(chan error, 1)
		go func() { done <- conn.Run(ctx) }()
		synctest.Wait()
		cancel()
		if err := <-done; !errors.Is(err, context.Canceled) {
			t.Errorf("Run() = %v; want context.Canceled", err)
		}
	})
}

func TestAuthenticationFailedIsFatal(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{})
		s := h.dial(t)
		s.next(t)
		s.remote <- closeFrameError{code: 4004, reason: "Authentication failed."}
		err := <-h.done
		if !errors.Is(err, ErrAuthenticationFailed) {
			t.Fatalf("Run() = %v; want ErrAuthenticationFailed", err)
		}
		var ce CloseError
		if !errors.As(err, &ce) || ce.Reason != "Authentication failed." {
			t.Errorf("Run() = %#v; want CloseError with the server reason", err)
		}
		select {
		case s2 := <-h.dials:
			t.Errorf("reconnected to %s after 4004", s2.url)
		default:
		}
	})
}

func TestQoSActivity(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{})
		s := h.dial(t)
		s.next(t)
		s.hello(t, 41250)
		s.sendRaw(t, ready(t, "abc", ""))
		h.waitState(t, StateReady)
		h.conn.SetActivity(QoS{Active: true, Reasons: []string{"rtc_connected", "foregrounded"}})
		want := `{"op":40,"d":{"seq":1,"qos":{"active":true,"ver":32,"reasons":["foregrounded","rtc_connected"]}}}`
		if got := s.next(t); got != want {
			t.Errorf("heartbeat on becoming active = %s; want %s", got, want)
		}
		h.conn.SetActivity(QoS{Active: true, Reasons: []string{"foregrounded"}})
		s.expectNothing(t)
		h.stop(t)
	})
}

func TestQoSToken(t *testing.T) {
	c := New(Options{QoSToken: "CgNhYmMSA2RlZhgH"})
	c.SetActivity(QoS{Active: true, Reasons: []string{"foregrounded"}})
	if got, want := c.qosTokenPayload(), "CgIIARIMCgNhYmMSA2RlZhgH"; got != want {
		t.Errorf("qos_token = %s; want %s", got, want)
	}
}

func TestOpPayloads(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{})
		s := h.dial(t)
		s.next(t)
		ctx := t.Context()
		g := snowflake.MustParse("81384788765712384")
		ch := snowflake.MustParse("381870553235193857")

		users := make([]snowflake.ID, 150)
		for i := range users {
			users[i] = snowflake.ID(1000 + i)
		}
		if err := h.conn.RequestGuildMembers(ctx, GuildMembersRequest{GuildIDs: []snowflake.ID{g}, UserIDs: users, Presences: true, Nonce: "n"}); err != nil {
			t.Fatal(err)
		}
		for _, n := range []int{100, 50} {
			raw := s.nextRaw(t)
			js, _ := etf.Transcode(nil, raw)
			var p struct {
				Op int `json:"op"`
				D  struct {
					Query   any      `json:"query"`
					UserIDs []string `json:"user_ids"`
				} `json:"d"`
			}
			if err := json.Unmarshal(js, &p); err != nil {
				t.Fatal(err)
			}
			if p.Op != 8 || len(p.D.UserIDs) != n || p.D.Query != nil {
				t.Errorf("REQUEST_GUILD_MEMBERS chunk = %s; want %d user IDs and null query", js, n)
			}
			if !bytes.Contains(raw, cat(bin("query"), []byte{115, 3, 'n', 'i', 'l'})) {
				t.Errorf("undefined query not sent as nil atom: % x", raw)
			}
		}

		if err := h.conn.UpdateVoiceState(ctx, VoiceState{GuildID: g, ChannelID: ch, SelfDeaf: true, PreferredRegions: []string{"rotterdam", "madrid"}}); err != nil {
			t.Fatal(err)
		}
		want := `{"op":4,"d":{"guild_id":"81384788765712384","channel_id":"381870553235193857","self_mute":false,"self_deaf":true,"self_video":false,"flags":0,"preferred_region":"rotterdam","preferred_regions":["rotterdam","madrid"]}}`
		if got := s.next(t); got != want {
			t.Errorf("VOICE_STATE_UPDATE = %s; want %s", got, want)
		}

		if err := h.conn.SearchRecentMembers(ctx, g, "", nil); err != nil {
			t.Fatal(err)
		}
		if got, want := s.next(t), `{"op":35,"d":{"guild_id":"81384788765712384","query":"","continuation_token":null}}`; got != want {
			t.Errorf("SEARCH_RECENT_MEMBERS = %s; want %s", got, want)
		}

		if err := h.conn.RequestForumUnreads(ctx, g, ch, []ForumThread{{ThreadID: 5}}); err != nil {
			t.Fatal(err)
		}
		if got, want := s.next(t), `{"op":28,"d":{"guild_id":"81384788765712384","channel_id":"381870553235193857","threads":[{"thread_id":"5","ack_message_id":null}]}}`; got != want {
			t.Errorf("REQUEST_FORUM_UNREADS = %s; want %s", got, want)
		}

		big := make([]any, 1000)
		for i := range big {
			big[i] = fmt.Sprintf("%d", 100000000000000000+i)
		}
		subs := etf.Object{
			{Key: "1", Value: etf.Object{{Key: "members", Value: big}}},
			{Key: "2", Value: etf.Object{{Key: "typing", Value: true}}},
		}
		if err := h.conn.UpdateGuildSubscriptions(ctx, subs); err != nil {
			t.Fatal(err)
		}
		first, second, third := s.next(t), s.next(t), s.next(t)
		if want := `{"op":37,"d":{"subscriptions":{}}}`; first != want {
			t.Errorf("first GUILD_SUBSCRIPTIONS_BULK = %s; want %s", first, want)
		}
		if !bytes.HasPrefix([]byte(second), []byte(`{"op":37,"d":{"subscriptions":{"1":{"members":[`)) {
			t.Errorf("second GUILD_SUBSCRIPTIONS_BULK = %.80s", second)
		}
		if want := `{"op":37,"d":{"subscriptions":{"2":{"typing":true}}}}`; third != want {
			t.Errorf("third GUILD_SUBSCRIPTIONS_BULK = %s; want %s", third, want)
		}
		h.stop(t)
	})
}

func TestUpdateTimeSpentSessionID(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := start(t, Options{})
		s := h.dial(t)
		s.next(t)
		if err := h.conn.UpdateTimeSpentSessionID(t.Context(), 1, "u", "l"); !errors.Is(err, ErrNotConnected) {
			t.Errorf("before READY = %v; want ErrNotConnected", err)
		}
		s.hello(t, 41250)
		s.sendRaw(t, ready(t, "abc", ""))
		h.waitState(t, StateReady)
		if err := h.conn.UpdateTimeSpentSessionID(t.Context(), 1734000000000, "uuid", "launch"); err != nil {
			t.Fatal(err)
		}
		if got, want := s.next(t), `{"op":41,"d":{"initialization_timestamp":"1734000000000","session_id":"uuid","client_launch_id":"launch"}}`; got != want {
			t.Errorf("UPDATE_TIME_SPENT_SESSION_ID = %s; want %s", got, want)
		}
		if got := s.next(t); !bytes.HasPrefix([]byte(got), []byte(`{"op":40,`)) {
			t.Errorf("after op 41 = %s; want a heartbeat", got)
		}
		h.stop(t)
	})
}

func TestInflaterStream(t *testing.T) {
	var buf bytes.Buffer
	enc, err := zstd.NewWriter(&buf, zstd.WithEncoderConcurrency(1))
	if err != nil {
		t.Fatal(err)
	}
	inf, err := newInflater()
	if err != nil {
		t.Fatal(err)
	}
	defer inf.close()
	large := bytes.Repeat([]byte("0123456789abcdefghijklmnopqrstuvwxyz"), 20000)
	for i, msg := range [][]byte{[]byte("first"), []byte("first again, from the window"), large, []byte("after a large one")} {
		enc.Write(msg)
		if err := enc.Flush(); err != nil {
			t.Fatal(err)
		}
		got, err := inf.inflate(bytes.Clone(buf.Bytes()))
		buf.Reset()
		if err != nil {
			t.Fatalf("message %d: %v", i, err)
		}
		if !bytes.Equal(got, msg) {
			t.Errorf("message %d = %.40q (%d bytes); want %.40q (%d bytes)", i, got, len(got), msg, len(msg))
		}
	}
}
