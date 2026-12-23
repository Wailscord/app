package spotify

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/coder/websocket"
)

const trackA, trackB = "aaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbbb"

type fakeSpotify struct {
	mu      sync.Mutex
	calls   []string
	valid   string
	product string
	devices []device
	state   *playerState
	dealer  chan string
}

func (f *fakeSpotify) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/dealer" {
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer conn.CloseNow()
		for message := range f.dealer {
			if conn.Write(r.Context(), websocket.MessageText, []byte(message)) != nil {
				return
			}
		}
		return
	}
	body, _ := io.ReadAll(r.Body)
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, strings.TrimSpace(r.Method+" "+r.URL.RequestURI()+" "+string(body)))
	if r.Header.Get("Authorization") != "Bearer "+f.valid {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	var answer any
	switch r.Method + r.URL.Path {
	case "GET/me":
		answer = map[string]string{"product": f.product}
	case "GET/me/player/devices":
		answer = map[string]any{"devices": f.devices}
	case "GET/me/player":
		answer = f.state
	}
	if answer == nil || r.Method != http.MethodGet {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	_ = json.NewEncoder(w).Encode(answer)
}

func (f *fakeSpotify) sent(prefix string) []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.DeleteFunc(slices.Clone(f.calls), func(call string) bool { return !strings.HasPrefix(call, prefix) })
}

func newTestPlayer(t *testing.T, f *fakeSpotify) *Player {
	t.Helper()
	server := httptest.NewServer(f)
	t.Cleanup(server.Close)
	p := New(Config{Account: "1", Changed: func() {}, Log: slog.New(slog.DiscardHandler), Token: func(context.Context) (string, error) {
		return f.valid, nil
	}})
	p.token = "old"
	p.api, p.dealer, p.retry, p.connected = server.URL, strings.Replace(server.URL, "http", "ws", 1)+"/dealer", time.Millisecond, true
	return p
}

func playingState(id string) *playerState {
	return &playerState{Device: &device{ID: "mac", Type: "Computer"}, Playing: true, Progress: 1000, Repeat: "off",
		Item: &item{ID: id, Name: "Song", Type: "track", Duration: 60_000, Artists: []artist{{ID: "x", Name: "A;B"}}, Album: &collection{ID: "y", Name: "Album", Type: "album"}}}
}

func TestListenAlongFollowsHostAndStops(t *testing.T) {
	f := &fakeSpotify{valid: "new", product: "premium"}
	p := newTestPlayer(t, f)
	ctx := t.Context()
	if err := p.Listen(ctx, "2", Session{TrackID: trackA, PartyID: "spotify:2"}); !errors.Is(err, ErrNoDevice) {
		t.Fatalf("listen without a device: %v", err)
	}
	p.report(ctx, playingState(trackB))
	if err := p.Listen(ctx, "2", Session{TrackID: trackA, PartyID: "spotify:2", Start: time.Now().UnixMilli() - 5000}); err != nil {
		t.Fatal(err)
	}
	plays := f.sent("PUT /me/player/play")
	if len(plays) != 2 || !strings.Contains(plays[1], "device_id=mac") || !strings.Contains(plays[1], "spotify:track:"+trackA) {
		t.Fatalf("play calls = %q", plays)
	}
	p.report(ctx, playingState(trackA))
	if party := p.Activity()["party"].(map[string]string)["id"]; party != "spotify:2" {
		t.Errorf("party = %q, want the host's", party)
	}
	same := &Session{TrackID: trackA, PartyID: "spotify:2", Start: p.syncing.start}
	if err := p.Follow(ctx, "2", same); err != nil || len(f.sent("PUT /me/player/play")) != 2 {
		t.Errorf("an unchanged host restarted the track: %v", err)
	}
	if err := p.Follow(ctx, "2", &Session{TrackID: trackB, PartyID: "spotify:2", Start: time.Now().UnixMilli()}); err != nil || len(f.sent("PUT /me/player/play")) != 3 {
		t.Errorf("the host's next track was not played: %v", err)
	}
	p.report(ctx, playingState(trackB))
	p.Stop(ctx)
	if p.Host() != "" || len(f.sent("PUT /me/player/pause")) != 1 {
		t.Errorf("stop kept %q and sent %q", p.Host(), f.sent("PUT /me/player/pause"))
	}
}

func TestListenerLeavesWhenTheyChangeTracks(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := New(Config{Account: "1", Changed: func() {}, Log: slog.New(slog.DiscardHandler)})
		p.syncing = &syncing{user: "2", party: "spotify:2", track: trackA}
		p.report(t.Context(), playingState(trackB))
		time.Sleep(grace - time.Second)
		if p.Host() != "2" {
			t.Fatal("left before the grace period")
		}
		time.Sleep(2 * time.Second)
		if p.Host() != "" {
			t.Fatal("still listening after another track")
		}
		p.report(t.Context(), &playerState{})
		synctest.Wait()
	})
}

func TestPremiumAndReady(t *testing.T) {
	f := &fakeSpotify{valid: "new", product: "free"}
	p := newTestPlayer(t, f)
	if err := p.Premium(t.Context()); !errors.Is(err, ErrNotPremium) {
		t.Errorf("free account: %v", err)
	}
	if err := p.Ready(t.Context(), App{}); !errors.Is(err, ErrNoDevice) {
		t.Errorf("no app and no device: %v", err)
	}
	p.devices = []device{{ID: "tv", Type: "TV"}, {ID: "mac", Type: "Computer"}}
	if err := p.Ready(t.Context(), App{Installed: true, Running: true}); err != nil || p.activeLocked() != "mac" {
		t.Errorf("ready = %v on %q", err, p.activeLocked())
	}
}

func TestDealerReportsPlayback(t *testing.T) {
	f := &fakeSpotify{valid: "new", product: "premium", dealer: make(chan string, 2)}
	p := newTestPlayer(t, f)
	event, err := json.Marshal(map[string]any{"type": "message", "payloads": []any{map[string]any{"events": []any{
		map[string]any{"type": "PLAYER_STATE_CHANGED", "event": map[string]any{"state": playingState(trackA)}}}}}})
	if err != nil {
		t.Fatal(err)
	}
	f.dealer <- `{"type":"message","uri":"hm://pusher/v1/connections/a%2Fb"}`
	f.dealer <- string(event)
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { p.Run(ctx); close(done) }()
	deadline := time.Now().Add(5 * time.Second)
	for (p.State().TrackID != trackA || len(f.sent("PUT /me/notifications/player?connection_id=a%2Fb")) == 0) && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	if p.State().TrackID != trackA {
		t.Error("the dealer event was not applied")
	}
	if len(f.sent("PUT /me/notifications/player?connection_id=a%2Fb")) == 0 {
		t.Error("did not subscribe to player events")
	}
	cancel()
	close(f.dealer)
	<-done
	if p.Activity() != nil {
		t.Error("the status outlived the login")
	}
}

func TestPrivatePlaylistIsNotShared(t *testing.T) {
	p := New(Config{Changed: func() {}, Log: slog.New(slog.DiscardHandler)})
	for _, href := range []string{"https://evil.example/v1/playlists/1", apiRoot + "/me", apiRoot + "/playlists/1?x=1"} {
		if got := p.publicContext(t.Context(), &playContext{Type: "playlist", URI: "spotify:playlist:1", Href: href}); got != "" {
			t.Errorf("%s was shared as %q", href, got)
		}
	}
	if got := p.publicContext(t.Context(), &playContext{Type: "album", URI: "spotify:album:1"}); got != "spotify:album:1" {
		t.Errorf("album context = %q", got)
	}
}
