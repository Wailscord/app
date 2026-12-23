package app

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

const purchasePacket = `[1,{"cmd":"START_PURCHASE","nonce":"one","args":{"sku_id":"9"}}]`

func purchaseGuest(t *testing.T, active *bool) (*mainActivityRPC, *dialogFrame) {
	t.Helper()
	r, frame := reviewGuest(t, "legacy", active)
	r.host.account, r.host.app.ID = 1, 42
	r.user.ID, r.scopes, r.expires = 1, []string{"identify"}, time.Now().Add(time.Hour)
	return r, frame
}

func denyPurchase(t *testing.T, r *mainActivityRPC, packet string, code int) {
	t.Helper()
	out, closeFrame := r.handle(packet)
	if len(out) != 1 || closeFrame || out[0][1].(map[string]any)["data"].(mainActivityError).Code != code || len(r.host.events) != 0 {
		t.Fatalf("%s: expected denial %d without a prompt, got %v", packet, code, out)
	}
}

func TestMainActivityPurchaseArguments(t *testing.T) {
	active := true
	r, frame := purchaseGuest(t, &active)
	for _, args := range []string{`null`, `{}`, `[]`, `{"sku_id":9}`, `{"sku_id":"0"}`, `{"sku_id":"09"}`, `{"sku_id":"18446744073709551616"}`,
		`{"sku_id":"9","sku_id":"2"}`, `{"sku_id":"9","pid":null}`, `{"sku_id":"9","pid":-1}`, `{"sku_id":"9","pid":"1"}`,
		`{"sku_id":"9","application_id":"42"}`, `{"sku_id":"9","test_mode":true}`, `{"sku_id":"9","payment_source_id":"2"}`,
		`{"sku_id":"9","guild_id":"10"}`, `{"sku_id":"9"},"evt":"READY"`} {
		denyPurchase(t, r, strings.Replace(purchasePacket, `{"sku_id":"9"}`, args, 1), 4000)
	}
	r.host.bounds.Visible = false
	denyPurchase(t, r, purchasePacket, 4002)
	r.host.bounds.Visible = true
	r.scopes = nil
	denyPurchase(t, r, purchasePacket, 4009)
	r.scopes, r.user.ID = []string{"identify"}, 2
	denyPurchase(t, r, purchasePacket, 4009)
	r.user.ID, r.expires = 1, time.Now()
	denyPurchase(t, r, purchasePacket, 4009)
	if frame.hidden {
		t.Fatal("an ineligible purchase covered the activity")
	}
}

func startPurchaseReview(t *testing.T, r *mainActivityRPC, frame *dialogFrame) string {
	t.Helper()
	h := r.host
	out, closed := r.handle(strings.Replace(purchasePacket, `"sku_id"`, `"pid":0,"sku_id"`, 1))
	synctest.Wait()
	if closed || len(out) != 0 || !frame.hidden || frame.hasReply() || len(h.events) != 1 {
		t.Fatal("purchase didn't wait for trusted review with the guest hidden")
	}
	e := <-h.events
	if e.Type != "purchase" || e.RequestID == "" || e.ApplicationID != "42" || e.SKUID != "9" || e.TestMode != (h.location.testOrigin != "") {
		t.Fatalf("wrong trusted review: %+v", e)
	}
	denyPurchase(t, r, purchasePacket, 4002)
	if next, _ := r.handle(`[1,{"cmd":"GET_CONTEXT","nonce":"other"}]`); len(next) != 1 || next[0][1].(map[string]any)["evt"] != nil {
		t.Fatal("review blocked unrelated RPC")
	}
	if h.pending.decide(e.RequestID, true) == nil || h.purchase(t.Context(), "other", "check", nil) == nil ||
		h.purchase(t.Context(), "other", "subscription", nil) == nil || h.purchase(t.Context(), e.RequestID, "failed", []snowflake.ID{7}) == nil {
		t.Fatal("accepted generic approval, a stale prompt or an unrelated receipt")
	}
	return e.RequestID
}

func assertPurchaseReply(t *testing.T, h *mainActivityHost, frame *dialogFrame, id, want string) {
	t.Helper()
	synctest.Wait()
	if h.pending != nil || h.purchase(t.Context(), id, "check", nil) == nil || h.purchase(t.Context(), id, "canceled", nil) == nil {
		t.Fatal("completed purchase remained usable")
	}
	if want == "" {
		if frame.hasReply() || h.lease.valid() {
			t.Fatal("revoked activity received a purchase result")
		}
		return
	}
	if len(h.events) != 1 || (<-h.events).Type != "resume" || len(frame.packets) != 1 {
		t.Fatalf("expected one resume and one reply, got %v", frame.packets)
	}
	var packet []json.RawMessage
	var reply struct {
		Cmd, Nonce string
		Evt, Data  json.RawMessage
	}
	if json.Unmarshal([]byte(frame.packets[0]), &packet) != nil || len(packet) != 2 || string(packet[0]) != "1" || json.Unmarshal(packet[1], &reply) != nil {
		t.Fatalf("invalid purchase reply: %v", frame.packets)
	}
	event := "null"
	if strings.HasPrefix(want, `{"code":`) {
		event = `"ERROR"`
	}
	if reply.Cmd != "START_PURCHASE" || reply.Nonce != "one" || string(reply.Evt) != event || string(reply.Data) != want || strings.Contains(frame.packets[0], "private") {
		t.Fatalf("expected %s, got %v", want, frame.packets)
	}
}

const (
	purchaseCancelReply = `{"code":5008,"message":"Purchase was canceled by the user."}`
	purchaseErrorReply  = `{"code":5009,"message":"Purchase error."}`
	purchaseDeniedReply = `{"code":4009,"message":"Activity authorization required."}`
)

func TestMainActivityPurchaseReview(t *testing.T) {
	for _, tc := range []struct{ action, want string }{
		{"canceled", purchaseCancelReply}, {"failed", purchaseErrorReply}, {"purchased", "[]"}, {"subscription", "null"},
		{"dismiss", purchaseCancelReply}, {"timeout", purchaseCancelReply}, {"expiry", purchaseDeniedReply}, {"closed", ""}, {"reload", ""},
	} {
		t.Run(tc.action, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				active := true
				r, frame := purchaseGuest(t, &active)
				if tc.action == "expiry" {
					r.expires = time.Now().Add(time.Minute)
				}
				h := r.host
				id := startPurchaseReview(t, r, frame)
				if err := h.purchase(t.Context(), id, "check", nil); err != nil {
					t.Fatal(err)
				}
				switch tc.action {
				case "closed", "reload", "dismiss":
					finishDialog(t, h, id, tc.action, &active)
				case "timeout":
					time.Sleep(5 * time.Minute)
				case "expiry":
					time.Sleep(time.Minute)
				default:
					if err := h.purchase(t.Context(), id, tc.action, nil); err != nil {
						t.Fatal(err)
					}
				}
				assertPurchaseReply(t, h, frame, id, tc.want)
			})
		})
	}
}

func TestMainActivityPurchaseSubscription(t *testing.T) {
	for _, close := range []string{"immediate", "subscription", "expiry", "grant lost"} {
		t.Run(close, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				active, grant := true, true
				r, frame := purchaseGuest(t, &active)
				r.expires = time.Now().Add(time.Minute)
				h := r.host
				h.location.testOrigin = "http://localhost:3000"
				id := startPurchaseReview(t, r, frame)
				h.rest = rest.New(mainActivityDoer(func(req *httpx.Request) (*httpx.Response, error) {
					if req.Method != "GET" || req.Path != "/activities/42/test-mode" {
						t.Fatalf("unexpected developer check %s %s", req.Method, req.Path)
					}
					if !grant {
						return &httpx.Response{Status: 403, Body: []byte(`{"error":"private"}`)}, nil
					}
					return &httpx.Response{Status: 204}, nil
				}))
				if err := h.purchase(t.Context(), id, "opened", nil); err != nil {
					t.Fatal(err)
				}
				if close != "immediate" {
					synctest.Wait()
					if len(frame.packets) != 1 || !frame.hidden || len(h.events) != 0 || h.purchase(t.Context(), id, "check", nil) != nil ||
						h.purchase(t.Context(), id, "opened", nil) == nil || h.purchase(t.Context(), id, "purchased", nil) == nil {
						t.Fatal("checkout failed to resolve once on opening and retain its review")
					}
					denyPurchase(t, r, purchasePacket, 4002)
				}
				switch close {
				case "expiry":
					time.Sleep(time.Minute)
				case "grant lost":
					grant = false
					if h.purchase(t.Context(), id, "check", nil) == nil {
						t.Fatal("checkout retained a revoked developer grant")
					}
				default:
					if err := h.purchase(t.Context(), id, "subscription", nil); err != nil {
						t.Fatal(err)
					}
				}
				assertPurchaseReply(t, h, frame, id, "null")
			})
		})
	}
}

func TestMainActivityPurchaseCloseDuringCheck(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		active := true
		r, frame := purchaseGuest(t, &active)
		h := r.host
		h.location.testOrigin = "http://localhost:3000"
		id := startPurchaseReview(t, r, frame)
		h.rest = rest.New(imageTransport(func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
			if err := h.purchase(t.Context(), id, "canceled", nil); err != nil {
				t.Fatal(err)
			}
			<-ctx.Done()
			return &httpx.Response{Status: 204}, nil
		}))
		if h.purchase(t.Context(), id, "check", nil) == nil {
			t.Fatal("late developer check revived canceled checkout")
		}
		assertPurchaseReply(t, h, frame, id, purchaseCancelReply)
	})
}

func TestMainActivityPurchaseReceipt(t *testing.T) {
	const receipt = `[{"id":"7","sku_id":"9","application_id":"42","user_id":"1","gift_code_flags":0,"type":1}]`
	for _, tc := range []struct{ reason, want string }{
		{"matched", receipt}, {"wrong sku", purchaseErrorReply}, {"missing", purchaseErrorReply}, {"private error", purchaseErrorReply},
		{"denied", purchaseDeniedReply}, {"revoked", ""}, {"closed", ""}, {"dismissed", purchaseCancelReply},
	} {
		t.Run(tc.reason, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				active := true
				r, frame := purchaseGuest(t, &active)
				h := r.host
				if tc.reason == "denied" {
					h.location.testOrigin = "http://localhost:3000"
				}
				id := startPurchaseReview(t, r, frame)
				ids := []snowflake.ID{7}
				h.rest = rest.New(imageTransport(func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
					if h.purchase(t.Context(), id, "purchased", ids) == nil {
						t.Fatal("duplicate receipt accepted")
					}
					if tc.reason == "denied" && req.Path == "/activities/42/test-mode" {
						return &httpx.Response{Status: 403, Body: []byte(`{"error":"private"}`)}, nil
					}
					if req.Method != "GET" || req.Path != "/users/@me/applications/42/entitlements?exclude_consumed=true" {
						t.Fatalf("unexpected receipt read %s %s", req.Method, req.Path)
					}
					grant := activityGrant
					switch tc.reason {
					case "wrong sku":
						grant = strings.Replace(grant, `"sku_id":"9"`, `"sku_id":"8"`, 1)
					case "missing":
						return &httpx.Response{Status: 200, Body: []byte(`[]`)}, nil
					case "private error":
						return &httpx.Response{Status: 403, Body: []byte(`{"error":"private"}`)}, nil
					case "revoked":
						active = false
					case "closed", "dismissed":
						if tc.reason == "closed" {
							h.receive(1, `[2,{"code":1000}]`)
						} else {
							finishDialog(t, h, id, "dismiss", &active)
						}
						<-ctx.Done()
					}
					old := strings.Replace(activityGrant, `"id":"7"`, `"id":"8"`, 1)
					return &httpx.Response{Status: 200, Body: []byte(`[` + old + `,` + grant + `]`)}, nil
				}))
				err := h.purchase(t.Context(), id, "purchased", ids)
				if (err == nil) != (tc.reason == "matched") || err != nil && strings.Contains(err.Error(), "private") {
					t.Fatalf("wrong completion status: %v", err)
				}
				assertPurchaseReply(t, h, frame, id, tc.want)
			})
		})
	}
}
