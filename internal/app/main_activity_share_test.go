package app

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

const sharePacket = `[1,{"cmd":"SHARE_LINK","nonce":"share","args":{"message":"See https://example.org/news @everyone","link_id":"1-123","custom_id":"room/17 &x+~*"}}]`
const shareURL = "https://discord.com/activities/42?link_id=1-123&referrer_id=1&custom_id=room%2F17+%26x%2B%7E*&channel_id=20"
const shareMessage = "See `https://example.org/news` @everyone\n\n-# Shared from [Orbit](" + shareURL + ")"

func TestMainActivitySharePreview(t *testing.T) {
	h := &mainActivityHost{app: mainActivityApplication{ID: 42, Name: "Orbit"}, account: 1}
	const quest = "https://discord.com/quests/123"
	for _, loc := range []mainActivityLocation{{}, {channelID: 25}, {channelID: 25, guildID: 10}} {
		h.location = loc
		e, ok := h.sharePreview(mainActivityCommand{Args: json.RawMessage(`{"message":"` + quest + `"}`)})
		if !ok || e.URL != "https://discord.com/activities/42?referrer_id=1" || e.Message != quest {
			t.Fatalf("leaked a room ID or changed the Quest URL: %+v", e)
		}
	}
	text := activityShareMessage("[open](https://discord.com.evil.invalid/quests/1) www.example.org", "Orbit](//wrong)", "link")
	if !strings.Contains(text, "`https://discord.com.evil.invalid/quests/1`") || !strings.Contains(text, "`www.example.org`") ||
		strings.Contains(text, "[open](") || !strings.HasSuffix(text, `-# Shared from [Orbit\](//wrong)](link)`) {
		t.Fatalf("guest link could replace the activity attribution: %q", text)
	}
	for _, args := range []string{
		`{}`, `{"message":null}`, `{"message":""}`, `{"message":"ok","channel_id":"5"}`, `{"message":"ok","referrer_id":"5"}`,
		`{"message":"ok","application_id":"6"}`, `{"message":"ok","link_id":"2-10"}`, `{"message":"ok","link_id":"0-1&x=3"}`,
		`{"message":"ok","custom_id":"\u202e"}`, `{"message":"a\u202eb"}`, `{"message":"a","message":"b"}`,
		`{"message":"` + strings.Repeat("𐐀", 501) + `"}`, `{"message":"ok","custom_id":"` + strings.Repeat("b", 65) + `"}`,
	} {
		if _, ok := h.sharePreview(mainActivityCommand{Args: json.RawMessage(args)}); ok {
			t.Fatalf("accepted invalid link request %.60s", args)
		}
	}
}

func TestMainActivityShare(t *testing.T) {
	for _, reason := range []string{"anonymous", "not embedded", "hidden", "copy", "cancel", "sent", "both", "limit", "mismatch", "permission lost", "revoked", "reload", "expired"} {
		t.Run(reason, func(t *testing.T) {
			session := channelActivityRPC(t).host.session
			if err := session.State().Apply("READY", json.RawMessage(`{"user":{"id":"1"},"session_id":"here","guilds":[{"id":"10","owner_id":"1","channels":[
				{"id":"21","type":0},{"id":"22","type":2},{"id":"23","type":0},{"id":"24","type":0},{"id":"25","type":0},{"id":"26","type":0}]}]}`)); err != nil {
				t.Fatal(err)
			}
			synctest.Test(t, func(t *testing.T) {
				active := true
				r, view := reviewGuest(t, reason, &active)
				r.host.session, r.host.account, r.host.sessionID = session, 1, "here"
				r.host.app = mainActivityApplication{ID: 42, Name: "Orbit", Surfaces: []int{1}}
				r.user.ID, r.scopes, r.expires = 1, []string{"identify"}, time.Now().Add(time.Minute)
				checkShare(t, r, view, &active, reason)
			})
		})
	}
}

func checkShare(t *testing.T, r *mainActivityRPC, view *dialogFrame, active *bool, reason string) {
	t.Helper()
	h := r.host
	if reason == "anonymous" {
		r.scopes = nil
	} else if reason == "not embedded" {
		h.app.Surfaces = nil
	}
	out, _ := r.handle(sharePacket)
	synctest.Wait()
	if reason == "anonymous" || reason == "not embedded" || reason == "hidden" {
		want := 4002
		if reason == "anonymous" {
			want = 4009
		}
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != want || len(h.events) != 0 {
			t.Fatal("an ineligible frame could review a link")
		}
		return
	}
	if len(out) != 0 || !view.hidden || len(h.events) != 1 || view.hasReply() {
		t.Fatal("guest did not wait for trusted review")
	}
	e := <-h.events
	if e.Type != "shareLink" || e.RequestID == "" || e.URL != shareURL || e.Message != shareMessage {
		t.Fatalf("wrong local preview: %+v", e)
	}
	if next, _ := r.handle(sharePacket); len(next) != 1 || next[0][1].(map[string]any)["data"].(mainActivityError).Code != 4002 {
		t.Fatal("overlapping link review")
	}
	calls := installShareTransport(t, h, active, reason)
	finishShare(t, h, e.RequestID, reason)
	synctest.Wait()
	if h.sendShare(t.Context(), e.RequestID, 21, state.GameInviteAudience{GuildID: 10}, "") == nil || h.pending != nil {
		t.Fatal("stale share review survived")
	}
	if reason == "reload" || reason == "revoked" {
		if view.hasReply() || h.lease.valid() {
			t.Fatal("a replacement document received the result")
		}
		return
	}
	copied := reason == "copy" || reason == "both"
	sent := reason == "sent" || reason == "both" || reason == "limit"
	want := 0
	if sent || reason == "mismatch" {
		want = 1
	}
	if reason == "limit" {
		want = 5
	}
	data := fmt.Sprintf(`{"didCopyLink":%t,"didSendMessage":%t,"success":%t}`, copied, sent, copied || sent)
	if *calls != want || len(view.packets) != 1 || view.packets[0] != `[1,{"cmd":"SHARE_LINK","data":`+data+`,"evt":null,"nonce":"share"}]` {
		t.Fatalf("guest received more than the verified outcome or message repeated: calls=%d, reply=%v", *calls, view.packets)
	}
}

func installShareTransport(t *testing.T, h *mainActivityHost, active *bool, reason string) *int {
	t.Helper()
	calls := 0
	h.rest = rest.New(mainActivityDoer(func(req *httpx.Request) (*httpx.Response, error) {
		calls++
		var body struct {
			Content string `json:"content"`
			Nonce   string `json:"nonce"`
			Allowed struct {
				Parse []string `json:"parse"`
			} `json:"allowed_mentions"`
		}
		channel := 20 + calls
		if req.Method != "POST" || req.Path != fmt.Sprintf("/channels/%d/messages", channel) || json.NewDecoder(req.Body).Decode(&body) != nil ||
			body.Content != shareMessage || body.Nonce == "" || body.Allowed.Parse == nil || len(body.Allowed.Parse) != 0 {
			t.Fatal("mismatched share payload or unsafe mentions")
		}
		if reason == "revoked" {
			*active = false
		}
		if reason == "mismatch" {
			channel++
		}
		return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"id":"55","channel_id":"%d","author":{"id":"1"},"nonce":%q}`, channel, body.Nonce)}, nil
	}))
	b := &bus.Bus{}
	t.Cleanup(b.Subscribe(rest.TraceTopic, func(bus.Event) { t.Error("private share leaked to tracing") }))
	h.rest.SetBus(b)
	return &calls
}

func finishShare(t *testing.T, h *mainActivityHost, id, reason string) {
	t.Helper()
	audience := state.GameInviteAudience{GuildID: 10}
	canceled, cancel := context.WithCancel(t.Context())
	cancel()
	if h.sendShare(canceled, id, 21, audience, "") == nil || h.sendShare(t.Context(), "stale", 21, audience, "") == nil ||
		h.sendShare(t.Context(), id, 21, state.GameInviteAudience{GuildID: 11}, "") == nil ||
		h.sendShare(t.Context(), id, 21, audience, "unexpected note") == nil {
		t.Fatal("stale approval or changed audience")
	}
	switch reason {
	case "expired":
		time.Sleep(time.Minute)
		return
	case "reload":
		h.receive(2, "loaded")
		return
	case "limit":
		for channel := snowflake.ID(21); channel <= 26; channel++ {
			audience.Type = 0
			if channel == 22 {
				audience.Type = 2
			}
			if err := h.sendShare(t.Context(), id, channel, audience, ""); (err != nil) != (channel == 26) {
				t.Fatalf("wrong recipient limit for %s: %v", channel, err)
			}
		}
	case "permission lost", "revoked", "mismatch", "sent", "both":
		if reason == "permission lost" {
			if err := h.session.State().Apply("CHANNEL_DELETE", json.RawMessage(`{"id":"21","guild_id":"10"}`)); err != nil {
				t.Fatal(err)
			}
		}
		if err := h.sendShare(t.Context(), id, 21, audience, ""); (err == nil) != (reason == "sent" || reason == "both") {
			t.Fatalf("unexpected delivery: %v", err)
		}
		if reason == "revoked" {
			return
		}
		if h.sendShare(t.Context(), id, 21, audience, "") == nil {
			t.Fatal("duplicate recipient accepted")
		}
	}
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	if err := h.pending.decide(id, reason == "copy" || reason == "both"); err != nil {
		t.Fatal(err)
	}
}
