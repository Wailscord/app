package session

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"reflect"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/sdk/snowflake"
)

const inventoryFixture = `{
	"refresh_token":"private+cursor",
	"wait_ms_until_next_fetch":60000,
	"entries":[
		{"content":{"type":8,"id":"11","author_type":1,"author_id":"3","extra":{"application_id":"81"},"traits":[{"type":9,"trending":2}]}},
		{"content":{"type":1,"id":"10","author_type":1,"author_id":"2","extra":{"application_id":"80"}}}
	],
	"unranked_game_entries":[
		{"content":{"type":1,"id":"10","author_type":1,"author_id":"2","participants":["4","5"],
			"extra":{"application_id":"80","token":"secret"},"traits":[{"type":3,"is_live":true},{"type":9,"trending":1}],
			"expires_at":"2030-01-02T03:04:05.678+01:00","text":"not public"},"rank":12},
		{"content":{"type":1,"id":"12","author_type":2,"author_id":"2","extra":{"application_id":"80"}}},
		{"content":{"type":2,"id":"13","author_type":1,"author_id":"2","extra":{"application_id":"80"}}},
		{"content":{"type":1,"id":"14","author_type":1,"author_id":"2","extra":{"application_id":"0"}}},
		{"content":{"type":8,"id":"15","author_type":1,"author_id":"2","extra":{"application_id":"80"},"participants":["bad"]}},
		{"content":{"type":1,"id":"16","author_type":1,"author_id":"2","extra":{"application_id":"80"},"expires_at":"bad"}},
		{"content":{"type":1,"id":"17","author_type":1,"author_id":"0","extra":{"application_id":"80"}}},
		{"content":{"type":1,"id":"18446744073709551616","author_type":1,"author_id":"2","extra":{"application_id":"80"}}},
		{"content":"unexpected"},null
	]
}`

func newInventoryTest(t *testing.T) (*startupCandidates, *candidateDoer, context.CancelFunc) {
	t.Helper()
	c, d, cancel := newCandidateTest(t, `{"user":{"id":"1"},"session_id":"first"}`)
	c.sessionID = "first"
	c.s.userID, c.s.conn = c.uid, gateway.New(gateway.Options{})
	c.s.ready.Store(true)
	c.s.rest.SetBus(c.s.bus)
	candidateRuns.Store(c.s, c)
	t.Cleanup(func() { candidateRuns.Delete(c.s) })
	d.respond = func(r candidateRequest, _ int) (*httpx.Response, error) {
		if !strings.HasPrefix(r.path, "/content-inventory/") {
			return &httpx.Response{Status: 200, Body: []byte(`{}`)}, nil
		}
		return &httpx.Response{Status: 200, Body: []byte(inventoryFixture)}, nil
	}
	return c, d, cancel
}

func TestActivityInventoryProjection(t *testing.T) {
	c, d, _ := newInventoryTest(t)
	if !c.fetchInventory() {
		t.Fatal("an unrelated or malformed content row invalidated the inbox")
	}
	entries := c.s.ActivityInventory(1, "first")
	want := []ActivityInventoryEntry{
		{ID: 10, AuthorID: 2, ApplicationID: 80, Participants: []snowflake.ID{4, 5}, Live: true, Trending: true,
			ExpiresAt: time.Date(2030, 1, 2, 2, 4, 5, 678000000, time.UTC).UnixMilli()},
		{ID: 11, AuthorID: 3, ApplicationID: 81, Participants: []snowflake.ID{}},
		{ID: 10, AuthorID: 2, ApplicationID: 80, Participants: []snowflake.ID{}},
	}
	if !reflect.DeepEqual(entries, want) {
		t.Fatalf("game projection = %+v, want %+v", entries, want)
	}
	wire, err := json.Marshal(entries[0])
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if err := json.Unmarshal(wire, &fields); err != nil {
		t.Fatal(err)
	}
	expected := map[string]any{
		"id": "10", "applicationId": "80", "authorId": "2", "participants": []any{"4", "5"},
		"live": true, "trending": true, "expiresAt": float64(want[0].ExpiresAt),
	}
	if !reflect.DeepEqual(fields, expected) {
		t.Fatalf("desktop inventory fields = %s, want only %v", wire, expected)
	}
	entries[0].AuthorID = 999
	entries[0].Participants[0] = 999
	if got := c.s.ActivityInventory(1, "first"); !reflect.DeepEqual(got, want) {
		t.Fatalf("snapshot mutation reached startup feed: %+v", got)
	}
	if requests := d.requests(); len(requests) != 1 {
		t.Fatalf("reading snapshots made more requests: %+v", requests)
	}
}

func TestActivityInventoryOwner(t *testing.T) {
	c, _, cancel := newInventoryTest(t)
	c.fetchInventory()
	if len(c.s.ActivityInventory(1, "first")) == 0 {
		t.Fatal("current owner cannot read the feed")
	}
	for _, tc := range []struct {
		account snowflake.ID
		session string
	}{{0, "first"}, {1, ""}, {2, "first"}, {1, "second"}} {
		if got := c.s.ActivityInventory(tc.account, tc.session); len(got) != 0 {
			t.Fatalf("inventory for %+v = %+v", tc, got)
		}
	}
	c.s.userID = "2"
	if len(c.s.ActivityInventory(1, "first")) != 0 || len(c.s.ActivityInventory(2, "first")) != 0 {
		t.Fatal("a replacement account inherited the previous inbox")
	}
	c.s.userID = "1"
	cancel()
	if len(c.s.ActivityInventory(1, "first")) != 0 {
		t.Fatal("cancelled login retained inventory access before cleanup")
	}
}

func TestActivityInventoryLateResponse(t *testing.T) {
	for _, change := range []string{"ready", "logout", "account"} {
		t.Run(change, func(t *testing.T) {
			c, _, cancel := newInventoryTest(t)
			started, release, result := make(chan struct{}), make(chan struct{}), make(chan bool, 1)
			c.do = func(context.Context, *httpx.Request) (*httpx.Response, error) {
				close(started)
				<-release
				return &httpx.Response{Status: 200, Body: []byte(inventoryFixture)}, nil
			}
			var events int
			c.s.SetActivityInventoryNotifier(func() { events++ })
			go func() { result <- c.fetchInventory() }()
			<-started
			switch change {
			case "ready":
				if err := c.s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"session_id":"second"}`)); err != nil {
					t.Fatal(err)
				}
				c.handleReady()
			case "logout":
				cancel()
			case "account":
				c.s.mu.Lock()
				c.s.userID = "2"
				c.s.mu.Unlock()
				candidateRuns.Store(c.s, &startupCandidates{s: c.s, ctx: t.Context(), uid: "2", sessionID: "second"})
			}
			close(release)
			if <-result || events != 0 || c.inventoryToken != nil || len(c.inventoryEntries) != 0 {
				t.Fatal("previous request populated a stale feed, refresh token or notification")
			}
		})
	}
}

func TestActivityInventoryReadyResetsCursor(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, cancel := newInventoryTest(t)
		c.goRun(c.watchInventory)
		synctest.Wait()
		if len(c.s.ActivityInventory(1, "first")) == 0 {
			t.Fatal("first READY did not load inventory")
		}
		if err := c.s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"session_id":"second"}`)); err != nil {
			t.Fatal(err)
		}
		c.handleReady()
		if len(c.s.ActivityInventory(1, "first")) != 0 || len(c.s.ActivityInventory(1, "second")) != 0 {
			t.Fatal("old rows survived a new READY")
		}
		c.signalInventory(inventorySignal{connected: new(true)})
		synctest.Wait()
		var paths []string
		for _, r := range d.requests() {
			if strings.HasPrefix(r.path, "/content-inventory/") {
				paths = append(paths, r.path)
			}
		}
		const firstPage = "/content-inventory/users/@me?for_game_profile=false&feature=inbox"
		if !reflect.DeepEqual(paths, []string{firstPage, firstPage}) || len(c.s.ActivityInventory(1, "second")) == 0 {
			t.Fatalf("new READY inherited inventory timing or cursor: %v", paths)
		}
		cancel()
		synctest.Wait()
	})
}

func TestActivityInventoryPrivateUpdatesAndFailure(t *testing.T) {
	c, d, _ := newInventoryTest(t)
	var logs bytes.Buffer
	c.s.log = slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	c.s.bus.Subscribe("*", func(e bus.Event) { t.Errorf("inventory reached public bus topic %s", e.Topic) })
	var counts []int
	c.s.SetActivityInventoryNotifier(func() { counts = append(counts, len(c.s.ActivityInventory(1, "first"))) })
	c.fetchInventory()
	d.respond = func(r candidateRequest, attempt int) (*httpx.Response, error) {
		if !strings.Contains(r.path, "refresh_token=private%2Bcursor&") {
			t.Error("refresh lost the server cursor")
		}
		switch attempt {
		case 2:
			return nil, errors.New(r.path)
		case 3:
			return &httpx.Response{Status: 200, Body: []byte(`null`)}, nil
		default:
			return &httpx.Response{Status: 200, Body: []byte(`{"wait_ms_until_next_fetch":"invalid"}`)}, nil
		}
	}
	for failure := 1; failure <= 5; failure++ {
		if c.fetchInventory() {
			t.Fatalf("failure %d replaced the current feed", failure)
		}
		if failure < 5 && (len(c.s.ActivityInventory(1, "first")) == 0 || !c.inventoryNext.After(time.Now())) {
			t.Fatalf("failure %d dropped the current feed or did not back off", failure)
		}
	}
	if !reflect.DeepEqual(counts, []int{3, 0}) || c.inventoryToken != nil {
		t.Fatalf("notification snapshots = %v; want populated then cleared on exhaustion", counts)
	}
	if strings.Contains(logs.String(), "refresh_token") || strings.Contains(logs.String(), "private") {
		t.Fatal("refresh credentials appeared in inventory logs")
	}
}

func TestActivityInventoryMissingInterval(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, cancel := newInventoryTest(t)
		d.respond = func(_ candidateRequest, attempt int) (*httpx.Response, error) {
			if attempt > 1 {
				return &httpx.Response{Status: 200, Body: []byte(`{"wait_ms_until_next_fetch":86400000}`)}, nil
			}
			return &httpx.Response{Status: 200, Body: []byte(`{"entries":[]}`)}, nil
		}
		c.goRun(c.watchInventory)
		synctest.Wait()
		time.Sleep(time.Hour)
		if len(d.requests()) != 1 {
			t.Fatal("missing poll interval caused unsolicited inventory refreshes")
		}
		c.signalInventory(inventorySignal{stale: true})
		synctest.Wait()
		if len(d.requests()) != 2 {
			t.Fatal("an inbox-stale event did not wake the feed")
		}
		cancel()
		synctest.Wait()
	})
}
