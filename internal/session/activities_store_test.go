package session

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestEmbeddedActivityStoreGrant(t *testing.T) {
	s, lease := activityTestSession(t)
	deny := func(account snowflake.ID, id string) {
		t.Helper()
		if s.CheckEmbeddedActivityPurchase(t.Context(), account, id) == nil {
			t.Fatal("purchase allowed without a current grant")
		}
		if got, err := s.ReadEmbeddedActivityStore(t.Context(), account, id, true); err == nil || got != nil {
			t.Fatal("catalog returned without a current grant")
		}
		if got, err := s.EmbeddedActivityReceipt(t.Context(), account, id, 7, nil); err == nil || got != nil {
			t.Fatal("empty receipt bypassed authorization")
		}
	}
	deny(10, lease)
	authorizeMoment(t, s, lease)
	deny(11, lease)
	other, err := s.OpenEmbeddedActivity(10, "gateway-session", whiteboardApplicationID, "gc:101:900")
	if err != nil {
		t.Fatal(err)
	}
	deny(10, other)
	if err := s.CheckEmbeddedActivityPurchase(t.Context(), 10, lease); err != nil {
		t.Fatal(err)
	}
	s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		if req.Method != "GET" || req.Body != nil {
			t.Fatalf("unexpected method or body for %s", req.Path)
		}
		switch req.Path {
		case "/store/published-listings/skus?application_id=1070087967294631976":
			return nativeResponse(`[{"sku":{"application_id":"1070087967294631976","id":"7","type":3,"name":"Brush","price":{"amount":125,"currency":"usd"},"flags":0,"metadata":"private"}}]`)
		case "/users/@me/applications/1070087967294631976/entitlements?exclude_consumed=true":
			return nativeResponse(`[{"application_id":"1070087967294631976","id":"80","user_id":"10","sku_id":"7","gift_code_flags":0,"type":1,"payment_id":"private"},
				{"application_id":"1070087967294631976","id":"81","user_id":"10","sku_id":"7","gift_code_flags":0,"type":4}]`)
		default:
			t.Fatalf("unexpected store path %s", req.Path)
			return nil, context.Canceled
		}
	}))
	catalog, err := s.ReadEmbeddedActivityStore(t.Context(), 10, lease, true)
	var skus []rest.ActivitySKU
	if err != nil || json.Unmarshal(catalog, &skus) != nil || len(skus) != 1 || skus[0].ID != 7 || strings.Contains(string(catalog), "private") {
		t.Fatalf("bad public catalog: %s (%v)", catalog, err)
	}
	inventory, err := s.ReadEmbeddedActivityStore(t.Context(), 10, lease, false)
	var grants []rest.ActivityEntitlement
	if err != nil || json.Unmarshal(inventory, &grants) != nil || len(grants) != 2 || strings.Contains(string(inventory), "private") {
		t.Fatalf("bad inventory: %s (%v)", inventory, err)
	}
	receipt, err := s.EmbeddedActivityReceipt(t.Context(), 10, lease, 7, []snowflake.ID{80, 81})
	if err != nil || json.Unmarshal(receipt, &grants) != nil || len(grants) != 1 || grants[0].ID != 80 || strings.Contains(string(receipt), "private") {
		t.Fatalf("bad live receipt: %s (%v)", receipt, err)
	}
	if err := s.CloseEmbeddedActivity(10, lease); err != nil {
		t.Fatal(err)
	}
	deny(10, lease)
}

func TestEmbeddedActivityDeveloperStore(t *testing.T) {
	s, lease := activityTestSession(t)
	allowed := false
	permissions, catalogs, receipts := 0, 0, 0
	s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		if req.Method != "GET" || req.Body != nil {
			t.Fatalf("unexpected method for %s", req.Path)
		}
		if req.Path == "/oauth2/@me" {
			if req.Header.Get("Authorization") != "Bearer board" {
				t.Fatal("missing delegated identity")
			}
			return nativeResponse(whiteboardAuth)
		}
		if req.Header.Get("Authorization") != s.token {
			t.Fatal("store lookup used the game's identity")
		}
		switch req.Path {
		case "/activities/1070087967294631976/test-mode":
			permissions++
			if !allowed {
				return &httpx.Response{Status: 403, Body: []byte(`{"message":"private"}`)}, nil
			}
			return &httpx.Response{Status: 204}, nil
		case "/applications/1070087967294631976/skus":
			catalogs++
			return nativeResponse(`[{"application_id":"1070087967294631976","id":"7","type":3,"name":"Brush","price":{"amount":125,"currency":"usd"},"flags":0,"metadata":"private"}]`)
		case "/users/@me/applications/1070087967294631976/entitlements?exclude_consumed=true":
			receipts++
			return nativeResponse(`[{"application_id":"1070087967294631976","id":"80","user_id":"10","sku_id":"7","gift_code_flags":0,"type":1},
				{"application_id":"1070087967294631976","id":"81","user_id":"10","sku_id":"7","gift_code_flags":0,"type":4}]`)
		default:
			t.Fatalf("unexpected sandbox route %s", req.Path)
			return nil, context.Canceled
		}
	}))
	if raw, err := s.VerifyEmbeddedActivityToken(t.Context(), 10, lease, "board", true); err == nil || raw != nil || strings.Contains(err.Error(), "private") {
		t.Fatal("a delegated token conferred developer access")
	}
	allowed = true
	if _, err := s.VerifyEmbeddedActivityToken(t.Context(), 10, lease, "board", true); err != nil {
		t.Fatal(err)
	}
	if err := s.CheckEmbeddedActivityPurchase(t.Context(), 10, lease); err != nil {
		t.Fatal(err)
	}
	items, err := s.ReadEmbeddedActivityStore(t.Context(), 10, lease, true)
	if err != nil || !strings.Contains(string(items), "Brush") || strings.Contains(string(items), "private") {
		t.Fatalf("wrong test catalog: %s (%v)", items, err)
	}
	ids := []snowflake.ID{80, 81}
	result, err := s.EmbeddedActivityReceipt(t.Context(), 10, lease, 7, ids)
	var rows []rest.ActivityEntitlement
	if err != nil || json.Unmarshal(result, &rows) != nil || len(rows) != 1 || rows[0].ID != 81 {
		t.Fatalf("live entitlement reached test checkout: %s (%v)", result, err)
	}
	allowed = false
	if s.CheckEmbeddedActivityPurchase(t.Context(), 10, lease) == nil {
		t.Fatal("revoked developer could confirm checkout")
	}
	if got, err := s.ReadEmbeddedActivityStore(t.Context(), 10, lease, true); err == nil || got != nil {
		t.Fatal("revoked grant fell back to the public catalog")
	}
	if got, err := s.EmbeddedActivityReceipt(t.Context(), 10, lease, 7, ids); err == nil || got != nil {
		t.Fatal("revoked grant retained sandbox receipts")
	}
	if permissions != 8 || catalogs != 1 || receipts != 1 {
		t.Fatalf("checks=%d private reads=%d receipts=%d", permissions, catalogs, receipts)
	}
}

func TestEmbeddedActivityReceiptRevocation(t *testing.T) {
	for _, reason := range []string{"OAuth", "expiry", "READY", "login", "account"} {
		t.Run(reason, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s, lease, cancelLogin := activityUploadSession(t)
				authorizeMoment(t, s, lease)
				s.embeddedActivities.leases[lease].grant.expires = time.Now().Add(time.Minute)
				s.rest = rest.New(settingsDoer(func(ctx context.Context, _ *httpx.Request) (*httpx.Response, error) {
					switch reason {
					case "OAuth":
						s.onDispatch(gateway.Dispatch{Type: "OAUTH2_TOKEN_REVOKE", Data: json.RawMessage(`{"access_token":"board"}`)})
					case "expiry":
						time.Sleep(time.Minute)
					case "READY":
						s.beginEmbeddedActivityReady(json.RawMessage(activityReadyFixture))
					case "login":
						cancelLogin()
					case "account":
						s.mu.Lock()
						s.userID = "11"
						s.mu.Unlock()
					}
					synctest.Wait()
					if reason != "account" && ctx.Err() == nil {
						t.Fatal("grant withdrawal did not stop HTTP")
					}
					return nativeResponse(`[{"application_id":"1070087967294631976","id":"80","user_id":"10","sku_id":"7","gift_code_flags":0,"type":1}]`)
				}))
				got, err := s.EmbeddedActivityReceipt(t.Context(), 10, lease, 7, []snowflake.ID{80})
				if !errors.Is(err, context.Canceled) || got != nil || s.CheckEmbeddedActivityPurchase(t.Context(), 10, lease) == nil {
					t.Fatalf("receipt survived grant loss: %s (%v)", got, err)
				}
			})
		})
	}
}
