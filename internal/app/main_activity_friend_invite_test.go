package app

import (
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

const friendInvitePacket = `[1,{"cmd":"INVITE_USER_EMBEDDED","args":{"user_id":"2","content":"Next round? @everyone"},"nonce":"invite"}]`

func TestMainActivityFriendInviteProtocol(t *testing.T) {
	r := identityRPC(t)
	h := r.host
	deny := func(packet string, want int) {
		t.Helper()
		out, closeFrame := r.handle(packet)
		if closeFrame || len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != want || h.pending != nil {
			t.Fatalf("expected %d before review, got %v", want, out)
		}
	}
	deny(friendInvitePacket, 4006)
	r.scopes = []string{"identify", activityInviteScope}
	for _, args := range []string{`{}`, `{"user_id":2}`, `{"user_id":"0"}`, `{"user_id":"02"}`, `{"user_id":"2","user_id":"3"}`,
		`{"user_id":"2","channel_id":"9"}`, `{"user_id":"2","content":"x\u202ey"}`, `{"user_id":"2","content":true}`,
		`{"user_id":"2","content":"` + strings.Repeat("𐐀", 512) + `x"}`} {
		deny(`[1,{"cmd":"INVITE_USER_EMBEDDED","args":`+args+`,"nonce":"invite"}]`, 4000)
	}
	deny(strings.Replace(friendInvitePacket, "Next round? @everyone", strings.Repeat("𐐀", 512), 1), 4002)
	r.scopes = []string{"identify", "dm_channels.messages.write"}
	deny(friendInvitePacket, 4002)
	h.location = mainActivityLocation{channelID: 20, guildID: 10, surface: appChannelSurface}
	deny(friendInvitePacket, 5006)
	h.location = mainActivityLocation{}
	deny(friendInvitePacket, 5006)
	h.location = mainActivityLocation{channelID: 21, guildID: 10, instanceID: "gc:21:1"}
	deny(friendInvitePacket, 4006)
	applyIdentity(t, r, "CHANNEL_CREATE", `{"id":"22","type":1,"recipients":[{"id":"2"}]}`)
	h.location = mainActivityLocation{channelID: 22, instanceID: "pc:22:1"}
	deny(friendInvitePacket, 4005)
	r.expires = time.Now()
	deny(friendInvitePacket, 4009)
	query := func(scope string) bool {
		q, _, err := activityOAuthQuery(json.RawMessage(`{"client_id":"42","scope":["identify","`+scope+`"]}`), 42, 0)
		return err == nil && q.Get("scope") == "identify "+scope
	}
	if !query(activityInviteScope) || query("dm_channels.messages.write") {
		t.Fatal("an invitation must not request general DM access")
	}
}

const friendInviteReady = `{"user":{"id":"1"},"session_id":"here","users":[{"id":"3"},{"id":"4"}],
	"relationships":[{"id":"2","type":1,"user":{"id":"2","username":"Player"}}],
	"guilds":[{"id":"10","owner_id":"1","channels":[{"id":"20","type":0,"guild_id":"10"}]}],
	"private_channels":[{"id":"21","type":3,"recipient_ids":["3","4"]}]}`

func TestMainActivityFriendInvite(t *testing.T) {
	for _, reason := range []string{"server", "group", "cancel", "expired", "blocked", "bot", "removed", "room lost", "roster", "during invite",
		"during DM", "wrong DM", "cached conflict", "revoked", "wrong target", "wrong group", "stale session", "lost ack"} {
		t.Run(reason, func(t *testing.T) {
			session := channelActivityRPC(t).host.session
			if err := session.State().Apply("READY", json.RawMessage(friendInviteReady)); err != nil {
				t.Fatal(err)
			}
			synctest.Test(t, func(t *testing.T) {
				active := true
				r, view := reviewGuest(t, "legacy", &active)
				h := r.host
				h.session, h.sessionID, h.account, h.app.ID = session, "here", 1, 42
				h.location.instanceID = "gc:20:3"
				if reason == "group" || reason == "roster" || reason == "wrong group" {
					h.location = mainActivityLocation{channelID: 21, instanceID: "pc:21:3"}
				}
				r.user.ID, r.scopes, r.expires = 1, []string{"identify", activityInviteScope}, time.Now().Add(time.Minute)
				checkFriendInvite(t, r, view, &active, reason)
			})
		})
	}
}

func checkFriendInvite(t *testing.T, r *mainActivityRPC, view *dialogFrame, active *bool, reason string) {
	t.Helper()
	h := r.host
	packet, prefix := friendInvitePacket, "Next round? @everyone"
	if reason == "group" {
		packet = strings.Replace(packet, `,"content":"Next round? @everyone"`, "", 1)
		prefix = ""
	}
	calls := installFriendTransport(t, r, active, reason)
	out, _ := r.handle(packet)
	synctest.Wait()
	if len(out) != 0 || !view.hidden || len(h.events) != 1 || *calls != 0 || view.hasReply() {
		t.Fatalf("invitation did not wait for trusted approval: %v", out)
	}
	e := <-h.events
	if e.Type != "friendInvite" || e.UserID != "2" || e.Message != prefix || e.RequestID == "" {
		t.Fatalf("incorrect preview: %+v", e)
	}
	if next, _ := r.handle(friendInvitePacket); len(next) != 1 || next[0][1].(map[string]any)["data"].(mainActivityError).Code != 4002 {
		t.Fatal("queued a second prompt")
	}
	switch reason {
	case "blocked":
		applyIdentity(t, r, "RELATIONSHIP_UPDATE", `{"id":"2","type":2}`)
	case "removed":
		applyIdentity(t, r, "RELATIONSHIP_REMOVE", `{"id":"2"}`)
	case "bot":
		applyIdentity(t, r, "RELATIONSHIP_UPDATE", `{"id":"2","type":1,"user":{"id":"2","bot":true}}`)
	case "room lost":
		applyIdentity(t, r, "CHANNEL_DELETE", `{"id":"20","guild_id":"10"}`)
	case "roster":
		applyIdentity(t, r, "CHANNEL_UPDATE", `{"id":"21","type":3,"recipient_ids":["3"]}`)
	case "stale session":
		applyIdentity(t, r, "READY", strings.Replace(friendInviteReady, "here", "elsewhere", 1))
	case "cached conflict":
		applyIdentity(t, r, "CHANNEL_CREATE", `{"id":"88","type":1,"recipient_ids":["4"]}`)
	}
	if reason == "expired" {
		time.Sleep(time.Minute)
	} else {
		h.layoutMu.Lock()
		bad := h.pending.decide("stale", true) == nil || h.pending.decide(e.RequestID, reason != "cancel") != nil || h.pending.decide(e.RequestID, true) == nil
		h.layoutMu.Unlock()
		if bad {
			t.Fatal("approval was not one-shot")
		}
	}
	synctest.Wait()
	want := 0
	switch reason {
	case "server", "group", "lost ack":
		want = 3
	case "during DM", "wrong DM", "cached conflict":
		want = 2
	case "during invite", "revoked", "wrong target", "wrong group":
		want = 1
	}
	if *calls != want || h.pending != nil {
		t.Fatalf("got %d POSTs, want %d", *calls, want)
	}
	if reason == "revoked" {
		if view.hasReply() || h.lease.valid() {
			t.Fatal("response delivered to a revoked document")
		}
		return
	}
	data, event := `{"code":1000,"message":"Failed to invite user."}`, `"ERROR"`
	if reason == "server" || reason == "group" {
		data, event = "null", "null"
	}
	if len(view.packets) != 1 || view.packets[0] != `[1,{"cmd":"INVITE_USER_EMBEDDED","data":`+data+`,"evt":`+event+`,"nonce":"invite"}]` {
		t.Fatalf("unexpected result or private details in reply: %v", view.packets)
	}
}

func installFriendTransport(t *testing.T, r *mainActivityRPC, active *bool, reason string) *int {
	t.Helper()
	calls := 0
	h := r.host
	h.rest = rest.New(mainActivityDoer(func(req *httpx.Request) (*httpx.Response, error) {
		calls++
		body, err := io.ReadAll(req.Body)
		if err != nil || req.Method != "POST" {
			t.Error("invalid invitation request")
		}
		var response string
		switch calls {
		case 1:
			if req.Path != "/channels/"+h.location.channelID.String()+"/invites" || string(body) != `{"target_type":2,"target_application_id":"42"}` {
				t.Errorf("unexpected invitation %s: %s", req.Path, body)
			}
			response = `{"code":"private-code","guild_id":"10","channel":{"id":"20"},"target_type":2,"target_application":{"id":"42"}}`
			if h.location.guildID == 0 {
				response = `{"code":"private-code","type":1,"channel":{"id":"21","type":3},"target_type":2,"target_application":{"id":"42"}}`
			}
			switch reason {
			case "during invite":
				applyIdentity(t, r, "RELATIONSHIP_REMOVE", `{"id":"2"}`)
			case "revoked":
				*active = false
			case "wrong target":
				response = strings.Replace(response, `"42"`, `"43"`, 1)
			case "wrong group":
				response = strings.Replace(response, `"type":3`, `"type":1`, 1)
			}
		case 2:
			if req.Path != "/users/@me/channels" || string(body) != `{"recipients":["2"]}` {
				t.Errorf("wrong DM: %s %s", req.Path, body)
			}
			response = `{"id":"88","type":1,"recipients":[{"id":"2"}]}`
			if reason == "during DM" {
				applyIdentity(t, r, "CHANNEL_DELETE", `{"id":"20","guild_id":"10"}`)
			} else if reason == "wrong DM" {
				response = strings.Replace(response, `"2"`, `"3"`, 1)
			}
		case 3:
			var message struct {
				Content, Nonce string
				Mentions       rest.AllowedMentions `json:"allowed_mentions"`
			}
			want := "https://discord.gg/private-code"
			if reason != "group" {
				want = "Next round? @everyone\n" + want
			}
			if req.Path != "/channels/88/messages" || json.Unmarshal(body, &message) != nil || message.Nonce == "" ||
				message.Content != want || message.Mentions.Parse == nil || len(message.Mentions.Parse) != 0 ||
				len(message.Mentions.Users) != 0 || len(message.Mentions.Roles) != 0 || message.Mentions.RepliedUser {
				t.Errorf("wrong message: %s %s", req.Path, body)
			}
			if reason == "lost ack" {
				message.Nonce = "mismatched"
			}
			response = fmt.Sprintf(`{"id":"90","channel_id":"88","author":{"id":"1"},"nonce":%q}`, message.Nonce)
		default:
			t.Error("unexpected retry")
		}
		return &httpx.Response{Status: 200, Body: []byte(response)}, nil
	}))
	b := &bus.Bus{}
	t.Cleanup(b.Subscribe(rest.TraceTopic, func(bus.Event) { t.Error("private invite leaked into tracing") }))
	h.rest.SetBus(b)
	return &calls
}
