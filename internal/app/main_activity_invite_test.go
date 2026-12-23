package app

import (
	"context"
	"encoding/json"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

func TestMainActivityInviteProtocol(t *testing.T) {
	r := channelActivityRPC(t)
	cmd := mainActivityCommand{Command: "OPEN_INVITE_DIALOG"}
	deny := func(code int) {
		t.Helper()
		if result, ok := r.execute(cmd).(mainActivityError); !ok || result.Code != code || r.host.pending != nil {
			t.Fatalf("expected error %d, got %+v", code, result)
		}
	}
	deny(4009)
	r.scopes, r.expires = []string{"identify"}, time.Now().Add(time.Hour)
	cmd.Args = json.RawMessage(`{"channel_id":"20"}`)
	deny(4000)
	cmd.Args, cmd.Event = nil, "READY"
	deny(4000)
	cmd.Event = ""
	deny(4002)
	r.host.bounds.Visible = true
	r.host.location.guildID = 0
	deny(4003)
	r.host.location.surface = appChannelSurface
	deny(5006)
	r.host.location = mainActivityLocation{}
	deny(5006)
	r.host.location = mainActivityLocation{guildID: 10, channelID: 21, instanceID: "gc:21:1"}
	deny(4006)
	r.expires = time.Now()
	deny(4009)
}

func TestMainActivityRoomInvite(t *testing.T) {
	for _, reason := range []string{"generate", "cancel", "permission lost", "during request", "expired", "reload"} {
		t.Run(reason, func(t *testing.T) {
			room := channelActivityRPC(t).host
			synctest.Test(t, func(t *testing.T) { checkRoomInvite(t, room, reason) })
		})
	}
}

func checkRoomInvite(t *testing.T, room *mainActivityHost, reason string) {
	t.Helper()
	active := true
	r, view := reviewGuest(t, "legacy", &active)
	h := r.host
	h.app, h.account, h.sessionID, h.session, h.location = room.app, room.account, room.sessionID, room.session, room.location
	r.user.ID, r.scopes, r.expires = h.account, []string{"identify"}, time.Now().Add(time.Minute)
	calls := 0
	h.rest = rest.New(mainActivityDoer(func(req *httpx.Request) (*httpx.Response, error) {
		calls++
		if req.Path != "/channels/20/invites" {
			t.Fatalf("unexpected invite route %s", req.Path)
		}
		if reason == "during request" {
			active = false
		}
		return &httpx.Response{Status: 200, Body: []byte(`{"code":"room","guild_id":"10","channel":{"id":"20"},"target_type":2,"target_application":{"id":"42"}}`)}, nil
	}))
	const packet = `[1,{"cmd":"OPEN_INVITE_DIALOG","nonce":"invite"}]`
	out, _ := r.handle(packet)
	synctest.Wait()
	if len(out) != 1 || out[0][1].(map[string]any)["data"] != nil || !view.hidden || calls != 0 || len(h.events) != 1 {
		t.Fatalf("expected a void reply and local review without a POST: %v", out)
	}
	event := <-h.events
	if event.Type != "activityInvite" || event.RequestID == "" {
		t.Fatalf("wrong invitation: %+v", event)
	}
	if _, failed := r.execute(mainActivityCommand{Command: "OPEN_INVITE_DIALOG"}).(mainActivityError); !failed {
		t.Fatal("competing invitation accepted")
	}
	id := event.RequestID
	if _, err := h.createInvite(t.Context(), "stale", rest.ActivityInviteOptions{}); err == nil {
		t.Fatal("stale invite dialog could create a link")
	}
	if err := h.withInvite(t.Context(), id, true, func(context.Context, *mainActivityInvite) error {
		t.Fatal("room review could send a party message")
		return nil
	}); err == nil {
		t.Fatal("wrong prompt type accepted")
	}
	finishRoomInvite(t, h, id, reason)
	synctest.Wait()
	want := 0
	if reason == "generate" || reason == "during request" {
		want = 1
	}
	if _, err := h.createInvite(t.Context(), id, rest.ActivityInviteOptions{}); err == nil || calls != want || len(view.packets) != 0 || h.pending != nil {
		t.Fatalf("invite approval was replayed, leaked to the guest or left open, calls=%d", calls)
	}
}

func finishRoomInvite(t *testing.T, h *mainActivityHost, id, reason string) {
	t.Helper()
	switch reason {
	case "expired":
		time.Sleep(time.Minute)
		return
	case "reload":
		h.receive(2, "loaded")
		return
	case "permission lost":
		if err := h.session.State().Apply("CHANNEL_DELETE", json.RawMessage(`{"id":"20","guild_id":"10"}`)); err != nil {
			t.Fatal(err)
		}
	}
	if reason != "cancel" {
		code, err := h.createInvite(t.Context(), id, rest.ActivityInviteOptions{MaxAge: 86400})
		if reason == "generate" && (code != "room" || err != nil) || reason != "generate" && (code != "" || err == nil) {
			t.Fatalf("unexpected invite response %q, %v", code, err)
		}
	}
	if reason == "during request" {
		synctest.Wait()
		if h.ctx.Err() == nil || h.pending != nil {
			t.Fatal("late invite response did not retire the revoked document")
		}
		return
	}
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	if h.pending.decide(id, true) == nil || h.pending.decide(id, false) != nil {
		t.Fatal("room invitation accepted as a generic consent")
	}
}
