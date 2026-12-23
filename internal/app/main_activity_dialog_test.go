package app

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

type dialogFrame struct {
	linkReviewFrame
	mu      sync.Mutex
	packets []string
}

func (f *dialogFrame) hasReply() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.packets) != 0
}

func (f *dialogFrame) post(_ context.Context, _ uint64, packet []byte) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.packets = append(f.packets, string(packet))
	return nil
}

func TestMainActivityDialog(t *testing.T) {
	for name, surface := range map[string]int{"app": appChannelSurface, "voice": voiceChannelSurface} {
		for _, reason := range []string{"accept", "dismiss", "alert", "hidden", "reload", "closed", "revoked", "timeout"} {
			t.Run(name+"/"+reason, func(t *testing.T) {
				synctest.Test(t, func(t *testing.T) { checkDialog(t, reason, surface) })
			})
		}
	}
	t.Run("legacy", func(t *testing.T) {
		synctest.Test(t, func(t *testing.T) { checkDialog(t, "legacy", 0) })
	})
}

func reviewGuest(t *testing.T, reason string, active *bool) (*mainActivityRPC, *dialogFrame) {
	t.Helper()
	var hosts paymentSDKHosts
	lease := testPaymentLease(&hosts, "room", func() bool { return *active })
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	lease.cancelStartup = cancel
	frame := &dialogFrame{}
	h := &mainActivityHost{ctx: ctx, lease: lease, view: frame, events: make(chan MainActivityEvent, 2),
		location: mainActivityLocation{guildID: 10, channelID: 20},
		bounds:   MainActivityBounds{Visible: reason != "hidden", Width: 1, Height: 1}}
	if reason != "legacy" {
		h.location.surface = appChannelSurface
	}
	lease.main = h
	if !hosts.track(lease) || !hosts.add(lease) {
		t.Fatal("could not register frame")
	}
	t.Cleanup(lease.revoke)
	return &mainActivityRPC{host: h, ready: true}, frame
}

func checkDialog(t *testing.T, reason string, surface int) {
	t.Helper()
	active := true
	rpc, frame := reviewGuest(t, reason, &active)
	h := rpc.host
	h.location.surface = surface
	packet := `[1,{"cmd":"SHOW_CONFIRM_MODAL","nonce":"one","args":{"type":"confirm","title":"Start round?","confirm_text":"Start"}}]`
	field := "confirmed"
	if reason == "alert" {
		packet = strings.Replace(packet, `"confirm"`, `"alert"`, 1)
		field = "acknowledged"
	}
	out, _ := rpc.handle(packet)
	if reason == "legacy" || reason == "hidden" {
		if len(out) != 1 || len(h.events) != 0 || frame.hidden {
			t.Fatal("an ineligible frame presented a dialog")
		}
		data := out[0][1].(map[string]any)["data"]
		if reason == "legacy" && data.(mainActivityError).Code != 4006 || reason == "hidden" && data.(map[string]bool)[field] {
			t.Fatalf("incorrect denial: %v", data)
		}
		return
	}
	synctest.Wait()
	if len(out) != 0 || !frame.hidden || frame.hasReply() || len(h.events) != 1 {
		t.Fatal("did not hide the guest and wait for an explicit answer")
	}
	event := <-h.events
	if event.Type != "dialog" || event.RequestID == "" || event.Dialog == nil || event.Dialog.Title != "Start round?" || event.Consent != nil || event.URL != "" {
		t.Fatalf("incorrect prompt: %+v", event)
	}
	second, _ := rpc.handle(strings.Replace(packet, "one", "two", 1))
	if len(second) != 1 || second[0][1].(map[string]any)["data"].(map[string]bool)[field] || len(h.events) != 0 {
		t.Fatal("a second prompt was approved or queued")
	}
	finishDialog(t, h, event.RequestID, reason, &active)
	synctest.Wait()
	if reason == "reload" || reason == "closed" || reason == "revoked" {
		if frame.hasReply() || h.lease.valid() {
			t.Fatal("a response survived the original document")
		}
		return
	}
	assertDialogReply(t, frame.packets, "SHOW_CONFIRM_MODAL", field, reason != "dismiss" && reason != "timeout")
	if len(h.events) != 1 || (<-h.events).Type != "resume" {
		t.Fatal("host wasn't asked to restore the frame")
	}
}

func finishDialog(t *testing.T, h *mainActivityHost, id, reason string, active *bool) {
	t.Helper()
	switch reason {
	case "reload":
		h.receive(2, "loaded")
	case "closed":
		h.receive(1, `[2,{"code":1000}]`)
	case "timeout":
		time.Sleep(2 * time.Minute)
	default:
		*active = reason != "revoked"
		h.layoutMu.Lock()
		defer h.layoutMu.Unlock()
		if h.pending.mountViewer(id) == nil || h.pending.decide("other", true) == nil || h.pending.decide(id, reason != "dismiss") != nil || h.pending.decide(id, true) == nil {
			t.Fatal("a stale or repeated decision replaced the answer")
		}
	}
}

func assertDialogReply(t *testing.T, packets []string, cmd, field string, want bool) {
	t.Helper()
	var packet []json.RawMessage
	var reply struct {
		Cmd   string
		Nonce string
		Data  map[string]bool
	}
	if len(packets) != 1 || json.Unmarshal([]byte(packets[0]), &packet) != nil || len(packet) != 2 || json.Unmarshal(packet[1], &reply) != nil {
		t.Fatalf("invalid dialog reply: %v", packets)
	}
	got, ok := reply.Data[field]
	if reply.Cmd != cmd || reply.Nonce != "one" || len(reply.Data) != 1 || !ok || got != want {
		t.Fatalf("wrong confirmation: %v", packets)
	}
}

func TestMainActivityDialogArguments(t *testing.T) {
	for key, value := range map[string]string{"type": "input", "title": "\u202eOK", "confirm_text": "\nGo", "cancel_text": "\u200b", "body": "\x00", "url": "https://example.com"} {
		args := map[string]string{"type": "confirm", "title": "Start round?", "confirm_text": "Start"}
		args[key] = value
		raw, _ := json.Marshal(args)
		if _, ok := parseActivityDialog(mainActivityCommand{Args: raw}); ok {
			t.Errorf("unexpectedly accepted %q", key)
		}
	}
	for key, maxUnits := range map[string]int{"title": 100, "body": 1000, "confirm_text": 32, "cancel_text": 32} {
		args := map[string]string{"type": "confirm", "title": "Start?", "body": "One\nTwo", "confirm_text": "Start"}
		args[key] = strings.Repeat("\U00010400", maxUnits/2)
		raw, _ := json.Marshal(args)
		if _, ok := parseActivityDialog(mainActivityCommand{Args: raw}); !ok {
			t.Errorf("rejected a valid %q", key)
		}
		args[key] += "x"
		raw, _ = json.Marshal(args)
		if _, ok := parseActivityDialog(mainActivityCommand{Args: raw}); ok {
			t.Errorf("accepted overlong %q", key)
		}
	}
}
