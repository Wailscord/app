package session

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"testing/synctest"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

func TestOAuthGatewayPrivacy(t *testing.T) {
	s := statusSession(t.Context())
	var events []gateway.Dispatch
	s.bus.Subscribe(TopicDispatchPrefix+"*", func(e bus.Event) { events = append(events, e.Payload.(gateway.Dispatch)) })
	active, pending, unrelated, released := 0, 0, 0, 0
	defer s.WatchOAuthToken("private", func() { active++ })()
	defer s.WatchOAuthToken("private", func() { pending++ })()
	defer s.WatchOAuthToken("private-other", func() { unrelated++ })()
	stop := s.WatchOAuthToken("private", func() { released++ })
	stop()
	for _, raw := range []string{`{}`, `{"access_token":null}`, `{"access_token":["private"]}`, `{"access_token":"private","access_token":"another"}`, `{"access_token":"another"}`} {
		s.onDispatch(gateway.Dispatch{Type: "OAUTH2_TOKEN_REVOKE", Data: json.RawMessage(raw)})
	}
	if active+pending+unrelated+released != 0 {
		t.Fatal("an unrelated or malformed event canceled a credential")
	}
	for range 2 {
		s.onDispatch(gateway.Dispatch{Type: "OAUTH2_TOKEN_REVOKE", Data: json.RawMessage(`{"access_token":"private","unknown":"private"}`)})
	}
	if active != 1 || pending != 1 || unrelated != 0 || released != 0 || len(events) != 0 {
		t.Fatal("revocation must reach only active matching native consumers once")
	}
	for i, tc := range []struct{ kind, raw string }{
		{"CREATE", `{"id":"7","application":{"id":"20","bot":{"token":"private"},"secret":"private"},"scopes":["email"],"access_token":"private"}`},
		{"DELETE", `{"id":"8","application_id":"9007199254740993","refresh_token":"private"}`},
		{"CREATE", `{"id":"7","application":{"id":"invalid"}}`},
		{"DELETE", `{"id":"7","application":{"id":"20"}}`},
	} {
		s.onDispatch(gateway.Dispatch{Type: "OAUTH2_TOKEN_" + tc.kind, Seq: int64(i + 10), Data: json.RawMessage(tc.raw)})
	}
	if len(events) != 2 || events[0].Seq != 10 || string(events[0].Data) != `{"id":"7","application":{"id":"20"}}` ||
		events[1].Seq != 11 || string(events[1].Data) != `{"id":"8","application_id":"9007199254740993"}` {
		t.Fatal("grant notifications exposed private fields or lost a grant or application identity")
	}
}

const whiteboardAuth = `{"application":{"id":"1070087967294631976","name":"Whiteboard","description":""},"user":{"id":"10","username":"artist","discriminator":"0","public_flags":0},"scopes":["identify","rpc.activities.write","guilds.members.read","applications.commands","guilds"],"expires":"2099-01-01T00:00:00Z"}`

func TestActivityOAuthRevocation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, first := activityTestSession(t)
		second, err := s.OpenEmbeddedActivity(10, "gateway-session", whiteboardApplicationID, "gc:101:900")
		if err != nil {
			t.Fatal(err)
		}
		publishTestActivity(t, s, first, "Collaborating")
		s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			if req.Header.Get("Authorization") == "Bearer rejected" {
				return &httpx.Response{Status: 200, Body: []byte(`{}`)}, nil
			}
			return &httpx.Response{Status: 200, Body: []byte(whiteboardAuth)}, nil
		}))
		if _, err := s.VerifyEmbeddedActivityToken(t.Context(), 10, first, "rejected", false); err == nil {
			t.Fatal("accepted a response without a delegated identity")
		}
		for id, token := range map[string]string{first: "first", second: "second"} {
			if _, err := s.VerifyEmbeddedActivityToken(t.Context(), 10, id, token, false); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := s.VerifyEmbeddedActivityToken(t.Context(), 10, first, "second", false); err == nil {
			t.Fatal("a second authentication replaced an active frame's credential")
		}
		if err := s.WaitEmbeddedActivityEnd(t.Context(), 11, first); !errors.Is(err, ErrNotLoggedIn) {
			t.Fatal("another account observed the frame lifetime")
		}
		ended := make(chan error, 1)
		go func() { ended <- s.WaitEmbeddedActivityEnd(t.Context(), 10, first) }()
		synctest.Wait()
		s.onDispatch(gateway.Dispatch{Type: "OAUTH2_TOKEN_REVOKE", Data: json.RawMessage(`{"access_token":"rejected"}`)})
		if len(activityDetails(t, s)) != 1 || len(ended) != 0 {
			t.Fatal("a failed authentication remained bound to the frame")
		}
		s.onDispatch(gateway.Dispatch{Type: "OAUTH2_TOKEN_REVOKE", Data: json.RawMessage(`{"access_token":"first"}`)})
		synctest.Wait()
		if len(ended) != 1 || <-ended != nil || len(activityDetails(t, s)) != 0 {
			t.Fatal("revocation did not withdraw the guest and its presence")
		}
		if _, err := s.SetEmbeddedActivity(t.Context(), 10, first, nil); !errors.Is(err, ErrNotLoggedIn) {
			t.Fatal("the revoked frame retained native access")
		}
		ctx, cancel := context.WithCancel(t.Context())
		cancel()
		if err := s.WaitEmbeddedActivityEnd(ctx, 10, second); !errors.Is(err, context.Canceled) {
			t.Fatal("a different credential lost its frame or the waiter ignored cancellation")
		}
		if err := s.CloseEmbeddedActivity(10, second); err != nil {
			t.Fatal(err)
		}
	})
}

func TestActivityOAuthRevokedDuringVerification(t *testing.T) {
	s, lease := activityTestSession(t)
	s.rest = rest.New(settingsDoer(func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
		s.onDispatch(gateway.Dispatch{Type: "OAUTH2_TOKEN_REVOKE", Data: json.RawMessage(`{"access_token":"pending"}`)})
		return &httpx.Response{Status: 200, Body: []byte(whiteboardAuth)}, nil
	}))
	body, err := s.VerifyEmbeddedActivityToken(t.Context(), 10, lease, "pending", false)
	if !errors.Is(err, context.Canceled) || len(body) != 0 {
		t.Fatal("an old OAuth response authorized a revoked guest")
	}
}
