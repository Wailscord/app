package session

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"testing"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestResolveInviteScheduledEventHTTP(t *testing.T) {
	eventID := snowflake.ID(123456789012345678)
	const input = "https://discord.gg/example?event=123456789012345678&target_channel_id=42&target_message_id=43"
	for _, tc := range []struct {
		name          string
		event         *snowflake.ID
		authenticated bool
		wantEvent     string
		wantRequests  int
	}{
		{"event", &eventID, true, eventID.String(), 1},
		{"ordinary", nil, true, "", 1},
		{"zero", new(snowflake.ID(0)), true, "", 0},
		{"signed out event", &eventID, false, "", 0},
		{"signed out ordinary", nil, false, "", 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var requests int
			server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				requests++
				want := url.Values{
					"inputValue": {input}, "with_counts": {"true"}, "with_expiration": {"true"},
					"with_permissions": {"true"}, "with_guild_experiments": {"true"},
				}
				if tc.wantEvent != "" {
					want.Set("guild_scheduled_event_id", tc.wantEvent)
				}
				if r.Method != http.MethodGet || r.URL.Path != "/invites/example" || !reflect.DeepEqual(r.URL.Query(), want) {
					t.Errorf("invite request = %s %s; want GET /invites/example?%s", r.Method, r.URL, want.Encode())
				}
				if got := r.Header.Get("Authorization"); got != "current-session-token" {
					t.Errorf("Authorization = %q; want current session credential", got)
				}
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"code":"example","guild_scheduled_event":{"id":"123456789012345678"}}`))
			}))
			defer server.Close()
			sess, err := New(Options{DataDir: t.TempDir()})
			if err != nil {
				t.Fatal(err)
			}
			client, err := httpx.New(sess.Identity(), httpx.Options{APIBase: server.URL, InsecureSkipVerify: true})
			if err != nil {
				t.Fatal(err)
			}
			sess.rest = rest.New(client)
			if tc.authenticated {
				sess.conn = &gateway.Conn{}
				sess.token = "current-session-token"
			}
			result, err := sess.ResolveInvite(t.Context(), "example", input, tc.event)
			if tc.wantRequests == 0 {
				if err == nil {
					t.Fatal("ResolveInvite accepted an invalid or unauthenticated lookup")
				}
				if !tc.authenticated && !errors.Is(err, ErrNotLoggedIn) {
					t.Errorf("ResolveInvite error = %v; want ErrNotLoggedIn", err)
				}
			} else if err != nil || !json.Valid(result) {
				t.Errorf("ResolveInvite = %+v, %v; want successful invite response", result, err)
			}
			if requests != tc.wantRequests {
				t.Errorf("HTTP requests = %d; want %d", requests, tc.wantRequests)
			}
			for _, raw := range []string{`"invalid"`, `"18446744073709551616"`, `"-1"`} {
				var hint *snowflake.ID
				if err := json.Unmarshal([]byte(raw), &hint); err == nil {
					t.Errorf("native event argument accepted %s", raw)
				}
			}
		})
	}
}
