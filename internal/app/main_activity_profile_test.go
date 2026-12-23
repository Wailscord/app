package app

import (
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

const openProfile = `[1,{"cmd":"OPEN_USER_PROFILE","nonce":"one","args":{"user_id":"18446744073709551615"}}]`

func TestMainActivityProfileArguments(t *testing.T) {
	active := true
	rpc, frame := reviewGuest(t, "", &active)
	for _, args := range []string{`null`, `{}`, `{"user_id":12}`, `{"user_id":"0"}`, `{"user_id":"01"}`,
		`{"user_id":"18446744073709551616"}`, `{"user_id":"1","guild_id":"2"}`, `{"user_id":"1"},"evt":"READY"`} {
		packet := `[1,{"cmd":"OPEN_USER_PROFILE","nonce":"one","args":` + args + `}]`
		out, _ := rpc.handle(packet)
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4000 || frame.hidden || len(rpc.host.events) != 0 {
			t.Fatalf("did not reject %s before presentation", args)
		}
	}
	rpc.host.location.surface = 0
	out, _ := rpc.handle(openProfile)
	if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4006 || frame.hidden {
		t.Fatal("an ordinary activity requested a user profile")
	}
}

const openPopout = `[1,{"cmd":"OPEN_USER_POPOUT","nonce":"one","args":{"user_id":"18446744073709551615","x":0.5,"y":65535}}]`

func TestMainActivityPopoutArguments(t *testing.T) {
	active := true
	rpc, frame := reviewGuest(t, "", &active)
	for _, args := range []string{`null`, `{}`, `{"x":0,"y":0}`, `{"user_id":1,"x":0,"y":0}`,
		`{"user_id":"01","x":0,"y":0}`, `{"user_id":"0","x":0,"y":0}`, `{"user_id":"18446744073709551616","x":1,"y":2}`,
		`{"user_id":"1","y":0}`, `{"user_id":"1","x":0,"y":null}`, `{"user_id":"1","x":"0","y":2}`,
		`{"user_id":"1","x":-0.1,"y":0}`, `{"user_id":"1","x":0,"y":65536}`, `{"user_id":"1","x":1e999,"y":0}`,
		`{"user_id":"1","x":0,"x":2,"y":0}`, `{"user_id":"1","x":0,"y":0,"guild_id":"2"}`, `{"user_id":"1","x":0,"y":0},"evt":"READY"`} {
		out, _ := rpc.handle(`[1,{"cmd":"OPEN_USER_POPOUT","nonce":"one","args":` + args + `}]`)
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4000 || frame.hidden || len(rpc.host.events) != 0 {
			t.Fatalf("unsafe popout request reached the UI: %s", args)
		}
	}
	for _, location := range []mainActivityLocation{{}, {channelID: 2, guildID: 3}, {surface: appChannelSurface, guildID: 3}} {
		rpc.host.location = location
		out, _ := rpc.handle(openPopout)
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4006 || frame.hidden {
			t.Fatal("an unassigned frame could request a member card")
		}
	}
}

func TestMainActivityGameProfileTarget(t *testing.T) {
	active := true
	rpc, frame := reviewGuest(t, "", &active)
	for _, args := range []string{`null`, `{}`, `{"game_id":12}`, `{"application_id":"0"}`, `{"game_id":"01"}`,
		`{"user_id":"12"}`, `{"game_id":"1","application_id":"1"}`, `{"game_id":"1","url":"game"}`,
		`{"application_id":"18446744073709551616"}`, `{"game_id":"12"},"evt":"READY"`} {
		out, _ := rpc.handle(`[1,{"cmd":"OPEN_GAME_PROFILE","nonce":"one","args":` + args + `}]`)
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4000 || frame.hidden || len(rpc.host.events) != 0 {
			t.Fatalf("invalid game request: %s", args)
		}
	}
	rpc.host.location.surface = 0
	out, _ := rpc.handle(openGameProfile)
	if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4006 || frame.hidden {
		t.Fatal("an ordinary activity requested a game profile")
	}
}

const openGameProfile = `[1,{"cmd":"OPEN_GAME_PROFILE","nonce":"one","args":{"game_id":"18446744073709551615"}}]`

func refuseViewer(t *testing.T, rpc *mainActivityRPC, packet string) {
	t.Helper()
	out, _ := rpc.handle(strings.Replace(packet, "one", "two", 1))
	if len(out) != 1 || out[0][1].(map[string]any)["data"].(map[string]bool)["opened"] || len(rpc.host.events) != 0 {
		t.Fatal("a hidden, busy or cooling-down frame queued a viewer")
	}
}

func TestMainActivityViewer(t *testing.T) {
	for _, cmd := range []string{"OPEN_USER_PROFILE", "OPEN_USER_POPOUT", "OPEN_GAME_PROFILE", "OPEN_MEDIA_VIEWER"} {
		for _, reason := range []string{"open", "immediate close", "dismiss", "timeout", "reload", "closed", "revoked", "closed after mount"} {
			for name, surface := range map[string]int{"app": appChannelSurface, "voice": voiceChannelSurface} {
				t.Run(name+"/"+cmd+"/"+reason, func(t *testing.T) {
					synctest.Test(t, func(t *testing.T) { checkViewer(t, cmd, reason, surface) })
				})
			}
		}
	}
}

func checkViewer(t *testing.T, cmd, reason string, surface int) {
	t.Helper()
	active := true
	rpc, frame := reviewGuest(t, "hidden", &active)
	h := rpc.host
	h.location.surface = surface
	packet, kind := openProfile, "profile"
	const target = "18446744073709551615"
	user, game, application := target, "", ""
	if cmd == "OPEN_MEDIA_VIEWER" {
		packet, kind, user = openMedia, "media", ""
	} else if cmd == "OPEN_USER_POPOUT" {
		packet = openPopout
	} else if cmd == "OPEN_GAME_PROFILE" {
		packet, kind, user, game = openGameProfile, "gameProfile", "", target
		if reason == "open" {
			packet = strings.Replace(packet, "game_id", "application_id", 1)
			game, application = "", target
		}
	}
	refuseViewer(t, rpc, packet)
	h.bounds.Visible = true
	out, _ := rpc.handle(packet)
	synctest.Wait()
	if len(out) != 0 || !frame.hidden || frame.hasReply() || len(h.events) != 1 {
		t.Fatal("viewer request did not wait for trusted UI with the guest hidden")
	}
	event := <-h.events
	id := event.RequestID
	if cmd == "OPEN_MEDIA_VIEWER" {
		if event.Media == nil || event.Media.StartingIndex != 1 || len(event.Media.Items) != 2 || event.Media.Items[1].Type != "video" {
			t.Fatal("the requested gallery did not reach the reviewer")
		}
	} else if event.Media != nil {
		t.Fatal("a profile included unrequested media")
	}
	if cmd == "OPEN_USER_POPOUT" {
		if event.Popout == nil || *event.Popout != (MainActivityPoint{X: .5, Y: 65535}) {
			t.Fatalf("wrong popout origin: %v", event.Popout)
		}
	} else if event.Popout != nil {
		t.Fatal("a full profile was converted to a popout")
	}
	if event.Type != kind || id == "" || event.UserID != user || event.GameID != game || event.ApplicationID != application || event.Dialog != nil || event.Consent != nil {
		t.Fatalf("wrong viewer review: %+v", event)
	}
	refuseViewer(t, rpc, packet)
	h.layoutMu.Lock()
	stale := h.pending.mountViewer("other")
	approval := h.pending.decide(id, true)
	h.layoutMu.Unlock()
	if stale == nil || approval == nil {
		t.Fatal("another prompt could acknowledge a viewer mount")
	}
	opened := reason == "open" || reason == "immediate close" || reason == "closed after mount"
	switch reason {
	case "reload", "closed", "timeout":
		finishDialog(t, h, id, reason, &active)
	case "dismiss", "revoked":
		active = reason != "revoked"
		dismissViewer(t, h, id)
	default:
		mountAndClose(t, h, frame, id, cmd, reason)
	}
	synctest.Wait()
	if reason == "closed" || reason == "reload" || reason == "revoked" || reason == "closed after mount" {
		if h.lease.valid() || h.pending != nil || !opened && frame.hasReply() {
			t.Fatal("the request survived its document")
		}
		return
	}
	assertDialogReply(t, frame.packets, cmd, "opened", opened)
	if h.pending != nil || len(h.events) != 1 || (<-h.events).Type != "resume" {
		t.Fatal("viewer close did not release the frame")
	}
	h.bounds.Visible = true
	if !opened || cmd == "OPEN_GAME_PROFILE" && reason == "immediate close" {
		time.Sleep(time.Second - time.Nanosecond)
		refuseViewer(t, rpc, packet)
		time.Sleep(time.Nanosecond)
	}
	out, _ = rpc.handle(packet)
	synctest.Wait()
	if len(out) != 0 || len(h.events) != 1 || (<-h.events).RequestID == id || h.pending.mountViewer(id) == nil {
		t.Fatal("the next eligible request was blocked or reused the first request ID")
	}
	h.lease.revoke()
}

func mountAndClose(t *testing.T, h *mainActivityHost, frame *dialogFrame, id, cmd, reason string) {
	t.Helper()
	h.layoutMu.Lock()
	if h.pending.mountViewer(id) != nil || h.pending.mountViewer(id) == nil {
		t.Fatal("mount acknowledgment was not single use")
	}
	if reason == "immediate close" {
		if h.pending.decide(id, false) != nil || h.pending.decide(id, false) == nil || h.pending.mountViewer(id) == nil {
			t.Fatal("immediate dismissal was lost or replayed")
		}
		h.layoutMu.Unlock()
		return
	}
	h.layoutMu.Unlock()
	synctest.Wait()
	time.Sleep(3 * time.Minute)
	assertDialogReply(t, frame.packets, cmd, "opened", true)
	if h.pending == nil || !frame.hidden || len(h.events) != 0 {
		t.Fatal("the review timeout uncovered a mounted viewer")
	}
	if reason == "closed after mount" {
		h.lease.revoke()
	} else {
		dismissViewer(t, h, id)
	}
}

func dismissViewer(t *testing.T, h *mainActivityHost, id string) {
	t.Helper()
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	if h.pending.decide(id, false) != nil {
		t.Fatal("viewer dismissal refused")
	}
}
