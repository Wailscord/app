package session

import (
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"errors"
	"reflect"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/sdk/snowflake"
)

const memberInventoryFixture = `{
  "request_id":"private-request", "refresh_token":"private-token", "wait_ms_until_next_fetch":60000,
  "unranked_game_entries":[{"content":{"content_type":1,"id":"77","author_type":1,"author_id":"2",
    "extra":{"application_id":"90","game_name":"private-unranked"}}}],
  "entries":[
    {"rank":42,"content":{"content_type":2,"id":"86","author_type":1,"author_id":"3","extra":{
      "application_id":"91","media_title":"Episode","media_subtitle":"Subtitle","media_assets_large_image":"12345",
      "media_assets_large_text":"Season 1, Episode 2","url":"https://www.crunchyroll.com/watch/ABC",
      "game_name":"private-game","token":"private-provider"}}},
    {"content":{"content_type":1,"type":1,"id":"81","original_id":"70","author_type":1,"author_id":"2",
      "channel_id":"100","participants":["2","3"],"expires_at":"2080-01-02T03:04:05.678+01:00","debug":"private-debug",
      "traits":[{"type":3,"is_live":true,"token":"private-trait","duration_seconds":55},{"type":9,"trending":1},
        {"type":1,"first_time":true},{"type":2,"duration_seconds":300},{"type":5,"resurrected_last_played":"2022-01-01T00:00:00Z"},
        {"type":6,"marathon":2},{"type":8,"streak_count_days":7},{"type":55,"count":1000}],
      "extra":{"type":"played_game_extra","application_id":"90","game_name":"Game","platform":2,
        "url":"https://private.example","media_title":"private-title"}}},
    {"content":{"content_type":5,"id":"83","author_type":1,"author_id":"5","extra":{"entries":[
      {"token":"private-track","media":{"provider":1,"media_type":1,"title":"Track","external_id":"track1",
        "external_parent_id":"album1","parent_title":"Album","image_url":"https://i.scdn.co/image/abc",
        "artists":[{"name":"Music","external_id":"artist1","auth_token":"private-artist"}]}},
      {"media":{"provider":1,"media_type":2,"title":"Podcast","image_url":"https://i.scdn.co/image/abc?token=private-image"}}
    ]}}},
    {"content":{"content_type":3,"id":"82","author_type":1,"author_id":"4","traits":[{"type":4,"range":1}],
      "extra":{"application_id":"92","game_name":"Top"}}},
    {"content":{"content_type":6,"id":"85","author_type":1,"author_id":"6","traits":[{"type":12,"count":8}],
      "extra":{"media":{"provider":1,"artists":[{"name":"Music"}],"image_url":"javascript:private-image"},
        "artist":{"name":"Top Artist","external_id":"../private-id"}}}},
    {"content":{"content_type":8,"id":"84","author_type":1,"author_id":"7",
      "extra":{"application_id":"93","activity_name":"Activity","type":"private-type"}}}
  ]
}`

func serveInventory(d *candidateDoer, body string) {
	d.respond = func(r candidateRequest, _ int) (*httpx.Response, error) {
		if !strings.HasPrefix(r.path, "/content-inventory/") {
			return &httpx.Response{Status: 200, Body: []byte(`{}`)}, nil
		}
		return &httpx.Response{Status: 200, Body: []byte(body)}, nil
	}
}

func setMemberHidden(s *Session, account snowflake.ID, sessionID string, hidden bool) error {
	change := s.MemberActivityVisibility(account, sessionID, hidden)
	s.mu.Lock()
	defer s.mu.Unlock()
	return change()
}

func TestMemberActivityProjection(t *testing.T) {
	c, d, _ := newInventoryTest(t)
	serveInventory(d, memberInventoryFixture)
	c.s.bus.Subscribe("*", func(bus.Event) { t.Error("private member activity reached the bus") })
	if !c.fetchInventory() {
		t.Fatal("ranked inbox failed to load")
	}
	got := c.s.MemberActivity(1, "first")
	wantIDs := []snowflake.ID{86, 81, 83, 82, 85, 84}
	if len(got) != len(wantIDs) {
		t.Fatalf("got %d ranked cards, want six", len(got))
	}
	wire, err := json.Marshal(got)
	if err != nil {
		t.Fatal(err)
	}
	for _, forbidden := range []string{"private-", `"rank"`, `"request_id"`, `"token"`, `"refresh_token"`, `"isLive"`, `"applicationId"`} {
		if strings.Contains(string(wire), forbidden) {
			t.Fatal("card projection included unrelated fields, credentials or ranking")
		}
	}
	var roundTrip []MemberActivityEntry
	if err := jsonv2.Unmarshal(wire, &roundTrip, jsonv2.RejectUnknownMembers(true)); err != nil {
		t.Fatal(err)
	}
	for i, entry := range roundTrip {
		if entry.ID != wantIDs[i] || entry.Participants == nil || entry.Traits == nil || !c.s.CurrentMemberActivity(1, "first", &entry) {
			t.Fatalf("wrong order or unusable ranked entry at index %d", i)
		}
	}
	var fields []map[string]any
	if err := json.Unmarshal(wire, &fields); err != nil {
		t.Fatal(err)
	}
	var game map[string]any
	if err := json.Unmarshal([]byte(`{"content_type":1,"id":"81","original_id":"70","author_type":1,"author_id":"2",
		"channel_id":"100","participants":["2","3"],"expires_at":"2080-01-02T03:04:05.678+01:00",
		"traits":[{"type":3,"is_live":true},{"type":9,"trending":1},{"type":1,"first_time":true},{"type":2,"duration_seconds":300},
			{"type":5,"resurrected_last_played":"2022-01-01T00:00:00Z"},{"type":6,"marathon":2},{"type":8,"streak_count_days":7}],
		"extra":{"type":"played_game_extra","application_id":"90","game_name":"Game","platform":2}}`), &game); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(fields[1], game) || got[0].Extra.URL != "https://www.crunchyroll.com/watch/ABC" ||
		got[2].Extra.Entries[0].Media.ImageURL != "https://i.scdn.co/image/abc" || got[4].Traits[0].Count != 8 {
		t.Fatal("public card fields were lost or misnamed")
	}
	history := c.s.ActivityInventory(1, "first")
	if len(history) != 3 || history[0].ID != 77 || history[1].ID != 81 || !history[1].Live || !history[1].Trending || history[2].ID != 84 {
		t.Fatal("content_type history must include both game lists, not top games or media")
	}
	got[0].Extra.URL = "https://other.invalid"
	got[1].Participants[0] = 100
	got[1].Traits[0].IsLive = false
	got[2].Extra.Entries[0].Media.Artists[0].Name = "changed"
	got[2].Extra.Entries[1].Media.Title = "changed"
	got[3].AuthorID = 100
	got[4].Extra.Media.Artists[0].Name = "changed"
	got[5].Extra.ActivityName = "changed"
	for i := range got {
		if c.s.CurrentMemberActivity(1, "first", &got[i]) {
			t.Fatalf("modified entry %d accepted for a reply", i)
		}
	}
	if !reflect.DeepEqual(c.s.MemberActivity(1, "first"), roundTrip) || c.s.ActivityInventory(1, "first")[1].Participants[0] != 2 {
		t.Fatal("mutating a snapshot changed the private cache or history")
	}
	if len(d.requests()) != 1 {
		t.Fatal("reading or validating a card fetched the inbox again")
	}
}

func TestMemberActivityRequestAndRowIsolation(t *testing.T) {
	c, d, _ := newInventoryTest(t)
	const rows = `"entries":[
		{"content":{"content_type":1,"type":8,"id":"10","author_type":1,"author_id":"2","extra":{"application_id":"90","game_name":"Ambiguous"}}},
		{"content":{"type":8,"id":"11","author_type":1,"author_id":"2","extra":{"application_id":"91","activity_name":"Legacy"}}},
		{"content":{"content_type":8,"id":"12","author_type":1,"author_id":"2","extra":{"application_id":"92"}}},
		{"content":{"content_type":1,"id":"13","author_type":2,"author_id":"2","extra":{"application_id":"90","game_name":"Guild"}}},
		{"content":{"content_type":1,"id":"14","author_type":1,"author_id":"2","participants":["0"],"extra":{"application_id":"90","game_name":"Bad"}}},
		{"content":{"content_type":5,"id":"15","author_type":1,"author_id":"2","extra":{"entries":[]}}},
		{"content":{"content_type":6,"id":"16","author_type":1,"author_id":"2","extra":{"media":{"provider":1}}}},
		{"content":{"content_type":7,"id":"17","author_type":1,"author_id":"2","extra":{"status":"Status"}}},
		{"content":{"content_type":2,"id":"18","author_type":1,"author_id":"2","expires_at":"bad","extra":{"application_id":"93","media_title":"Expired"}}},
		{"content":{"content_type":1,"content_type":8,"id":"19","author_type":1,"author_id":"2","extra":{"application_id":"91","activity_name":"Duplicate"}}},
		null,{"content":"bad"},
		{"content":{"content_type":2,"id":"20","author_type":1,"author_id":"2","extra":{"application_id":"93","media_title":"Valid",
			"media_assets_large_image":"mp:external/abc/https/evil.example/private","url":"https://www.crunchyroll.com@evil.example/watch/private"}}}
	]}`
	for _, request := range []string{"", `"request_id":"",`, `"request_id":"  ",`, `"request_id":true,`, `"request_id":"valid",`} {
		serveInventory(d, `{`+request+rows)
		if !c.fetchInventory() {
			t.Fatal("bad inventory row or request ID affected refresh success")
		}
		history := c.s.ActivityInventory(1, "first")
		if len(history) != 2 || history[0].ID != 11 || history[1].ID != 12 {
			t.Fatal("legacy history or discriminator handling broke")
		}
		cards := c.s.MemberActivity(1, "first")
		if request != `"request_id":"valid",` {
			if cards == nil || len(cards) != 0 {
				t.Fatal("missing or malformed request ID should yield an empty array")
			}
		} else if len(cards) != 1 || cards[0].ID != 20 || cards[0].Extra.URL != "" || cards[0].Extra.MediaAssetsLargeImage != "" {
			t.Fatal("bad row or unsafe media escaped into the projected cards")
		}
	}
}

func TestMemberActivityHiddenSchedule(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, cancel := newInventoryTest(t)
		defer cancel()
		d.respond = func(_ candidateRequest, attempt int) (*httpx.Response, error) {
			switch attempt {
			case 1:
				return nil, errors.New("unavailable")
			case 2:
				return &httpx.Response{Status: 200, Body: []byte(`{"entries":[],"wait_ms_until_next_fetch":60000}`)}, nil
			default:
				return &httpx.Response{Status: 200, Body: []byte(`{"refresh_stale_inbox_after_ms":30000}`)}, nil
			}
		}
		set := func(hidden bool) {
			if err := setMemberHidden(c.s, 1, "first", hidden); err != nil {
				t.Fatal(err)
			}
			synctest.Wait()
		}
		set(true)
		c.goRun(c.watchInventory)
		synctest.Wait()
		if len(d.requests()) != 1 {
			t.Fatal("hiding before startup suppressed the initial fetch")
		}
		c.mu.Lock()
		next := c.inventoryNext
		c.mu.Unlock()
		time.Sleep(time.Until(next))
		synctest.Wait()
		if len(d.requests()) != 2 {
			t.Fatal("hiding suppressed retry before the first successful feed")
		}
		time.Sleep(20 * time.Second)
		set(false)
		time.Sleep(39 * time.Second)
		if len(d.requests()) != 2 {
			t.Fatal("unhiding bypassed the original server deadline")
		}
		set(true)
		time.Sleep(time.Hour)
		if len(d.requests()) != 2 {
			t.Fatal("hidden inventory refreshed after an empty success")
		}
		set(false)
		if len(d.requests()) != 3 {
			t.Fatal("unhiding did not resume an overdue refresh")
		}
		set(true)
		c.signalInventory(inventorySignal{stale: true})
		synctest.Wait()
		time.Sleep(time.Hour)
		if len(d.requests()) != 3 {
			t.Fatal("stale event refreshed a hidden inbox")
		}
		set(false)
		if len(d.requests()) != 4 {
			t.Fatal("unhiding lost the pending stale signal")
		}
	})
}

func TestMemberActivityReplyScopeAndReady(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, cancel := newInventoryTest(t)
		defer cancel()
		const mediaOnly = `{"request_id":"private-request","entries":[{"content":{"content_type":2,"id":"20","author_type":1,
			"author_id":"2","extra":{"application_id":"93","media_title":"Episode"},"expires_at":"EXPIRY"}}]}`
		serveInventory(d, strings.Replace(mediaOnly, "EXPIRY", time.Now().Add(time.Second).Format(time.RFC3339Nano), 1))
		var events int
		c.s.SetActivityInventoryNotifier(func() { events++ })
		c.fetchInventory()
		entries := c.s.MemberActivity(1, "first")
		if len(entries) != 1 || !c.s.CurrentMemberActivity(1, "first", &entries[0]) || c.s.CurrentMemberActivity(1, "first", nil) {
			t.Fatal("expected exactly the current card to be eligible for a reply")
		}
		for _, owner := range []struct {
			account snowflake.ID
			session string
		}{{2, "first"}, {1, "second"}, {1, ""}, {0, "first"}} {
			if len(c.s.MemberActivity(owner.account, owner.session)) != 0 || c.s.CurrentMemberActivity(owner.account, owner.session, &entries[0]) ||
				!errors.Is(setMemberHidden(c.s, owner.account, owner.session, true), ErrNotLoggedIn) {
				t.Fatal("stale or foreign caller could read, use or hide a ranked card")
			}
		}
		if setMemberHidden(c.s, 1, "first", true) != nil || c.s.CurrentMemberActivity(1, "first", &entries[0]) || len(c.s.MemberActivity(1, "first")) != 1 {
			t.Fatal("hidden cards must still be readable but cannot be sent")
		}
		if setMemberHidden(c.s, 1, "first", false) != nil || !c.s.CurrentMemberActivity(1, "first", &entries[0]) || events != 1 {
			t.Fatal("visibility change lost the card or emitted an invalidation")
		}
		time.Sleep(time.Second)
		if c.s.CurrentMemberActivity(1, "first", &entries[0]) {
			t.Fatal("expired card accepted for a reply")
		}
		if err := setMemberHidden(c.s, 1, "first", true); err != nil {
			t.Fatal(err)
		}
		if err := c.s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"session_id":"second"}`)); err != nil {
			t.Fatal(err)
		}
		c.handleReady()
		synctest.Wait()
		if events != 2 || len(c.s.MemberActivity(1, "second")) != 0 || len(c.s.MemberActivity(1, "first")) != 0 {
			t.Fatal("READY did not invalidate a feed containing only media")
		}
		serveInventory(d, memberInventoryFixture)
		c.signalInventory(inventorySignal{connected: new(true)})
		c.fetchInventory()
		cards := c.s.MemberActivity(1, "second")
		if len(cards) != 6 || !c.s.CurrentMemberActivity(1, "second", &cards[0]) {
			t.Fatal("fresh READY inherited the hidden state")
		}
		cancel()
		if c.s.CurrentMemberActivity(1, "second", &cards[0]) || len(c.s.MemberActivity(1, "second")) != 0 {
			t.Fatal("canceled login retained card access")
		}
	})
}
