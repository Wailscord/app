package app

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

func activityStoreRPC(t *testing.T, active func() bool, do mainActivityDoer) *mainActivityRPC {
	t.Helper()
	var hosts paymentSDKHosts
	h := &mainActivityHost{account: 1, app: mainActivityApplication{ID: 42}, ctx: t.Context(), lease: testPaymentLease(&hosts, "test", active), rest: rest.New(do)}
	return &mainActivityRPC{host: h, ready: true, expires: time.Now().Add(time.Hour), scopes: []string{"identify"}, user: gameRPCUser{ID: 1}}
}

func TestMainActivityStoreWire(t *testing.T) {
	paths := []string{}
	rpc := activityStoreRPC(t, func() bool { return true }, func(req *httpx.Request) (*httpx.Response, error) {
		paths = append(paths, req.Path)
		return &httpx.Response{Status: 200, Body: []byte(`[]`)}, nil
	})
	for _, tc := range []struct{ cmd, data string }{
		{"GET_SKUS", `[]`}, {"GET_SKUS_EMBEDDED", `{"skus":[]}`},
		{"GET_ENTITLEMENTS", `[]`}, {"GET_ENTITLEMENTS_EMBEDDED", `{"entitlements":[]}`},
	} {
		out, closeFrame := rpc.handle(`[1,{"cmd":"` + tc.cmd + `","args":{},"nonce":"read"}]`)
		if len(out) != 1 || closeFrame {
			t.Fatalf("no reply for %s", tc.cmd)
		}
		reply := out[0][1].(map[string]any)
		data, _ := json.Marshal(reply["data"])
		if reply["nonce"] != "read" || reply["cmd"] != tc.cmd || reply["evt"] != nil || string(data) != tc.data {
			t.Fatalf("unexpected %s response: %v", tc.cmd, reply)
		}
	}
	const skus = "/store/published-listings/skus?application_id=42"
	const entitlements = "/users/@me/applications/42/entitlements?exclude_consumed=true"
	if !slices.Equal(paths, []string{skus, skus, entitlements, entitlements}) {
		t.Fatalf("guest selected the wrong store: %v", paths)
	}
}

func TestMainActivityStoreRequiresAuthenticatedFrame(t *testing.T) {
	rpc := activityStoreRPC(t, func() bool { return true }, func(req *httpx.Request) (*httpx.Response, error) {
		t.Fatalf("unauthorized activity triggered %s", req.Path)
		return nil, nil
	})
	deny := func(command, args string) {
		t.Helper()
		out, _ := rpc.handle(`[1,{"cmd":"` + command + `","nonce":"denied","args":` + args + `}]`)
		if len(out) != 1 || out[0][1].(map[string]any)["evt"] != "ERROR" {
			t.Fatalf("accepted unauthorized %s", command)
		}
	}
	for _, command := range []string{"GET_SKUS", "GET_ENTITLEMENTS_EMBEDDED"} {
		for _, args := range []string{`{"application_id":"43"}`, `{"user_id":"2"}`, `{"test_mode":true}`, `[]`} {
			deny(command, args)
		}
		rpc.user.ID = 2
		deny(command, `null`)
		rpc.user.ID = 1
		rpc.scopes = nil
		deny(command, `{}`)
		rpc.scopes = []string{"identify"}
		rpc.expires = time.Now().Add(-time.Hour)
		deny(command, `{}`)
		rpc.expires = time.Now().Add(time.Hour)
	}
	for _, command := range []string{"GET_APPLICATION_TICKET", "GET_ENTITLEMENT_TICKET"} {
		deny(command, `{}`)
	}
}

func TestMainActivityStoreVerifiedTestOrigin(t *testing.T) {
	var paths []string
	grant := true
	rpc := activityStoreRPC(t, func() bool { return true }, func(req *httpx.Request) (*httpx.Response, error) {
		paths = append(paths, req.Path)
		if req.Path == "/activities/42/test-mode" {
			if !grant {
				return &httpx.Response{Status: 403, Body: []byte(`{"error":"private"}`)}, nil
			}
			return &httpx.Response{Status: 204}, nil
		}
		return &httpx.Response{Status: 200, Body: []byte(`[]`)}, nil
	})
	h := rpc.host
	h.app.Surfaces = []int{0}
	h.testOrigin = "http://localhost:3000/"
	if _, err := h.resolveOrigin(t.Context(), 42); err != nil {
		t.Fatal(err)
	}
	cmd := mainActivityCommand{Command: "GET_SKUS_EMBEDDED"}
	if _, failed := rpc.execute(cmd).(mainActivityError); failed {
		t.Fatal("authorized developer catalog unavailable")
	}
	grant = false
	denied, failed := rpc.execute(cmd).(mainActivityError)
	if !failed || strings.Contains(denied.Message, "private") {
		t.Fatal("lost developer grant retained access or returned a server error body")
	}
	const check = "/activities/42/test-mode"
	if !slices.Equal(paths, []string{check, check, "/applications/42/skus", check}) {
		t.Fatalf("expected a fresh grant before each private catalog: %v", paths)
	}
}

func TestMainActivityStoreRevocationStopsFollowups(t *testing.T) {
	for _, developer := range []bool{false, true} {
		active := true
		rpc := activityStoreRPC(t, func() bool { return active }, func(req *httpx.Request) (*httpx.Response, error) {
			if !active {
				t.Fatalf("request after document revocation: %s", req.Path)
			}
			active = false
			if developer {
				if req.Path != "/activities/42/test-mode" {
					t.Fatalf("expected developer recheck, got %s", req.Path)
				}
				return &httpx.Response{Status: 204}, nil
			}
			return &httpx.Response{Status: 200, Body: []byte(`[{"sku":{"id":"5","type":6,"application_id":"42"}}]`)}, nil
		})
		if developer {
			rpc.host.location.testOrigin = "http://localhost:3000"
		}
		if _, failed := rpc.execute(mainActivityCommand{Command: "GET_SKUS"}).(mainActivityError); !failed || active {
			t.Fatal("late access check or catalog response granted access")
		}
	}
}

func TestMainActivityStoreDropsLateReply(t *testing.T) {
	for _, command := range []string{"GET_SKUS", "GET_ENTITLEMENTS_EMBEDDED"} {
		active := true
		rpc := activityStoreRPC(t, func() bool { return active }, func(_ *httpx.Request) (*httpx.Response, error) {
			active = false
			return &httpx.Response{Status: 200, Body: []byte(`[]`)}, nil
		})
		denied, failed := rpc.execute(mainActivityCommand{Command: command}).(mainActivityError)
		if active || !failed || denied.Code != 4009 {
			t.Fatalf("%s replied to a revoked document", command)
		}
	}
}
