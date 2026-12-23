package session

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/identity"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk/snowflake"
)

type fakeReq struct {
	method, path string
	header       http.Header
	body         []byte
}

type fakeDoer struct{ reqs []fakeReq }

func (f *fakeDoer) Do(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
	fr := fakeReq{method: r.Method, path: r.Path, header: r.Header}
	if r.Body != nil {
		fr.body, _ = io.ReadAll(r.Body)
	}
	f.reqs = append(f.reqs, fr)
	return &httpx.Response{Status: 200, Header: http.Header{"X-Science-Test": {"resp"}}, Body: []byte(`{}`)}, nil
}

func testSession(t *testing.T, f *fakeDoer) *Session {
	t.Helper()
	dir := t.TempDir()
	id, err := identity.New(identity.Pinned, identity.Options{StatePath: filepath.Join(dir, "identity.json")})
	if err != nil {
		t.Fatal(err)
	}
	id.SetAuthToken("tok")
	id.TouchHeartbeatSession()
	s := &Session{opts: Options{DataDir: dir}, log: slog.New(slog.DiscardHandler), id: id, rest: rest.New(f)}
	s.focused.Store(true)
	return s
}

type sentEvent struct {
	Type       string          `json:"type"`
	Properties json.RawMessage `json:"properties"`
}

func keys(t *testing.T, raw json.RawMessage) []string {
	t.Helper()
	dec := json.NewDecoder(strings.NewReader(string(raw)))
	if _, err := dec.Token(); err != nil {
		t.Fatal(err)
	}
	var out []string
	for dec.More() {
		k, err := dec.Token()
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, k.(string))
		var skip json.RawMessage
		if err := dec.Decode(&skip); err != nil {
			t.Fatal(err)
		}
	}
	return out
}

func TestTrackerBatchesScienceEvents(t *testing.T) {
	f := &fakeDoer{}
	s := testSession(t, f)
	tr := newTracker(s, "analytics.tok", snowflake.ID(1<<40|5))
	tr.do = f.Do
	tr.drainDelay = time.Hour
	tr.heartbeat(t.Context())
	tr.track(t.Context(), "some_event", props{{"x", 1}})
	tr.drain(t.Context())
	tr.track(t.Context(), "next", nil)
	tr.drain(t.Context())

	if len(f.reqs) != 2 {
		t.Fatalf("sent %d requests, want 2", len(f.reqs))
	}
	first := f.reqs[0]
	if first.method != "POST" || first.path != "/science" {
		t.Errorf("request = %s %s; want POST /science", first.method, first.path)
	}
	if first.header.Get("x-science-test") == "" || f.reqs[1].header.Get("x-science-test") != "" {
		t.Errorf("x-science-test = %q, %q; want only on the first request", first.header.Get("x-science-test"), f.reqs[1].header.Get("x-science-test"))
	}
	var body struct {
		Token  string      `json:"token"`
		Events []sentEvent `json:"events"`
	}
	if err := json.Unmarshal(first.body, &body); err != nil {
		t.Fatal(err)
	}
	if body.Token != "analytics.tok" || len(body.Events) != 2 || body.Events[0].Type != "client_heartbeat" {
		t.Fatalf("body = %s", first.body)
	}
	k := keys(t, body.Events[1].Properties)
	want := []string{"client_track_timestamp", "client_heartbeat_session_id", "event_sequence_number", "x"}
	for i, w := range want {
		if k[i] != w {
			t.Fatalf("property order = %v; want prefix %v", k, want)
		}
	}
	if k[len(k)-1] != "client_send_timestamp" || k[len(k)-2] != "client_uuid" {
		t.Errorf("property order = %v; want client_uuid, client_send_timestamp last", k)
	}
	var p struct {
		Seq     int    `json:"event_sequence_number"`
		Version int    `json:"client_heartbeat_version"`
		UUID    string `json:"client_uuid"`
	}
	_ = json.Unmarshal(body.Events[0].Properties, &p)
	if p.Seq != 1 || p.Version != 32 {
		t.Errorf("heartbeat seq %d version %d; want 1 and 32", p.Seq, p.Version)
	}
	raw, err := base64.StdEncoding.DecodeString(p.UUID)
	if err != nil || len(raw) != 24 {
		t.Fatalf("client_uuid %q: %d bytes, %v", p.UUID, len(raw), err)
	}
	if lo, hi := binary.LittleEndian.Uint32(raw[0:]), binary.LittleEndian.Uint32(raw[4:]); lo != 5 || hi != 1<<8 {
		t.Errorf("client_uuid user id words = %d, %d; want 5, 256", lo, hi)
	}
	if binary.LittleEndian.Uint32(raw[20:]) != 0 {
		t.Errorf("first client_uuid sequence = %d; want 0", binary.LittleEndian.Uint32(raw[20:]))
	}
}

func TestTelemetryGoesToBeaker(t *testing.T) {
	f := &fakeDoer{}
	s := testSession(t, f)
	tr := newTracker(s, "tok", 7)
	tr.do = f.Do
	tr.drainDelay = time.Hour
	tr.track(t.Context(), "e", nil)
	tr.drain(t.Context())
	tr.telemetry(t.Context())
	r := f.reqs[len(f.reqs)-1]
	if r.path != "/beaker" || !strings.Contains(string(r.body), `"type":"client_telemetry"`) || !strings.Contains(string(r.body), `"science_response":"resp"`) {
		t.Errorf("telemetry = %s %s", r.path, r.body)
	}
	if !strings.Contains(string(r.body), `"rpc_success_count":1`) || !strings.Contains(string(r.body), `"event_queue_batch_count":1`) {
		t.Errorf("telemetry counters missing in %s", r.body)
	}
}

func TestGuildAffinitiesOncePerDay(t *testing.T) {
	f := &fakeDoer{}
	s := testSession(t, f)
	file := storage.NewFile(filepath.Join(s.opts.DataDir, "startup.json"))
	s.fetchGuildAffinities(t.Context(), file, "1")
	s.fetchGuildAffinities(t.Context(), file, "1")
	if len(f.reqs) != 1 || f.reqs[0].method != "GET" || f.reqs[0].path != "/users/@me/affinities/guilds" {
		t.Fatalf("requests = %+v; want one GET /users/@me/affinities/guilds", f.reqs)
	}
}
