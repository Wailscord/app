package session

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

const watchPresence = `[{"active":true,"status":"online","session_id":"here","activities":[{"application_id":"42","name":"Cinema","type":3,"flags":16,"session_id":"show","party":{"id":"party"},"details":"private title","sync_id":"private","secrets":{"join":"private"}}]}]`

func watchFixture(t *testing.T, presence string) (*Session, state.WatchInviteRequest) {
	t.Helper()
	s := channelTestSession(t)
	gameInviteSettings(t, s, inviteSharing)
	if err := s.st.Apply("SESSIONS_REPLACE", json.RawMessage(presence)); err != nil {
		t.Fatal(err)
	}
	return s, state.WatchInviteRequest{ChannelID: 201, Audience: state.GameInviteAudience{Type: 1, RecipientIDs: []snowflake.ID{11}},
		ApplicationID: 42, Name: "Cinema", ActivitySessionID: "show", PartyID: "party"}
}

func TestWatchInviteDelivery(t *testing.T) {
	for _, guild := range []bool{false, true} {
		presence := watchPresence
		if guild {
			presence = strings.ReplaceAll(presence, `"session_id":"show","party":{"id":"party"},`, "")
		}
		s, req := watchFixture(t, presence)
		want := `{"type":4,"session_id":"show","party_id":"party"}`
		if guild {
			req.ChannelID, req.Audience = 101, state.GameInviteAudience{GuildID: 100}
			req.PartyID, req.ActivitySessionID = "", ""
			if _, ok := s.st.WatchInviteSession(10, "here", req); ok {
				t.Fatal("offered a guild invite without confirmed membership")
			}
			if err := s.st.Apply("GUILD_MEMBER_ADD", json.RawMessage(`{"guild_id":"100","user":{"id":"10"},"roles":[]}`)); err != nil {
				t.Fatal(err)
			}
			want = `{"type":4,"session_id":"here"}`
		}
		posts := 0
		s.rest = rest.New(requestDoerFunc(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
			posts++
			sent := recordNativeRequest(t, r)
			var body map[string]json.RawMessage
			if sent.method != "POST" || sent.path != "/channels/"+req.ChannelID.String()+"/messages" || sent.header.Get("Authorization") != s.token ||
				json.Unmarshal(sent.body, &body) != nil || len(body) != 7 || string(body["activity"]) != want || string(body["application_id"]) != `"42"` ||
				string(body["content"]) != `""` || strings.Contains(string(sent.body), "private") || strings.Contains(string(sent.body), "Cinema") {
				t.Fatal("watch invitation escaped its scope or leaked provider metadata")
			}
			return nativeResponse(`{"id":"1234"}`)
		}))
		if err := s.SendWatchInvite(t.Context(), 10, "here", req, func() error { return nil }); err != nil || posts != 1 {
			t.Fatalf("watch invitation to %s: posts=%d err=%v", req.ChannelID, posts, err)
		}
	}
}

func TestWatchInviteRequiresCurrentHost(t *testing.T) {
	for _, tc := range []struct{ name, before, after string }{
		{"Stage", `"flags":16`, `"flags":0`},
		{"embedded", `"flags":16`, `"flags":272`},
		{"platform", `"flags":16`, `"flags":16,"platform":"embedded"`},
		{"stream", `"type":3`, `"type":1`},
		{"listening", `"type":3`, `"type":2`},
		{"playing", `"type":3`, `"type":0`},
		{"different app", "42", "43"},
		{"different name", "Cinema", "Other"},
		{"active elsewhere", `"active":true`, `"active":false`},
		{"hidden", `"activities"`, `"hidden_activities"`},
		{"invisible", "online", "invisible"},
		{"new session", "show", "next"},
		{"new party", `"id":"party"`, `"id":"other"`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, req := watchFixture(t, strings.Replace(watchPresence, tc.before, tc.after, 1))
			if _, ok := s.st.WatchInviteSession(10, "here", req); ok {
				t.Fatal("accepted an unrelated or no longer public party")
			}
		})
	}
}

func TestWatchInviteRevocation(t *testing.T) {
	for _, tc := range []struct{ event, data string }{
		{"PRESENCE_UPDATE", gameHost},
		{"CHANNEL_UPDATE", `{"id":"201","recipients":[{"id":"12"}]}`},
		{"RELATIONSHIP_ADD", `{"id":"11","type":2,"user":{"id":"11"}}`},
		{"SESSIONS_REPLACE", `[]`},
		{"LIBRARY_APPLICATION_UPDATE", `{"application":{"id":"42","name":"Cinema"},"branch_id":"42","flags":2,"sku":{"id":"21"},"entitlements":[{"type":1,"application_id":"42","sku_id":"21"}]}`},
		{"settings", `{"status":{"status":"online","showCurrentGame":false}}`},
	} {
		t.Run(tc.event, func(t *testing.T) {
			s, req := watchFixture(t, watchPresence)
			s.rest = rest.New(requestDoerFunc(func(context.Context, *httpx.Request) (*httpx.Response, error) {
				t.Fatal("sent after revocation")
				return nil, nil
			}))
			checks := 0
			err := s.SendWatchInvite(t.Context(), 10, "here", req, func() error {
				checks++
				if checks == 2 {
					if tc.event == "settings" {
						gameInviteSettings(t, s, tc.data)
					} else if err := s.st.Apply(tc.event, json.RawMessage(tc.data)); err != nil {
						t.Fatal(err)
					}
				}
				return nil
			})
			if err == nil || checks < 2 {
				t.Fatalf("did not reject changed authority after review: checks=%d err=%v", checks, err)
			}
		})
	}
}
