package session

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	spotifyTrack      = "0123456789ABCDEFGHIJKL"
	spotifyPresence   = `[{"active":true,"status":"online","session_id":"here","activities":[{"type":2,"name":"Spotify","flags":48,"sync_id":"` + spotifyTrack + `","session_id":"listener","party":{"id":"spotify:10"},"details":"private track","state":"private artist"}]}]`
	spotifyConnection = `{"type":"spotify","id":"private-account","verified":true,"revoked":false,"show_activity":true}`
	spotifyLinked     = `[{"type":"github","show_activity":false},` + spotifyConnection + `]`
)

func spotifyInviteFixture(t *testing.T, presence, session string, do requestDoerFunc) (*Session, state.SpotifyInviteRequest) {
	t.Helper()
	s := channelTestSession(t)
	if err := s.st.Apply("SESSIONS_REPLACE", json.RawMessage(presence)); err != nil {
		t.Fatal(err)
	}
	s.rest = rest.New(do)
	s.rest.SetBus(s.bus)
	t.Cleanup(s.bus.Subscribe(rest.TraceTopic, func(bus.Event) { t.Error("traced a private connection or invitation") }))
	return s, state.SpotifyInviteRequest{
		ChannelID: 201, Audience: state.GameInviteAudience{Type: 1, RecipientIDs: []snowflake.ID{11}},
		SyncID: spotifyTrack, ActivitySessionID: session,
	}
}

func TestSpotifyInviteDelivery(t *testing.T) {
	for _, tc := range []struct{ name, presence, session, want string }{
		{"activity session", spotifyPresence, "listener", "listener"},
		{"gateway fallback", strings.Replace(spotifyPresence, `"session_id":"listener",`, "", 1), "", "here"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			s, req := spotifyInviteFixture(t, tc.presence, tc.session, func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
				calls++
				sent := recordNativeRequest(t, r)
				if sent.header.Get("Authorization") != "original-login" || r.NoAuth {
					t.Fatal("request escaped the approved login")
				}
				switch calls {
				case 1, 3:
					if sent.method != "GET" || sent.path != "/users/@me/connections" || sent.body != nil {
						t.Fatal("expected only the Discord connections lookup")
					}
					if calls == 3 {
						return nativeResponse(`[]`)
					}
					return nativeResponse(spotifyLinked)
				case 2:
					var body map[string]json.RawMessage
					if sent.method != "POST" || sent.path != "/channels/201/messages" || json.Unmarshal(sent.body, &body) != nil || len(body) != 6 ||
						string(body["activity"]) != `{"type":3,"session_id":"`+tc.want+`","party_id":"spotify:10"}` ||
						string(body["content"]) != `""` || strings.Contains(string(sent.body), "private") || strings.Contains(string(sent.body), spotifyTrack) {
						t.Fatal("invitation disclosed metadata or used a different session, host or chat")
					}
					return nativeResponse(`{"id":"1234","content":"private echo"}`)
				default:
					t.Fatal("replayed an invitation after unlinking")
					return nil, nil
				}
			})
			valid := func() error { return nil }
			if err := s.SendSpotifyInvite(t.Context(), 10, "here", req, valid); err != nil || calls != 2 {
				t.Fatalf("send: calls=%d err=%v", calls, err)
			}
			if err := s.SendSpotifyInvite(t.Context(), 10, "here", req, valid); err == nil || calls != 3 {
				t.Fatalf("reused a stale sharing preference: calls=%d err=%v", calls, err)
			}
		})
	}
}

func TestSpotifyInviteRequiresSharing(t *testing.T) {
	for name, raw := range map[string]string{
		"different provider": strings.Replace(spotifyLinked, "spotify", "steam", 1),
		"unverified":         strings.Replace(spotifyLinked, `"verified":true`, `"verified":false`, 1),
		"revoked":            strings.Replace(spotifyLinked, `"revoked":false`, `"revoked":true`, 1),
		"missing revoked":    strings.Replace(spotifyLinked, `"revoked":false,`, "", 1),
		"null revoked":       strings.Replace(spotifyLinked, `"revoked":false`, `"revoked":null`, 1),
		"hidden":             strings.ReplaceAll(spotifyLinked, `"show_activity":true`, `"show_activity":false`),
		"duplicate field":    strings.Replace(spotifyLinked, `"verified":true`, `"verified":false,"verified":true`, 1),
		"multiple accounts":  `[` + spotifyConnection + `,` + spotifyConnection + `]`,
		"malformed":          `[{"type":"spotify"`,
	} {
		t.Run(name, func(t *testing.T) {
			calls := 0
			s, req := spotifyInviteFixture(t, spotifyPresence, "listener", func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
				calls++
				if r.Method != "GET" || r.Path != "/users/@me/connections" {
					t.Fatal("posted without verified sharing")
				}
				return nativeResponse(raw)
			})
			if err := s.SendSpotifyInvite(t.Context(), 10, "here", req, func() error { return nil }); !errors.Is(err, errActivityUnavailable) || calls != 1 {
				t.Fatalf("unavailable connection: calls=%d err=%v", calls, err)
			}
		})
	}
}

func TestSpotifyInviteRejectsStaleApproval(t *testing.T) {
	s, req := spotifyInviteFixture(t, spotifyPresence, "listener", func(context.Context, *httpx.Request) (*httpx.Response, error) {
		t.Fatal("queried a private connection before verifying the approved party, document and audience")
		return nil, nil
	})
	valid := func() error { return nil }
	if s.SendSpotifyInvite(t.Context(), 10, "here", req, func() error { return context.Canceled }) == nil ||
		s.SendSpotifyInvite(t.Context(), 10, "previous", req, valid) == nil || s.SendSpotifyInvite(t.Context(), 11, "here", req, valid) == nil {
		t.Fatal("accepted the wrong document or login")
	}
	other := req
	other.SyncID = "abcdefghijklmnopqrstuv"
	if s.SendSpotifyInvite(t.Context(), 10, "here", other, valid) == nil {
		t.Fatal("accepted a different track")
	}
	req.Audience.RecipientIDs = []snowflake.ID{12}
	if s.SendSpotifyInvite(t.Context(), 10, "here", req, valid) == nil {
		t.Fatal("accepted a different recipient")
	}
}

func TestSpotifyInviteRechecksAfterLookup(t *testing.T) {
	for _, change := range []string{"track", "recipient blocked", "document", "login replaced", "login canceled", "stopped during document check"} {
		t.Run(change, func(t *testing.T) {
			var s *Session
			var req state.SpotifyInviteRequest
			login, cancel := context.WithCancel(t.Context())
			defer cancel()
			apply := func(event, data string) {
				t.Helper()
				if err := s.st.Apply(event, json.RawMessage(data)); err != nil {
					t.Fatal(err)
				}
			}
			checked := false
			s, req = spotifyInviteFixture(t, spotifyPresence, "listener", func(ctx context.Context, r *httpx.Request) (*httpx.Response, error) {
				if checked || r.Path != "/users/@me/connections" {
					t.Fatal("delivered an invitation after approval changed")
				}
				checked = true
				switch change {
				case "track":
					apply("SESSIONS_REPLACE", strings.Replace(spotifyPresence, spotifyTrack, "abcdefghijklmnopqrstuv", 1))
				case "recipient blocked":
					apply("RELATIONSHIP_ADD", `{"id":"11","type":2,"user":{"id":"11"}}`)
				case "login replaced":
					s.mu.Lock()
					s.loginGeneration++
					s.mu.Unlock()
				case "login canceled":
					cancel()
					select {
					case <-ctx.Done():
						return nil, ctx.Err()
					case <-time.After(time.Second):
						t.Fatal("login cancellation did not interrupt the connection lookup")
					}
				}
				return nativeResponse(spotifyLinked)
			})
			s.runCtx = login
			valid := func() error {
				if checked && change == "document" {
					return context.Canceled
				}
				if checked && change == "stopped during document check" {
					apply("SESSIONS_REPLACE", `[]`)
				}
				return nil
			}
			if err := s.SendSpotifyInvite(t.Context(), 10, "here", req, valid); err == nil || !checked {
				t.Fatalf("changed approval: checked=%t err=%v", checked, err)
			}
		})
	}
}

func TestSpotifyInvitePrivateFailures(t *testing.T) {
	for _, tc := range []struct {
		name          string
		attempt, code int
	}{
		{"connection", 1, 0},
		{"message", 2, 0},
		{"denied", 2, 50013},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			status := 502
			if tc.code != 0 {
				status = 403
			}
			s, req := spotifyInviteFixture(t, spotifyPresence, "listener", func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
				calls++
				if calls < tc.attempt {
					return nativeResponse(spotifyLinked)
				}
				if calls > tc.attempt {
					t.Fatal("retried a failed invitation")
				}
				return nil, &httpx.APIError{Status: status, Code: tc.code, Message: "private echo", Body: []byte(spotifyLinked)}
			})
			err := s.SendSpotifyInvite(t.Context(), 10, "here", req, func() error { return nil })
			api, ok := errors.AsType[*httpx.APIError](err)
			if calls != tc.attempt || !ok || api.Status != status || api.Code != tc.code || api.Message != "" || len(api.Body) != 0 {
				t.Fatal("lost the denial or exposed provider or activity data")
			}
		})
	}
}
