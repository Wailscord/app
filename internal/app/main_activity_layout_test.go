package app

import (
	"context"
	"encoding/json"
	"net/url"
	"strings"
	"testing"
	"time"
)

type pipFrame struct {
	dialogFrame
	bounds MainActivityBounds
}

func (f *pipFrame) layout(_ context.Context, b MainActivityBounds) error {
	f.bounds = b
	return nil
}

func pipGuest(t *testing.T) (*mainActivityRPC, *pipFrame) {
	t.Helper()
	r := identityRPC(t)
	h := r.host
	view := &pipFrame{}
	h.view = view
	h.claimed = make(chan struct{})
	h.layoutChanged = make(chan struct{}, 1)
	h.events = make(chan MainActivityEvent, 1)
	return r, view
}

func TestMainActivityAudioState(t *testing.T) {
	r, view := pipGuest(t)
	h := r.host
	if !r.receive("audible", nil) || len(h.events) != 0 {
		t.Fatal("legacy frame exposed an audio control")
	}
	h.location.shimV2 = true
	for _, state := range []string{"audible", "silent"} {
		if !r.receive(state, nil) || len(h.events) != 1 || (<-h.events).Type != state || len(view.packets) != 0 {
			t.Fatal("activity audio crossed the SDK boundary")
		}
	}
	if err := h.applyLayout(t.Context(), MainActivityBounds{Width: 1, Height: 1, Visible: true, Muted: true}); err != nil || !view.bounds.Muted || !view.bounds.Visible {
		t.Fatal("muting the application changed its layout or lost mute")
	}
}

func TestMainActivityPIPTransitions(t *testing.T) {
	r, view := pipGuest(t)
	h := r.host
	if !h.notify("ready") {
		t.Fatal("could not register the joined room")
	}
	if room := (<-h.events).Room; room == nil || room.InstanceID != h.location.instanceID || room.ChannelID != h.location.channelID || room.GuildID != h.location.guildID {
		t.Fatal("the renderer did not receive the confirmed location")
	}
	r.logout()
	const subscribe = `[1,{"cmd":"SUBSCRIBE","evt":"EVENT","nonce":"sub"}]`
	for _, name := range []string{activityPIPEvent, activityLayoutEvent, frameLayoutEvent} {
		r.handle(strings.Replace(subscribe, "EVENT", name, 1))
	}
	floating := MainActivityBounds{Left: .7, Top: .6, Width: .3, Height: .3, Visible: true, PiP: true}
	if err := h.applyLayout(t.Context(), floating); err != nil || !view.bounds.passive || !view.bounds.Visible {
		t.Fatalf("default preview must not accept input: %v", err)
	}
	if len(h.layoutChanged) != 1 {
		t.Fatal("floating layout was not signaled")
	}
	<-h.layoutChanged
	if !r.sendLayoutUpdates() || len(view.packets) != 3 || !strings.Contains(view.packets[0], `"is_pip_mode":true`) ||
		!strings.Contains(view.packets[1], activityLayoutEvent) || !strings.Contains(view.packets[2], frameLayoutEvent) ||
		!strings.Contains(view.packets[1], `"layout_mode":1`) || !strings.Contains(view.packets[2], `"layout_mode":1`) {
		t.Fatalf("incorrect PiP events: %v", view.packets)
	}
	if !r.receive("expand", nil) || len(h.events) != 1 || (<-h.events).Type != "expand" {
		t.Fatal("passive double click did not request the trusted return action")
	}
	if h.beginDecision(t.Context(), MainActivityEvent{Type: "purchase"}) != nil {
		t.Fatal("background activity opened checkout over a conversation")
	}
	out, _ := r.handle(strings.Replace(subscribe, "EVENT", activityLayoutEvent, 1))
	if len(out) != 2 || out[1][1].(map[string]any)["data"].(map[string]int)["layout_mode"] != 1 {
		t.Fatal("late layout subscription received focused state")
	}
	r.handle(strings.NewReplacer("EVENT", frameLayoutEvent, "SUBSCRIBE", "UNSUBSCRIBE").Replace(subscribe))
	if err := h.applyLayout(t.Context(), MainActivityBounds{PiP: true}); err != nil || len(h.layoutChanged) != 0 || view.bounds.Visible {
		t.Fatal("a covering modal changed mode or failed to hide the preview")
	}
	if !r.receive("expand", nil) || len(h.events) != 0 {
		t.Fatal("covered PiP took focus")
	}
	if err := h.applyLayout(t.Context(), MainActivityBounds{Width: 1, Height: 1, Visible: true}); err != nil || view.bounds.passive || !r.sendLayoutUpdates() {
		t.Fatal("failed to return to the focused player")
	}
	if len(view.packets) != 5 || !strings.Contains(view.packets[3], `"is_pip_mode":false`) || !strings.Contains(view.packets[4], `"layout_mode":0`) {
		t.Fatalf("stale or duplicate events after restore: %v", view.packets)
	}
	if !r.receive("expand", nil) || len(h.events) != 0 {
		t.Fatal("late expand escaped PiP")
	}
}

func TestMainActivityStandalonePIP(t *testing.T) {
	r, view := pipGuest(t)
	h := r.host
	h.location = mainActivityLocation{}
	h.frameID = "standalone"
	h.query = url.Values{"surface": {"0"}, "instance_id": {"example-cl-instance"}}
	r.ready = false
	floating := MainActivityBounds{Left: .7, Top: .6, Width: .3, Height: .3, Visible: true, PiP: true}
	if h.applyLayout(t.Context(), floating) == nil || view.bounds.Visible {
		t.Fatal("standalone frame floated before its handshake")
	}
	timer := time.NewTimer(time.Minute)
	defer timer.Stop()
	if !r.receive(`[0,{"v":1,"frame_id":"standalone","client_id":"42"}]`, timer) || len(h.events) != 1 {
		t.Fatal("missing SDK handshake")
	}
	if event := <-h.events; event.Type != "ready" || event.Room != nil {
		t.Fatalf("standalone READY supplied a room: %+v", event)
	}
	r.handle(`[1,{"cmd":"SUBSCRIBE","evt":"FRAME_LAYOUT_MODE_UPDATE","nonce":"layout"}]`)
	if err := h.applyLayout(t.Context(), floating); err != nil || !view.bounds.passive || !view.bounds.Visible || !r.sendLayoutUpdates() ||
		len(view.packets) != 2 || !strings.Contains(view.packets[1], `"layout_mode":1`) {
		t.Fatalf("standalone preview: %v %v", err, view.packets)
	}
	if h.location.joined() || h.beginDecision(t.Context(), MainActivityEvent{Type: "purchase"}) != nil {
		t.Fatal("floating granted a room or let the guest open checkout over chat")
	}
	cmd := mainActivityCommand{Command: "SET_CONFIG", Args: json.RawMessage(`{"use_interactive_pip":true}`)}
	if r.execute(cmd).(mainActivityError).Code != 4002 || !view.bounds.passive {
		t.Fatal("a frame inherited joined-activity controls")
	}
	if err := h.applyLayout(t.Context(), MainActivityBounds{PiP: true}); err != nil || !r.receive("expand", timer) || len(h.events) != 0 {
		t.Fatal("covered frame took focus")
	}
	if err := h.applyLayout(t.Context(), floating); err != nil || !r.receive("expand", timer) || len(h.events) != 1 || (<-h.events).Type != "expand" {
		t.Fatal("visible standalone preview did not request focus")
	}
	if err := h.applyLayout(t.Context(), MainActivityBounds{Width: 1, Height: 1, Visible: true}); err != nil || view.bounds.passive ||
		!r.sendLayoutUpdates() || len(view.packets) != 3 || !strings.Contains(view.packets[2], `"layout_mode":0`) {
		t.Fatal("standalone frame failed to return to the focused layout")
	}
}

func TestMainActivitySourcePIPAfterHello(t *testing.T) {
	r, view := pipGuest(t)
	h := r.host
	h.location = mainActivityLocation{}
	h.source.channelID, h.source.guildID = 123, 10
	h.frameID = "standalone"
	h.query = url.Values{"surface": {"0"}, "instance_id": {"example-cl-instance"}, "discord_proxy_ticket": {"private"}}
	r.ready, r.loaded = false, false
	timer := time.NewTimer(time.Minute)
	defer timer.Stop()
	floating := MainActivityBounds{Width: .25, Height: .25, Visible: true, PiP: true}
	if !r.receive("loaded", timer) || h.query != nil || len(view.packets) != 1 || strings.Contains(view.packets[0], "channel_id") {
		t.Fatal("expected a one-shot, source-free HELLO")
	}
	if h.applyLayout(t.Context(), floating) == nil {
		t.Fatal("document load floated the game before SDK READY")
	}
	if !r.receive(`[0,{"v":1,"frame_id":"standalone","client_id":"42"}]`, timer) || len(h.events) != 1 || (<-h.events).Room != nil {
		t.Fatal("guild source must stay standalone through SDK READY")
	}
	if err := h.applyLayout(t.Context(), floating); err != nil || !view.bounds.passive || !view.bounds.Visible {
		t.Fatalf("consuming HELLO prevented standalone PiP: %v", err)
	}
}

func TestMainActivityPIPConfiguration(t *testing.T) {
	r, view := pipGuest(t)
	h := r.host
	config := func(args string) any {
		return r.execute(mainActivityCommand{Command: "SET_CONFIG", Args: json.RawMessage(args)})
	}
	const enable = `{"use_interactive_pip":true}`
	for _, args := range []string{`{}`, `null`, `{"use_interactive_pip":null}`, `{"use_interactive_pip":1}`,
		`{"use_interactive_pip":"true"}`, `{"use_interactive_pip":true,"channel_id":"20"}`} {
		if config(args).(mainActivityError).Code != 4000 {
			t.Fatalf("invalid configuration accepted: %s", args)
		}
	}
	floating := MainActivityBounds{Width: .25, Height: .25, Visible: true, PiP: true}
	joined := h.location
	for _, location := range []mainActivityLocation{{}, {surface: appChannelSurface, guildID: 10, channelID: 20},
		{surface: voiceChannelSurface, guildID: 10, channelID: 20}, {channelID: 20}} {
		h.location = location
		if !h.notify("ready") || (<-h.events).Room != nil {
			t.Fatal("unjoined frame registered as a room")
		}
		if h.applyLayout(t.Context(), floating) == nil || config(enable).(mainActivityError).Code != 4002 || view.bounds.Visible {
			t.Fatal("unjoined frame entered PiP")
		}
	}
	h.location = joined
	if !h.notify("ready") || (<-h.events).Room == nil {
		t.Fatal("missing joined room")
	}
	if !config(enable).(map[string]bool)["use_interactive_pip"] || h.pipMode() || (<-h.events).Type != "interactivePip" {
		t.Fatal("config must change input preference only")
	}
	if err := h.applyLayout(t.Context(), floating); err != nil || view.bounds.passive || !view.bounds.Visible {
		t.Fatalf("interactive mode not applied: %v", err)
	}
	if !r.receive("expand", nil) || len(h.events) != 0 {
		t.Fatal("interactive PiP took focus")
	}
	h.events = make(chan MainActivityEvent, 4)
	if config(`{"use_interactive_pip":false}`).(map[string]bool)["use_interactive_pip"] || !view.bounds.passive {
		t.Fatal("live preview retained input after disabling interactivity")
	}
	config(enable)
	r.expires = time.Now().Add(-time.Minute)
	if !r.receive(`[1,{"cmd":"SET_CONFIG","args":{"use_interactive_pip":true},"nonce":"late"}]`, nil) || !view.bounds.passive ||
		len(view.packets) != 1 || !strings.Contains(view.packets[0], `"code":4009`) {
		t.Fatal("expired grant retained or enabled interactive PiP")
	}
}

func TestMainActivityPopOut(t *testing.T) {
	r, view := pipGuest(t)
	h := r.host
	out := MainActivityBounds{Width: 1, Height: 1, Visible: true, PopOut: true}
	joined := h.location
	h.location = mainActivityLocation{}
	if h.applyLayout(t.Context(), out) == nil || view.bounds.PopOut {
		t.Fatal("an activity without a room left the main window")
	}
	h.location = joined
	if err := h.applyLayout(t.Context(), out); err != nil || !view.bounds.PopOut {
		t.Fatalf("shared activity did not pop out: %+v, %v", view.bounds, err)
	}
	h.location.surface = appChannelSurface
	if err := h.applyLayout(t.Context(), out); err != nil || !view.bounds.PopOut || !view.bounds.Visible {
		t.Fatalf("app channel did not pop out: %+v, %v", view.bounds, err)
	}
	if h.beginDecision(t.Context(), MainActivityEvent{Type: "purchase", RequestID: "1"}) == nil || view.bounds.Visible || !view.bounds.PopOut {
		t.Fatal("a review must hide the guest in its own window")
	}
	if !r.receive("popin", nil) || len(h.events) != 1 || (<-h.events).Type != "popIn" || h.bounds.PopOut {
		t.Fatal("closing the window did not return the app")
	}
}
