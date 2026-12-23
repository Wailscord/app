package rest

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	storeItem  = `{"id":"7","application_id":"42","type":3,"name":"Lantern","flags":4,"price":{"amount":0,"currency":"eur","source":"private"},"metadata":"private"}`
	storePlan  = `{"id":"8","application_id":"42","type":5,"name":"Monthly","flags":0,"release_date":"2025-01-02"}`
	storeGroup = `{"id":"9","application_id":"42","type":6,"name":"Passes","flags":4,"price":{"amount":123,"currency":"usd"}}`
	storeGrant = `{"id":"100","application_id":"42","user_id":"1","sku_id":"7","gift_code_flags":0,"type":1,"branches":["43"],"consumed":false,"payment_id":"private","gift_code":"private","user":{"email":"private"}}`
)

func currentActivityStore() bool { return true }

func TestActivitySKUCatalog(t *testing.T) {
	for _, developer := range []bool{false, true} {
		var paths []string
		client := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			if req.Method != "GET" || req.Body != nil {
				t.Fatalf("expected bodyless GET, got %s", req.Method)
			}
			paths = append(paths, req.Path)
			var body string
			switch req.Path {
			case "/activities/42/test-mode":
				return &httpx.Response{Status: 204}, nil
			case "/applications/42/skus":
				body = `[` + storeItem + `,` + storePlan + `,` + storeGroup + `]`
			case "/store/published-listings/skus?application_id=42":
				body = `[{"sku":` + storeItem + `},{"sku":` + storePlan + `},{"sku":` + storeGroup + `}]`
			case "/applications/42/subscription-group-listings/9":
				body = `{"sku_flags":88,"subscription_listings":[
					{"application_id":"43","sku_flags":99,"subscription_plans":[{"sku_id":"8","price":289}]},
					{"application_id":"42","sku_flags":12,"subscription_plans":[{"sku_id":"8","price":699},{"sku_id":"123","price":499}]},
					{"application_id":"42","subscription_plans":[{"sku_id":"8","price":489}]}
				]}`
			default:
				t.Fatalf("unexpected request: %s", req.Path)
			}
			return &httpx.Response{Status: 200, Body: []byte(body)}, nil
		}))
		got, err := client.ActivitySKUs(t.Context(), 42, developer, currentActivityStore)
		wantPaths := []string{"/store/published-listings/skus?application_id=42"}
		want := 2
		if developer {
			wantPaths = []string{"/activities/42/test-mode", "/applications/42/skus"}
			want = 3
		}
		wantPaths = append(wantPaths, "/applications/42/subscription-group-listings/9")
		if err != nil || len(got) != want || !slices.Equal(paths, wantPaths) {
			t.Fatalf("developer=%v: %v, %v, %v", developer, paths, got, err)
		}
		first, _ := json.Marshal(got[0])
		last, _ := json.Marshal(got[want-1])
		if string(first) != `{"id":"7","name":"Lantern","type":3,"price":{"amount":0,"currency":"eur"},"application_id":"42","flags":4,"release_date":null}` ||
			string(last) != `{"id":"8","name":"Monthly","type":5,"price":{"amount":699,"currency":"usd"},"application_id":"42","flags":12,"release_date":"2025-01-02"}` || developer && got[1].ID != 9 {
			t.Fatalf("incorrect projected catalog: %s, %s", first, last)
		}
	}
}

func TestActivityStoreTestModeRevocation(t *testing.T) {
	for _, status := range []int{200, 401, 403, 429, 500} {
		ctx, cancel := context.WithCancel(t.Context())
		client := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			if req.Path != "/activities/42/test-mode" {
				t.Fatal("requested a catalog without current developer access")
			}
			if status == 200 {
				cancel()
			}
			return &httpx.Response{Status: status, Body: []byte(`{"allowed":true}`)}, nil
		}))
		rows, err := client.ActivitySKUs(ctx, 42, true, currentActivityStore)
		cancel()
		if err == nil || rows != nil {
			t.Fatalf("developer check %d returned data", status)
		}
	}
}

func TestActivityStoreCatalogBoundaries(t *testing.T) {
	for _, body := range []string{`null`, `{}`, `[{"sku":` + strings.Replace(storeItem, `"42"`, `"43"`, 1) + `}]`,
		`[{"sku":` + strings.Replace(storeItem, `"flags":4,`, ``, 1) + `}]`,
		`[{"sku":` + strings.Replace(storeItem, `"amount":0`, `"amount":-1`, 1) + `}]`, `[{"sku":null}]`} {
		client := New(activityDoer(func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
			return &httpx.Response{Status: 200, Body: []byte(body)}, nil
		}))
		if rows, err := client.ActivitySKUs(t.Context(), 42, false, currentActivityStore); err == nil || rows != nil {
			t.Fatalf("returned an invalid catalog: %s", body)
		}
	}
	client := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		if strings.Contains(req.Path, "subscription-group-listings") {
			return &httpx.Response{Status: 200, Body: []byte(`{"application_id":"43","subscription_listings":[{"subscription_plans":[{"sku_id":"8","price":5}]}]}`)}, nil
		}
		return &httpx.Response{Status: 200, Body: []byte(`[{"sku":` + storeItem + `},{"sku":` + storePlan + `},{"sku":` + storeGroup + `}]`)}, nil
	}))
	if rows, err := client.ActivitySKUs(t.Context(), 42, false, currentActivityStore); err != nil || len(rows) != 1 || rows[0].ID != 7 {
		t.Fatal("an unrelated subscription group changed ordinary product availability")
	}
}

func TestActivityEntitlementsAccountBoundary(t *testing.T) {
	body := `[` + storeGrant + `]`
	client := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		if req.Method != "GET" || req.Path != "/users/@me/applications/42/entitlements?exclude_consumed=true" {
			t.Fatalf("unexpected request: %s %s", req.Method, req.Path)
		}
		return &httpx.Response{Status: 200, Body: []byte(body)}, nil
	}))
	rows, err := client.ActivityEntitlements(t.Context(), 42, 1)
	wire, _ := json.Marshal(rows)
	if err != nil || string(wire) != `[{"id":"100","sku_id":"7","application_id":"42","user_id":"1","gift_code_flags":0,"type":1,"branches":["43"],"consumed":false}]` {
		t.Fatalf("bad SDK entitlement projection: %s (%v)", wire, err)
	}
	for _, invalid := range []string{
		strings.Replace(storeGrant, `"42"`, `"43"`, 1), strings.Replace(storeGrant, `"1"`, `"2"`, 1),
		strings.Replace(storeGrant, `false`, `true`, 1), strings.Replace(storeGrant, `"consumed":false`, `"deleted":true`, 1),
		strings.Replace(storeGrant, `"gift_code_flags":0,`, ``, 1), `{}`,
	} {
		body = `[` + storeGrant + `,` + invalid + `]`
		if got, err := client.ActivityEntitlements(t.Context(), 42, 1); err == nil || got != nil {
			t.Fatal("foreign or consumed entitlement reached the activity")
		}
	}
}

func TestActivityReceiptScope(t *testing.T) {
	grant := func(id, fields string) string {
		row := strings.Replace(storeGrant, `"100"`, `"`+id+`"`, 1)
		return strings.TrimSuffix(row, "}") + fields + "}"
	}
	body := `[` + strings.Join([]string{
		storeGrant, storeGrant,
		strings.Replace(grant("101", ""), `"type":1`, `"type":4`, 1),
		grant("102", `,"guild_id":"20"`),
		strings.Replace(grant("103", ""), `"sku_id":"7"`, `"sku_id":"8"`, 1),
		grant("104", `,"ends_at":"2000-01-01T00:00:00Z"`),
		grant("105", `,"starts_at":"2999-01-01T00:00:00Z"`),
		grant("106", `,"ends_at":"invalid"`),
		grant("107", ""),
	}, ",") + `]`
	client := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		if req.Method != "GET" || req.Path != "/users/@me/applications/42/entitlements?exclude_consumed=true" || req.Body != nil {
			t.Fatalf("unexpected receipt request: %s %s", req.Method, req.Path)
		}
		return &httpx.Response{Status: 200, Body: []byte(body)}, nil
	}))
	ids := []snowflake.ID{100, 100, 101, 102, 103, 104, 105, 106}
	for testMode, want := range map[bool]snowflake.ID{false: 100, true: 101} {
		got, err := client.ActivityReceipt(t.Context(), 42, 1, 7, ids, testMode)
		if err != nil || len(got) != 1 || got[0].ID != want {
			t.Fatalf("testMode=%v: got %+v (%v), want only %v", testMode, got, err, want)
		}
	}
	for _, ids := range [][]snowflake.ID{nil, {102}, {999}} {
		got, err := client.ActivityReceipt(t.Context(), 42, 1, 7, ids, false)
		if err != nil || got == nil || len(got) != 0 {
			t.Fatalf("receipt for %v: got %+v (%v), want []", ids, got, err)
		}
	}
}

func TestActivityStorePrivateFailures(t *testing.T) {
	b := &bus.Bus{}
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("SDK store call reached the trace bus") })()
	for _, transportFailure := range []bool{false, true} {
		client := New(activityDoer(func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
			if transportFailure {
				return nil, errors.New("private")
			}
			return &httpx.Response{Status: 403, Body: []byte(`[]`)}, nil
		}))
		client.SetBus(b)
		_, live := client.ActivitySKUs(t.Context(), 42, false, currentActivityStore)
		_, draft := client.ActivitySKUs(t.Context(), 42, true, currentActivityStore)
		_, grants := client.ActivityEntitlements(t.Context(), 42, 1)
		_, receipt := client.ActivityReceipt(t.Context(), 42, 1, 7, []snowflake.ID{100}, false)
		for _, err := range []error{live, draft, grants, receipt} {
			if err == nil || strings.Contains(err.Error(), "private") {
				t.Errorf("unexpected SDK result: %v", err)
			}
		}
	}
}
