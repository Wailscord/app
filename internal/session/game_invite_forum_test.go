package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/settingsproto"
)

const (
	gameForumPath  = "/channels/101/threads"
	gameForumBody  = `{"name":"Garden","auto_archive_duration":4320,"applied_tags":["81"],"message":{"content":"Play?","flags":8192}}`
	gameForumReady = `{"session_id":"here","user":{"id":"10"},"guilds":[{"id":"100","owner_id":"11",
		"roles":[{"id":"100","permissions":"68608"}],"members":[{"user_id":"10","roles":[]}],"channels":[
		{"id":"101","type":15,"flags":4194304,"game_id":"77","available_tags":[{"id":"81","name":"No Mic"}]},
		{"id":"102","type":0,"flags":4194304,"game_id":"77"}]}]}`
)

func gameInviteSettings(t *testing.T, s *Session, settings string) {
	t.Helper()
	patch, err := s.st.SettingsPatch(settingsproto.TypePreloadedUserSettings, json.RawMessage(settings))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.st.Apply("USER_SETTINGS_PROTO_UPDATE", fmt.Appendf(nil, `{"partial":true,"settings":{"type":1,"proto":%q}}`, patch)); err != nil {
		t.Fatal(err)
	}
}

func gameForumFixture(t *testing.T) (*Session, RequestOptions, url.Values) {
	t.Helper()
	s := channelTestSession(t)
	if err := s.st.Apply("READY", json.RawMessage(gameForumReady)); err != nil {
		t.Fatal(err)
	}
	gameInviteSettings(t, s, `{"status":{"status":"online","showCurrentGame":true}}`)
	if err := s.st.Apply("SESSIONS_REPLACE", json.RawMessage(invitePresence)); err != nil {
		t.Fatal(err)
	}
	var options RequestOptions
	if err := json.Unmarshal([]byte(`{"gameInvite":{"account":"10","session":"here","guild":"100","channel":"101","game":"77",
		"applicationId":"42","partyId":"party","activitySessionId":"game"}}`), &options); err != nil {
		t.Fatal(err)
	}
	return s, options, url.Values{"use_nested_fields": {"true"}}
}

func TestGameInviteForumPost(t *testing.T) {
	for _, session := range []string{"game", "here"} {
		t.Run(session, func(t *testing.T) {
			s, options, query := gameForumFixture(t)
			body := gameForumBody
			if session == "here" {
				presence := strings.Replace(invitePresence, `"session_id":"game",`, "", 1)
				if err := s.st.Apply("SESSIONS_REPLACE", json.RawMessage(presence)); err != nil {
					t.Fatal(err)
				}
				options.GameInvite.ActivitySessionID = ""
				body = `{"name":"Garden","applied_tags":[],"message":{"content":"` + strings.Repeat("\U00010400", 60) + `"}}`
			} else {
				options.MFA = &rest.MFAVerification{Ticket: "fixture", MFAType: "totp"}
			}
			posts := 0
			s.rest = rest.New(requestDoerFunc(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
				if r.Path == "/mfa/finish" {
					return nativeResponse(`{"token":"authorized"}`)
				}
				posts++
				sent := recordNativeRequest(t, r)
				want := strings.TrimSuffix(body, "}}") + `,"application_id":"42","activity":{"type":1,"session_id":"` + session + `","party_id":"party"}}}`
				if sent.method != "POST" || sent.path != gameForumPath+"?use_nested_fields=true" || sent.header.Get("Authorization") != s.token ||
					options.MFA != nil && sent.header.Get("X-Discord-MFA-Authorization") != "authorized" || string(sent.body) != want {
					t.Fatal("post changed the reviewed draft, action, or login")
				}
				return &httpx.Response{Status: 201, Body: []byte(`{"id":"112","parent_id":"101","type":11,"guild_id":"100","owner_id":"10",
					"message":{"activity":{"session_id":"private"}},"activity":{"party_id":"private"}}`)}, nil
			}))
			raw, status, err := s.Request(t.Context(), "POST", gameForumPath, query, json.RawMessage(body), options)
			var created types.Channel
			if err != nil || status != 201 || posts != 1 || strings.Contains(string(raw), "private") || json.Unmarshal(raw, &created) != nil ||
				created.ID != 112 || created.ParentID == nil || *created.ParentID != 101 || created.OwnerID != 10 || created.GuildID != 100 || created.Type != 11 {
				t.Fatalf("expected one post and a public thread response: posts=%d status=%d err=%v", posts, status, err)
			}
		})
	}
}

func TestGameInviteForumRejectsWrongScope(t *testing.T) {
	s, options, query := gameForumFixture(t)
	s.rest = rest.New(requestDoerFunc(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		t.Fatal("attempted verification or delivery for an unapproved action")
		return nil, nil
	}))
	options.MFA = &rest.MFAVerification{Ticket: "fixture", MFAType: "totp"}
	reject := func(method, path string, q url.Values, body string, opt RequestOptions) {
		t.Helper()
		if _, _, err := s.Request(t.Context(), method, path, q, json.RawMessage(body), opt); err == nil {
			t.Fatal("accepted an invalid forum invitation")
		}
	}
	reject("PATCH", gameForumPath, query, gameForumBody, options)
	reject("POST", "/channels/102/threads", query, gameForumBody, options)
	reject("POST", "/users/@me/consent", query, gameForumBody, options)
	reject("POST", gameForumPath+"?use_nested_fields=true", nil, gameForumBody, options)
	for _, q := range []url.Values{nil, {"use_nested_fields": {"false"}}, {"use_nested_fields": {"true", "true"}}, {"use_nested_fields": {"true"}, "other": {"1"}}} {
		reject("POST", gameForumPath, q, gameForumBody, options)
	}
	for _, change := range []func(*RequestOptions){
		func(o *RequestOptions) { o.Creator = &CreatorScope{Account: 10, Guild: 100, Session: "here"} },
		func(o *RequestOptions) { o.Context = json.RawMessage(`{"location":"other"}`) },
		func(o *RequestOptions) { o.Captcha = &rest.Captcha{Key: "other"} },
		func(o *RequestOptions) { o.AuditLogReason = "other" },
		func(o *RequestOptions) { o.GameInvite.Guild = "200" },
		func(o *RequestOptions) { o.GameInvite.Account = "11" },
		func(o *RequestOptions) { o.GameInvite.Session = "old" },
		func(o *RequestOptions) { o.GameInvite.Game = "42" },
		func(o *RequestOptions) { o.GameInvite.Channel = "0101" },
		func(o *RequestOptions) { o.GameInvite.ApplicationID = "77" },
		func(o *RequestOptions) { o.GameInvite.ActivitySessionID = "" },
		func(o *RequestOptions) { o.GameInvite.PartyID = "other" },
	} {
		other, invite := options, *options.GameInvite
		other.GameInvite = &invite
		change(&other)
		reject("POST", gameForumPath, query, gameForumBody, other)
	}
	for _, message := range []string{`{}`, `{"content":"  "}`, `{"content":"` + strings.Repeat("\U00010400", 60) + `x"}`,
		`{"content":"hello","activity":null}`, `{"content":"hello","application_id":"42"}`, `{"content":"hello","party_id":"other"}`,
		`{"content":"hello","attachments":[]}`, `{"content":"hello","sticker_ids":["12"]}`, `{"content":"hello","flags":32768}`,
		`{"content":"first","content":"second"}`, `{"content":"hello","secrets":{"join":"hidden"}}`} {
		reject("POST", gameForumPath, query, `{"name":"Garden","message":`+message+`}`, options)
	}
	for _, body := range []string{`{"message":{"content":"hello"}}`, `{"name":"Garden","message":{"content":"hello"},"activity":{}}`,
		strings.Replace(gameForumBody, `"81"`, `"83"`, 1), strings.Replace(gameForumBody, `"81"`, `"81","81"`, 1)} {
		reject("POST", gameForumPath, query, body, options)
	}
}

func TestGameInviteForumRechecksAfterMFA(t *testing.T) {
	for _, tc := range []struct{ name, event, data string }{
		{"lost readiness", "", ""},
		{"gateway", "READY", strings.Replace(gameForumReady, `"here"`, `"new"`, 1)},
		{"activity session", "SESSIONS_REPLACE", strings.Replace(invitePresence, `"game"`, `"restarted"`, 1)},
		{"party", "SESSIONS_REPLACE", strings.Replace(invitePresence, `"id":"party"`, `"id":"other"`, 1)},
		{"full party", "SESSIONS_REPLACE", strings.Replace(invitePresence, "[2,4]", "[4,4]", 1)},
		{"no join", "SESSIONS_REPLACE", strings.Replace(invitePresence, `"flags":2`, `"flags":0`, 1)},
		{"hidden", "SESSIONS_REPLACE", strings.Replace(invitePresence, `"activities"`, `"hidden_activities"`, 1)},
		{"disabled", "settings", `{"status":{"showCurrentGame":false}}`},
		{"invisible", "settings", `{"status":{"status":"invisible"}}`},
		{"private game", "LIBRARY_APPLICATION_UPDATE", `{"application":{"id":"42","name":"Garden"},"branch_id":"42","flags":2,"sku":{"id":"21"},"entitlements":[{"type":1,"application_id":"42","sku_id":"21"}]}`},
		{"no send", "GUILD_ROLE_UPDATE", `{"guild_id":"100","role":{"id":"100","permissions":"1024"}}`},
		{"no view", "GUILD_ROLE_UPDATE", `{"guild_id":"100","role":{"id":"100","permissions":"2048"}}`},
		{"not a member", "GUILD_MEMBER_REMOVE", `{"guild_id":"100","user":{"id":"10"}}`},
		{"wrong game", "CHANNEL_UPDATE", `{"id":"101","game_id":"78"}`},
		{"ordinary forum", "CHANNEL_UPDATE", `{"id":"101","flags":0}`},
		{"media", "CHANNEL_UPDATE", `{"id":"101","type":16}`},
		{"removed tag", "CHANNEL_UPDATE", `{"id":"101","available_tags":[]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, options, query := gameForumFixture(t)
			options.MFA = &rest.MFAVerification{Ticket: "fixture", MFAType: "totp"}
			calls := 0
			s.rest = rest.New(requestDoerFunc(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
				calls++
				if r.Path != "/mfa/finish" {
					t.Fatal("posted after the reviewed scope changed")
				}
				switch tc.event {
				case "":
					s.ready.Store(false)
				case "settings":
					gameInviteSettings(t, s, tc.data)
				default:
					if err := s.st.Apply(tc.event, json.RawMessage(tc.data)); err != nil {
						t.Fatal(err)
					}
				}
				return nativeResponse(`{"token":"authorized"}`)
			}))
			if _, _, err := s.Request(t.Context(), "POST", gameForumPath, query, json.RawMessage(gameForumBody), options); err == nil || calls != 1 {
				t.Fatalf("expected rejection after verification: calls=%d err=%v", calls, err)
			}
		})
	}
}

func TestGameInviteForumAPIError(t *testing.T) {
	for _, code := range []int{10020, 60003, 50035} {
		s, options, query := gameForumFixture(t)
		posts := 0
		s.rest = rest.New(requestDoerFunc(func(context.Context, *httpx.Request) (*httpx.Response, error) {
			posts++
			return nil, &httpx.APIError{Status: 400, Code: code, Message: "private", Errors: json.RawMessage(`{"activity":"private"}`),
				Body: []byte(`{"activity":{"party_id":"private"},"mfa":{"ticket":"fixture","methods":[{"type":"totp","activity":"private"}]}}`)}
		}))
		raw, status, err := s.Request(t.Context(), "POST", gameForumPath, query, json.RawMessage(gameForumBody), options)
		api, ok := errors.AsType[*httpx.APIError](err)
		want := fmt.Sprintf(`{"code":%d}`, code)
		if code == 60003 {
			want = `{"code":60003,"mfa":{"ticket":"fixture","methods":[{"type":"totp"}]}}`
		}
		if !ok || posts != 1 || raw != nil || status != 400 || api.Status != 400 || api.Code != code || string(api.Body) != want || api.Errors != nil || api.Message != "" {
			t.Fatalf("code %d: error details leaked, were lost, or caused a retry", code)
		}
	}
}

func TestGameInviteForumRejectsOrdinarySend(t *testing.T) {
	s, _, _ := gameForumFixture(t)
	req := prepareGameRequest(t, s, 101)
	s.rest = rest.New(requestDoerFunc(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		t.Fatal("sent a chat invitation directly to a forum")
		return nil, nil
	}))
	for range 2 {
		if err := s.SendGameInvite(t.Context(), 10, "here", req, func() error { return nil }); err == nil {
			t.Fatal("accepted a forum as a chat destination")
		}
		req.MessageID, req.Audience = 0, &state.GameInviteAudience{GuildID: 100, Type: types.ChannelGuildForum}
	}
}
