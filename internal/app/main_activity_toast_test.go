package app

import (
	"encoding/json"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

func toastGuest(t *testing.T) *mainActivityRPC {
	t.Helper()
	var hosts paymentSDKHosts
	lease := testPaymentLease(&hosts, "room", func() bool { return true })
	h := &mainActivityHost{ctx: t.Context(), lease: lease, view: &dialogFrame{}, toasts: make(chan MainActivityToast, toastBurst),
		location: mainActivityLocation{surface: appChannelSurface, guildID: 10, channelID: 20}, bounds: MainActivityBounds{Visible: true}}
	lease.main = h
	if !hosts.add(lease) {
		t.Fatal("could not register frame")
	}
	t.Cleanup(lease.revoke)
	return &mainActivityRPC{host: h, ready: true}
}

func sendToast(t *testing.T, rpc *mainActivityRPC, kind, message string) bool {
	t.Helper()
	args, _ := json.Marshal(MainActivityToast{Type: kind, Message: message})
	packets, closed := rpc.handle(`[1,{"cmd":"SHOW_TOAST","nonce":"one","args":` + string(args) + `}]`)
	if closed || len(packets) != 1 {
		t.Fatalf("unexpected dispatch: %v", packets)
	}
	reply := packets[0][1].(map[string]any)
	result, ok := reply["data"].(map[string]bool)
	shown, present := result["shown"]
	if !ok || !present || len(result) != 1 || reply["evt"] != nil || reply["nonce"] != "one" {
		t.Fatalf("unexpected reply: %v", reply)
	}
	return shown
}

func TestMainActivityToastRate(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		rpc := toastGuest(t)
		for _, kind := range []string{"message", "success", "failure"} {
			if !sendToast(t, rpc, kind, kind) {
				t.Fatalf("lost %s notification", kind)
			}
		}
		for _, kind := range []string{"message", "success", "failure"} {
			if got := <-rpc.host.toasts; got.Type != kind || got.Message != kind {
				t.Fatalf("incorrect order or content: %+v", got)
			}
		}
		rpc.logout()
		check := func(after time.Duration, want bool) {
			t.Helper()
			time.Sleep(after)
			if sendToast(t, rpc, "message", "Hi") != want {
				t.Fatalf("wrong budget after %v", after)
			}
			if want {
				<-rpc.host.toasts
			}
		}
		check(0, false)
		check(1999*time.Millisecond, false)
		check(501*time.Millisecond, true)
		check(0, false)
		check(1500*time.Millisecond, true)
		check(6*time.Second, true)
		check(0, true)
		check(0, true)
		check(0, false)
	})
}

func TestMainActivityToastVisibility(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		rpc := toastGuest(t)
		h := rpc.host
		h.bounds.Visible = false
		if sendToast(t, rpc, "success", "Hidden") {
			t.Fatal("hidden frame showed a toast")
		}
		h.bounds.Visible = true
		for range 3 {
			if !sendToast(t, rpc, "message", strings.Repeat("\U00010400", 100)) {
				t.Fatal("valid 200-unit notice refused")
			}
		}
		time.Sleep(6 * time.Second)
		if sendToast(t, rpc, "failure", "Overflow") {
			t.Fatal("unread notifications exceeded the queue bound")
		}
		if h.beginDecision(h.ctx, MainActivityEvent{Type: "authorize", Consent: &MainActivityConsent{ID: "consent"}}) == nil || len(h.toasts) != 0 || sendToast(t, rpc, "message", "Press Allow") {
			t.Fatal("guest notifications survived or covered an approval prompt")
		}
		h.pending = nil
		h.bounds.Visible = true
		h.lease.revoke()
		if sendToast(t, rpc, "success", "Revoked") || len(h.toasts) != 0 {
			t.Fatal("a revoked guest could still show notifications")
		}
	})
}

func TestMainActivityVoiceNoticeLifetime(t *testing.T) {
	rpc := toastGuest(t)
	h := rpc.host
	h.location.surface = voiceChannelSurface
	if !sendToast(t, rpc, "message", "Next round") {
		t.Fatal("visible channel app could not announce a round")
	}
	if err := h.applyLayout(t.Context(), MainActivityBounds{}); err != nil || len(h.toasts) != 0 || sendToast(t, rpc, "message", "Hidden") {
		t.Fatal("grid retained a queued notice or accepted another", err)
	}
	h.claimed = make(chan struct{})
	if err := h.applyLayout(t.Context(), MainActivityBounds{Width: 1, Height: 1, Visible: true}); err != nil || !sendToast(t, rpc, "success", "Returned") {
		t.Fatal("returning to the same call did not restore notices", err)
	}
	if got := <-h.toasts; got.Message != "Returned" || got.Type != "success" {
		t.Fatalf("stale notice: %+v", got)
	}
	h.lease.revoke()
	if sendToast(t, rpc, "message", "Old call") {
		t.Fatal("a revoked call could notify its replacement")
	}
}

func TestMainActivityToastArguments(t *testing.T) {
	rpc := toastGuest(t)
	valid := `{"type":"message","message":"Ready"}`
	for _, args := range []string{
		`{"type":"warning","message":"Stop"}`, `{"type":"message","message":"\u202eOK"}`,
		`{"type":"success","message":"\u200b"}`, `{"type":"message","message":"","icon":"app"}`,
		`{"type":"failure","message":"Open","url":"https://example.com"}`, `{"type":"success","message":true}`,
		`{"type":"failure","message":"` + strings.Repeat("\U00010400", 100) + `a"}`, `null`,
	} {
		if result, ok := rpc.execute(mainActivityCommand{Command: "SHOW_TOAST", Args: json.RawMessage(args)}).(mainActivityError); !ok || result.Code != 4000 {
			t.Errorf("invalid notification accepted: %s", args)
		}
	}
	cmd := mainActivityCommand{Command: "SHOW_TOAST", Event: "READY", Args: json.RawMessage(valid)}
	if rpc.execute(cmd).(mainActivityError).Code != 4000 {
		t.Fatal("accepted event selector")
	}
	cmd.Event = ""
	rpc.host.location.surface = 0
	if rpc.execute(cmd).(mainActivityError).Code != 4006 || len(rpc.host.toasts) != 0 {
		t.Fatal("an ordinary activity could present a toast")
	}
}
