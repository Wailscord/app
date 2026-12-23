package rest

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"testing"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
)

func TestGameJoinPrivateDelivery(t *testing.T) {
	traces, calls := 0, 0
	b := &bus.Bus{}
	defer b.Subscribe(TraceTopic, func(bus.Event) { traces++ })()
	client := New(activityDoer(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
		calls++
		want := "/users/11/sessions/peer-id_2/activities/42/1"
		if calls == 2 {
			want += "?channel_id=101&message_id=202"
		}
		if r.Method != "GET" || r.Path != want || r.Body != nil || r.Header.Get("Authorization") != "original-login" {
			t.Fatal("wrong account, host, session or invitation query")
		}
		switch calls {
		case 1, 2:
			return &httpx.Response{Status: 200, Body: []byte(`{"secret":"synthetic-party"}`)}, nil
		case 3:
			return &httpx.Response{Status: 200, Body: []byte(`{"secret":"ignored","join_url":"https://example.invalid/private"}`)}, nil
		case 4:
			return nil, &httpx.APIError{Status: 403, Code: 40117, Message: "private", Body: []byte(`{"secret":"private"}`)}
		default:
			t.Fatal("retried a private request or sent an invalid session")
			return nil, nil
		}
	})).WithHeader("Authorization", "original-login")
	client.SetBus(b)
	for _, session := range []string{"", "..", "a/b", "a?channel_id=2", "a%2fb"} {
		if _, err := client.GameJoinSecret(t.Context(), 11, 42, session, 0, 0); err == nil {
			t.Fatal("invalid activity session was sent")
		}
	}
	if secret, err := client.GameJoinSecret(t.Context(), 11, 42, "peer-id_2", 0, 0); err != nil || secret != "synthetic-party" {
		t.Fatal("profile join failed")
	}
	if secret, err := client.GameJoinSecret(t.Context(), 11, 42, "peer-id_2", 101, 202); err != nil || secret != "synthetic-party" {
		t.Fatal("message join failed")
	}
	if secret, err := client.GameJoinSecret(t.Context(), 11, 42, "peer-id_2", 0, 0); err == nil || secret != "" {
		t.Fatal("accepted an external launch instead of a native handoff")
	}
	_, err := client.GameJoinSecret(t.Context(), 11, 42, "peer-id_2", 0, 0)
	api, ok := errors.AsType[*httpx.APIError](err)
	if !ok || api.Status != 403 || api.Code != 40117 || len(api.Body) != 0 || api.Message != "" || traces != 0 || calls != 4 {
		t.Fatal("private request observed or denial was not sanitized")
	}
}

func TestGameActivityMetadataPrivacy(t *testing.T) {
	client := New(activityDoer(func(_ context.Context, request *httpx.Request) (*httpx.Response, error) {
		return nil, &httpx.APIError{Status: 404, Message: "unknown activity session"}
	}))
	b := &bus.Bus{}
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("observed a private activity session") })()
	client.SetBus(b)
	if _, err := client.Do(t.Context(), http.MethodGet, Endpoints.UserActivityMetadata("11", "private-session", "42"), nil, nil); err == nil {
		t.Fatal("expected missing activity metadata")
	}
}

func TestNativeGameOAuthDoesNotPublishTokenCallbacks(t *testing.T) {
	traces := 0
	b := &bus.Bus{}
	unsubscribe := b.Subscribe(TraceTopic, func(bus.Event) { traces++ })
	defer unsubscribe()
	client := New(activityDoer(func(_ context.Context, request *httpx.Request) (*httpx.Response, error) {
		if request.Header.Get("Authorization") != "account-credential" {
			t.Fatal("native OAuth changed the pinned account credential")
		}
		return &httpx.Response{Status: 200, Body: []byte(`{"location":"https://discord.com/oauth2/authorized#access_token=native-credential"}`)}, nil
	})).WithHeader("Authorization", "account-credential")
	client.SetBus(b)
	if _, err := client.GameRPCOAuth(t.Context(), http.MethodPost, url.Values{"client_id": {"100"}}, []byte(`{"authorize":true}`)); err != nil {
		t.Fatal(err)
	}
	if traces != 0 {
		t.Fatal("native OAuth callback was published to request observation")
	}
	if _, err := client.Do(t.Context(), http.MethodGet, "/users/@me", nil, nil); err != nil {
		t.Fatal(err)
	}
	if traces != 1 {
		t.Fatalf("ordinary request traces = %d; want 1", traces)
	}
}
