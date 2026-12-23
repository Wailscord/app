package app

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

type linkReviewFrame struct {
	*mainActivityView
	hidden bool
}

func (f *linkReviewFrame) layout(_ context.Context, bounds MainActivityBounds) error {
	f.hidden = !bounds.Visible
	return nil
}

func TestMainActivityExternalLink(t *testing.T) {
	for _, reason := range []string{"approve", "decline", "hidden", "expired", "close", "session", "browser error"} {
		t.Run(reason, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				checkLinkDecision(t, reason)
			})
		})
	}
}

func checkLinkDecision(t *testing.T, reason string) {
	t.Helper()
	var hosts paymentSDKHosts
	active := true
	lease := testPaymentLease(&hosts, "activity", func() bool { return active })
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	lease.cancelStartup = cancel
	view := &linkReviewFrame{}
	var opened []string
	h := &mainActivityHost{ctx: ctx, lease: lease, view: view, events: make(chan MainActivityEvent, 2),
		bounds: MainActivityBounds{Visible: reason != "hidden", Width: 1, Height: 1},
		openLink: func(_ context.Context, destination string) error {
			opened = append(opened, destination)
			if reason == "browser error" {
				return errors.New("browser unavailable")
			}
			return nil
		},
	}
	lease.main = h
	if !hosts.track(lease) || !hosts.add(lease) {
		t.Fatal("could not register activity lease")
	}
	defer lease.revoke()
	rpc := mainActivityRPC{host: h, ready: true}
	const packet = `[1,{"cmd":"OPEN_EXTERNAL_LINK","nonce":"one","args":{"url":"https://GAME.example:443/a%20b?q=2#details"}}]`
	const target = "https://game.example/a%20b?q=2#details"
	result := make(chan []activityPacket, 1)
	go func() {
		out, _ := rpc.handle(packet)
		result <- out
	}()
	synctest.Wait()
	if len(opened) > 0 {
		t.Fatal("guest navigated without consent")
	}
	if reason != "hidden" {
		event := <-h.events
		if !view.hidden || event.Type != "externalLink" || event.RequestID == "" || event.URL != target || event.Consent != nil {
			t.Fatalf("incorrect review %v", event)
		}
		switch reason {
		case "close":
			h.receive(1, `[2,{"code":1000}]`)
		case "expired":
			time.Sleep(2 * time.Minute)
		default:
			active = reason != "session"
			h.layoutMu.Lock()
			stale := h.pending.decide("other", true)
			first := h.pending.decide(event.RequestID, reason != "decline")
			replay := h.pending.decide(event.RequestID, true)
			h.layoutMu.Unlock()
			if stale == nil || first != nil || replay == nil {
				t.Fatal("decision was not bound to one request")
			}
		}
	} else if len(h.events) != 0 {
		t.Fatal("background guest opened a dialog")
	}
	out := <-result
	data := out[0][1].(map[string]any)
	if data["evt"] != nil || data["nonce"] != "one" || data["data"].(map[string]bool)["opened"] != (reason == "approve") {
		t.Fatalf("wrong SDK result %v", data)
	}
	if reason == "approve" || reason == "browser error" {
		if len(opened) != 1 || opened[0] != target || (<-h.events).Type != "resume" {
			t.Fatalf("incorrect handoff %q", opened)
		}
		second, _ := rpc.handle(packet)
		if second[0][1].(map[string]any)["data"].(map[string]bool)["opened"] || len(h.events) != 0 || len(opened) != 1 {
			t.Fatal("duplicate link ignored cooldown")
		}
	} else if len(opened) != 0 {
		t.Fatalf("browser opened despite %s", reason)
	}
}

func TestMainActivityLinkDestinations(t *testing.T) {
	for _, raw := range []string{"file:///tmp/x", "javascript:void(0)", "data:text/html,test", "steam://run/1", "//host", "https:bad", "https://user:pass@host/", "https://host:99999/", "https://host\\@other/", "https://host/\n", "https://host/?discord%5fproxy_ticket=value", "https://host/?access_token=value"} {
		if activityWebURL(raw) != "" {
			t.Errorf("unexpected destination %q", raw)
		}
	}
	if got := activityWebURL("https://café.example"); got != "https://xn--caf-dma.example/" {
		t.Fatalf("unreviewable international host %q", got)
	}
	prefix := "http://host:8080/"
	boundary := prefix + strings.Repeat("a", 8000-len(prefix)-2) + "\U00010400"
	if activityWebURL(boundary) == "" || activityWebURL(boundary+"a") != "" {
		t.Fatal("external URL limit should count UTF-16 units")
	}
	for _, raw := range []string{`{}`, `{"url":1}`, `[]`} {
		if got := (&mainActivityRPC{}).execute(mainActivityCommand{Command: "OPEN_EXTERNAL_LINK", Args: json.RawMessage(raw)}); got.(mainActivityError).Code != 4000 {
			t.Fatalf("wrong invalid payload response %v", got)
		}
	}
}
