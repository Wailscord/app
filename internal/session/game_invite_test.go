package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	invitePresence = `[{"active":true,"status":"online","session_id":"here","activities":[{"application_id":"42","session_id":"game","flags":2,"party":{"id":"party","size":[2,4]},"secrets":{"join":"never-forward"}}]}]`
	inviteSharing  = `{"status":{"status":"online","showCurrentGame":true}}`
)

func prepareGameRequest(t *testing.T, s *Session, channel snowflake.ID) state.GameInviteRequest {
	t.Helper()
	id := snowflake.FromTime(time.Now().Add(-time.Minute))
	row := fmt.Sprintf(`{"id":"%s","channel_id":"%s","author":{"id":"11"},"application":{"id":"42"},"activity":{"type":5,"party_id":"party","session_id":"forged"}}`, id, channel)
	if err := s.st.Apply("MESSAGE_CREATE", json.RawMessage(row)); err != nil {
		t.Fatal(err)
	}
	if err := s.st.Apply("SESSIONS_REPLACE", json.RawMessage(invitePresence)); err != nil {
		t.Fatal(err)
	}
	return state.GameInviteRequest{ChannelID: channel, MessageID: id, ApplicationID: 42, PartyID: "party", ActivitySessionID: "game"}
}

const gameHost = `{"user":{"id":"11"},"status":"online","activities":[{"application_id":"42","type":0,"session_id":"remote","flags":2,"party":{"id":"party","size":[2,4]},"secrets":{"join":"private"}}]}`

func TestGameInviteAskToJoin(t *testing.T) {
	const dm = `{"id":"201","type":1,"recipients":[{"id":"11"}]}`
	for _, tc := range []struct {
		name, response, event, data string
		wantSend                    bool
	}{
		{"existing DM", dm, "", "", true},
		{"new DM", `{"id":"211","type":1,"recipient_ids":["11"]}`, "", "", true},
		{"group", `{"id":"211","type":3,"recipient_ids":["11"]}`, "", "", false},
		{"different peer", `{"id":"211","type":1,"recipients":[{"id":"12"}]}`, "", "", false},
		{"conflicting recipient", `{"id":"201","type":1,"recipient_ids":["11"],"recipients":[{"id":"12"}]}`, "", "", false},
		{"missing recipient", `{"id":"201","type":1}`, "", "", false},
		{"message request", `{"id":"201","type":1,"recipient_ids":["11"],"is_message_request":true}`, "", "", false},
		{"cached guild", `{"id":"101","type":1,"recipient_ids":["11"]}`, "", "", false},
		{"blocked during DM lookup", dm, "RELATIONSHIP_ADD", `{"id":"11","type":2,"user":{"id":"11"}}`, false},
		{"host stopped", dm, "PRESENCE_UPDATE", `{"user":{"id":"11"},"status":"offline"}`, false},
		{"party changed", dm, "PRESENCE_UPDATE", strings.Replace(gameHost, `"id":"party"`, `"id":"new"`, 1), false},
		{"host restarted", dm, "PRESENCE_UPDATE", strings.Replace(gameHost, "remote", "new", 1), false},
		{"joined elsewhere", dm, "SESSIONS_REPLACE", invitePresence, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := channelTestSession(t)
			if err := s.st.Apply("PRESENCE_UPDATE", json.RawMessage(gameHost)); err != nil {
				t.Fatal(err)
			}
			calls := 0
			s.rest = rest.New(requestDoerFunc(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
				calls++
				sent := recordNativeRequest(t, r)
				if sent.method != "POST" || sent.header.Get("Authorization") != s.token {
					t.Fatal("wrong login or method")
				}
				if calls == 1 {
					if sent.path != "/users/@me/channels" || string(sent.body) != `{"recipients":["11"]}` {
						t.Fatal("did not resolve exactly the approved host")
					}
					if tc.event != "" {
						if err := s.st.Apply(tc.event, json.RawMessage(tc.data)); err != nil {
							t.Fatal(err)
						}
					}
					return nativeResponse(tc.response)
				}
				channel := "201"
				if tc.name == "new DM" {
					channel = "211"
				}
				if calls != 2 || !tc.wantSend || sent.path != "/channels/"+channel+"/messages" ||
					!strings.Contains(string(sent.body), `"activity":{"type":5,"session_id":"remote","party_id":"party"}`) ||
					strings.Contains(string(sent.body), "private") || strings.Contains(string(sent.body), "here") {
					t.Fatal("sent to an unapproved DM, retried, or used the wrong activity")
				}
				return nativeResponse(`{"id":"1234"}`)
			}))
			target := state.GameJoinTarget{UserID: 11, ApplicationID: 42, PartyID: "party", ActivitySessionID: "remote"}
			got, err := s.AskToJoinGame(t.Context(), 10, "here", target, func() error { return nil })
			if tc.wantSend {
				if err != nil || calls != 2 || string(got) != tc.response {
					t.Fatalf("failed to return the host DM: calls=%d err=%v", calls, err)
				}
			} else if err == nil || calls != 1 || got != nil {
				t.Fatalf("stale or conflicting DM: calls=%d err=%v", calls, err)
			}
		})
	}
}

func TestGameInviteDirectJoin(t *testing.T) {
	s := channelTestSession(t)
	target := state.GameJoinTarget{UserID: 11, ApplicationID: 42, PartyID: "party", ActivitySessionID: "remote"}
	apply := func(event, data string) {
		t.Helper()
		if err := s.st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	now := time.UnixMilli(snowflake.Epoch + 10_000_000)
	id := snowflake.FromTime(now.Add(-2 * time.Hour))
	profile := func() bool { return s.st.GameJoinAccess(10, "here", target, 0, 0, now) }
	invite := func() bool { return s.st.GameJoinAccess(10, "here", target, 101, id, now) }
	apply("PRESENCE_UPDATE", gameHost)
	if profile() || invite() {
		t.Fatal("presence alone granted access")
	}
	row := fmt.Sprintf(`{"id":"%s","channel_id":"101","author":{"id":"11"},"application":{"id":"42"},"activity":{"type":1,"party_id":"party"}}`, id)
	apply("MESSAGE_CREATE", row)
	if !invite() || profile() || s.st.GameJoinAccess(10, "here", target, 101, id, now.Add(time.Millisecond)) ||
		s.st.GameJoinAccess(10, "here", target, 201, id, now) || s.st.GameJoinAccess(10, "other", target, 101, id, now) {
		t.Fatal("invitation escaped its channel, account session or two-hour lifetime")
	}
	for _, change := range [][2]string{{`"id":"11"`, `"id":"12"`}, {`"type":1`, `"type":5`}, {`"party"`, `"other"`}} {
		apply("MESSAGE_CREATE", strings.Replace(row, change[0], change[1], 1))
		if invite() {
			t.Fatal("used the wrong invitation, author or party")
		}
	}
	apply("MESSAGE_CREATE", row)
	apply("PRESENCE_UPDATE", strings.Replace(gameHost, `"flags":2`, `"flags":66`, 1))
	if profile() {
		t.Fatal("a non-friend received the friends grant")
	}
	apply("RELATIONSHIP_ADD", `{"id":"11","type":1,"user":{"id":"11"}}`)
	if !profile() || s.st.CanAskToJoin(10, "here", target, nil) {
		t.Fatal("friends grant should select join, not send a request")
	}
	apply("PRESENCE_UPDATE", strings.Replace(gameHost, `"flags":2`, `"flags":834`, 1))
	frame := target
	frame.Embedded = true
	if profile() || !s.st.GameJoinAccess(10, "here", frame, 0, 0, now) {
		t.Fatal("an activity that runs in a frame was treated as a local game")
	}
	apply("PRESENCE_UPDATE", strings.Replace(gameHost, `"flags":2`, `"flags":130`, 1))
	if profile() || s.st.GameJoinAccess(10, "here", frame, 0, 0, now) {
		t.Fatal("granted a voice-only party to an absent peer")
	}
	apply("VOICE_STATE_UPDATE", `{"guild_id":"100","channel_id":"102","user_id":"10","session_id":"here"}`)
	apply("VOICE_STATE_UPDATE", `{"guild_id":"100","channel_id":"102","user_id":"11","session_id":"remote"}`)
	if profile() {
		t.Fatal("unknown guild size granted voice privacy")
	}
	apply("GUILD_UPDATE", `{"id":"100","member_count":99}`)
	if !profile() || !s.st.GameJoinAccess(10, "here", target, 102, 0, now) || s.st.GameJoinAccess(10, "here", target, 101, 0, now) {
		t.Fatal("profile join did not respect the selected voice channel")
	}
	apply("GUILD_UPDATE", `{"id":"100","member_count":100}`)
	if profile() {
		t.Fatal("voice grant crossed 100-member threshold")
	}
	apply("GUILD_UPDATE", `{"id":"100","member_count":50,"features":["COMMUNITY"]}`)
	if profile() {
		t.Fatal("community guild granted voice access")
	}
	apply("PRESENCE_UPDATE", strings.Replace(gameHost, "[2,4]", "[4,4]", 1))
	if invite() || profile() {
		t.Fatal("full party remained joinable")
	}
	apply("PRESENCE_UPDATE", gameHost)
	if !invite() {
		t.Fatal("expected original invitation to remain live")
	}
	apply("MESSAGE_DELETE", fmt.Sprintf(`{"channel_id":"101","id":"%s"}`, id))
	if invite() {
		t.Fatal("deleted invitation granted access")
	}
}

func TestGameInviteRejectsUnconfirmedHost(t *testing.T) {
	s := channelTestSession(t)
	s.rest = rest.New(requestDoerFunc(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		t.Fatal("opened a DM for an ineligible activity")
		return nil, nil
	}))
	target := state.GameJoinTarget{UserID: 11, ApplicationID: 42, PartyID: "party", ActivitySessionID: "remote"}
	for _, data := range []string{
		strings.Replace(gameHost, "activities", "hidden_activities", 1),
		strings.Replace(gameHost, "online", "invisible", 1),
		strings.Replace(gameHost, `"flags":2`, `"flags":258`, 1),
		strings.Replace(gameHost, `"type":0`, `"type":2`, 1),
		strings.Replace(gameHost, `"flags":2`, `"flags":2,"platform":"ios"`, 1),
		strings.Replace(gameHost, `"flags":2`, `"flags":2,"platform":"embedded","supported_platforms":["desktop"]`, 1),
		strings.Replace(gameHost, "remote", "", 1),
	} {
		if err := s.st.Apply("PRESENCE_UPDATE", json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
		if _, err := s.AskToJoinGame(t.Context(), 10, "here", target, func() error { return nil }); err == nil {
			t.Fatal("accepted an unavailable host")
		}
	}
}
func TestGameInviteReply(t *testing.T) {
	for _, channel := range []snowflake.ID{101, 201} {
		s := channelTestSession(t)
		req := prepareGameRequest(t, s, channel)
		posts := 0
		s.rest = rest.New(requestDoerFunc(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
			posts++
			sent := recordNativeRequest(t, r)
			if sent.method != "POST" || sent.path != "/channels/"+channel.String()+"/messages" || sent.header.Get("Authorization") != s.token ||
				!strings.Contains(string(sent.body), `"activity":{"type":1,"session_id":"game","party_id":"party"}`) ||
				strings.Contains(string(sent.body), "never-forward") || strings.Contains(string(sent.body), "forged") {
				t.Fatal("invitation used the wrong chat, login or session, or forwarded private presence data")
			}
			return nativeResponse(`{"id":"1234"}`)
		}))
		if err := s.SendGameInvite(t.Context(), 10, "here", req, func() error { return nil }); err != nil || posts != 1 {
			t.Fatalf("reply in %s: posts=%d err=%v", channel, posts, err)
		}
	}
}

func TestGameInviteComposer(t *testing.T) {
	for _, tc := range []struct {
		channel  snowflake.ID
		audience state.GameInviteAudience
	}{
		{101, state.GameInviteAudience{GuildID: 100}},
		{201, state.GameInviteAudience{Type: 1, RecipientIDs: []snowflake.ID{11}}},
	} {
		s := channelTestSession(t)
		if err := s.st.Apply("SESSIONS_REPLACE", json.RawMessage(invitePresence)); err != nil {
			t.Fatal(err)
		}
		req := state.GameInviteRequest{ChannelID: tc.channel, Audience: &tc.audience, ApplicationID: 42, PartyID: "party", ActivitySessionID: "game"}
		if _, ok := s.st.GameInviteSession(10, "here", req, time.Now()); ok {
			t.Fatal("advertised a game without a sharing preference")
		}
		gameInviteSettings(t, s, inviteSharing)
		posts := 0
		s.rest = rest.New(requestDoerFunc(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
			posts++
			sent := recordNativeRequest(t, r)
			body := string(sent.body)
			if sent.method != "POST" || sent.path != "/channels/"+tc.channel.String()+"/messages" || sent.header.Get("Authorization") != s.token ||
				!strings.Contains(body, `"activity":{"type":1,"session_id":"game","party_id":"party"}`) ||
				strings.Contains(body, "never-forward") || strings.Contains(body, "audience") || strings.Contains(body, "message_reference") {
				t.Fatal("composer sent the wrong audience or non-public metadata")
			}
			return nativeResponse(`{"id":"1234"}`)
		}))
		if err := s.SendGameInvite(t.Context(), 10, "here", req, func() error { return nil }); err != nil || posts != 1 {
			t.Fatalf("composer in %s: posts=%d err=%v", tc.channel, posts, err)
		}
	}
}

func TestGameInviteComposerRejectsChangedDestination(t *testing.T) {
	s := channelTestSession(t)
	gameInviteSettings(t, s, inviteSharing)
	const group = `{"id":"202","type":3,"recipients":[{"id":"11"},{"id":"12"}]}`
	if err := s.st.Apply("CHANNEL_CREATE", json.RawMessage(group)); err != nil {
		t.Fatal(err)
	}
	req := prepareGameRequest(t, s, 202)
	req.Audience = &state.GameInviteAudience{Type: 3, RecipientIDs: []snowflake.ID{11, 12}}
	allowed := func() bool {
		_, ok := s.st.GameInviteSession(10, "here", req, time.Now())
		return ok
	}
	if allowed() {
		t.Fatal("accepted both a composer destination and a reply")
	}
	req.MessageID = 0
	if !allowed() {
		t.Fatal("rejected the reviewed group DM")
	}
	if err := s.st.Apply("CHANNEL_UPDATE", json.RawMessage(strings.Replace(group, `"12"`, `"13"`, 1))); err != nil {
		t.Fatal(err)
	}
	if allowed() {
		t.Fatal("sent to a replacement group member")
	}
	req.Audience = nil
	if allowed() {
		t.Fatal("a missing request became a composer invitation")
	}
	req.ChannelID, req.Audience = 101, &state.GameInviteAudience{GuildID: 999}
	if allowed() {
		t.Fatal("accepted a different server")
	}
	req.ChannelID, req.Audience = 201, &state.GameInviteAudience{Type: 1, RecipientIDs: []snowflake.ID{11}}
	if err := s.st.Apply("RELATIONSHIP_ADD", json.RawMessage(`{"id":"11","type":2,"user":{"id":"11"}}`)); err != nil {
		t.Fatal(err)
	}
	if allowed() {
		t.Fatal("accepted a blocked DM")
	}
}

func directGameInviteFixture(t *testing.T) (*Session, state.GameInviteRequest) {
	t.Helper()
	s := channelTestSession(t)
	gameInviteSettings(t, s, inviteSharing)
	if err := s.st.Apply("SESSIONS_REPLACE", json.RawMessage(invitePresence)); err != nil {
		t.Fatal(err)
	}
	return s, state.GameInviteRequest{ChannelID: 201, Audience: &state.GameInviteAudience{Type: 1, RecipientIDs: []snowflake.ID{11}},
		ApplicationID: 42, PartyID: "party", ActivitySessionID: "game"}
}

func TestGameInviteDirectEligibility(t *testing.T) {
	replace := func(old, next string) string { return strings.Replace(invitePresence, old, next, 1) }
	for _, tc := range []struct {
		name, event, data string
		want              bool
	}{
		{"sharing disabled", "settings", `{"status":{"status":"online","showCurrentGame":false}}`, false},
		{"invisible account", "settings", `{"status":{"status":"invisible","showCurrentGame":true}}`, false},
		{"private game", "LIBRARY_APPLICATION_UPDATE", `{"application":{"id":"42","name":"Garden"},"branch_id":"42","flags":2,"sku":{"id":"21"},"entitlements":[{"type":1,"application_id":"42","sku_id":"21"}]}`, false},
		{"invisible session", "SESSIONS_REPLACE", replace("online", "invisible"), false},
		{"offline session", "SESSIONS_REPLACE", replace("online", "offline"), false},
		{"inactive session", "SESSIONS_REPLACE", replace(`"active":true`, `"active":false`), false},
		{"mobile only", "SESSIONS_REPLACE", replace(`"flags":2`, `"flags":2,"platform":"ios"`), false},
		{"cross-platform", "SESSIONS_REPLACE", replace(`"flags":2`, `"flags":2,"platform":"ios","supported_platforms":["desktop"]`), true},
		{"embedded platform", "SESSIONS_REPLACE", replace(`"flags":2`, `"flags":2,"platform":"embedded","supported_platforms":["desktop"]`), false},
		{"recipient replaced", "CHANNEL_UPDATE", `{"id":"201","recipients":[{"id":"12"}]}`, false},
		{"request", "CHANNEL_UPDATE", `{"id":"201","is_message_request":true}`, false},
		{"spam", "CHANNEL_UPDATE", `{"id":"201","is_spam":true}`, false},
		{"managed", "CHANNEL_UPDATE", `{"id":"201","managed":true}`, false},
		{"bot", "CHANNEL_UPDATE", `{"id":"201","recipients":[{"id":"11","bot":true}]}`, false},
		{"system", "CHANNEL_UPDATE", `{"id":"201","recipients":[{"id":"11","system":true}]}`, false},
		{"incoming", "RELATIONSHIP_ADD", `{"id":"11","type":3}`, false},
		{"outgoing", "RELATIONSHIP_ADD", `{"id":"11","type":4}`, false},
		{"stranger request", "RELATIONSHIP_ADD", `{"id":"11","type":5,"stranger_request":true}`, false},
		{"same party", "PRESENCE_UPDATE", gameHost, false},
		{"other game", "PRESENCE_UPDATE", strings.Replace(gameHost, `"42"`, `"43"`, 1), true},
		{"other party", "PRESENCE_UPDATE", strings.Replace(gameHost, `"id":"party"`, `"id":"other"`, 1), true},
		{"not playing", "PRESENCE_UPDATE", strings.Replace(gameHost, `"type":0`, `"type":2`, 1), true},
		{"hidden party", "PRESENCE_UPDATE", strings.Replace(gameHost, `"activities"`, `"hidden_activities"`, 1), true},
		{"invisible peer", "PRESENCE_UPDATE", strings.Replace(gameHost, "online", "invisible", 1), true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, req := directGameInviteFixture(t)
			if id, ok := s.st.GameInviteSession(10, "here", req, time.Now()); !ok || id != "game" {
				t.Fatalf("initial invitation = (%q, %t), want game, true", id, ok)
			}
			if tc.event == "settings" {
				gameInviteSettings(t, s, tc.data)
			} else if err := s.st.Apply(tc.event, json.RawMessage(tc.data)); err != nil {
				t.Fatal(err)
			}
			if id, ok := s.st.GameInviteSession(10, "here", req, time.Now()); ok != tc.want || !ok && id != "" {
				t.Fatalf("invitation after %s = (%q, %t), want allowed = %t", tc.event, id, ok, tc.want)
			}
		})
	}
}

func TestGameInvitePeerJoinsDuringDocumentCheck(t *testing.T) {
	s, req := directGameInviteFixture(t)
	s.rest = rest.New(requestDoerFunc(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		t.Fatal("posted after the recipient joined the party")
		return nil, nil
	}))
	checks := 0
	err := s.SendGameInvite(t.Context(), 10, "here", req, func() error {
		checks++
		if checks == 2 {
			if err := s.st.Apply("PRESENCE_UPDATE", json.RawMessage(gameHost)); err != nil {
				t.Fatal(err)
			}
		}
		return nil
	})
	if err == nil || checks < 2 {
		t.Fatalf("invite after recipient joined: checks=%d err=%v", checks, err)
	}
}

func TestGameInviteSendRefusal(t *testing.T) {
	s := channelTestSession(t)
	req := prepareGameRequest(t, s, 201)
	posts := 0
	s.rest = rest.New(requestDoerFunc(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
		posts++
		return nil, &httpx.APIError{Status: 503, Message: "busy"}
	}))
	valid := func() error { return nil }
	if err := s.SendGameInvite(t.Context(), 10, "here", req, valid); err == nil || posts != 1 {
		t.Fatalf("failed invite retried or accepted: posts=%d err=%v", posts, err)
	}
	if err := s.st.Apply("RELATIONSHIP_ADD", json.RawMessage(`{"id":"11","type":2,"user":{"id":"11"}}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.SendGameInvite(t.Context(), 10, "here", req, valid); err == nil || posts != 1 {
		t.Fatal("sent to a blocked requester")
	}
}

func TestGameInviteReadOnlyChannel(t *testing.T) {
	s := channelTestSession(t)
	const readOnly = `{"session_id":"here","user":{"id":"10"},"guilds":[{"id":"100","owner_id":"11",
		"roles":[{"id":"100","permissions":"66560"}],"members":[{"user_id":"10","roles":[]}],"channels":[{"id":"101","type":0}]}]}`
	if err := s.st.Apply("READY", json.RawMessage(readOnly)); err != nil {
		t.Fatal(err)
	}
	gameInviteSettings(t, s, inviteSharing)
	req := prepareGameRequest(t, s, 101)
	if _, ok := s.st.GameInviteSession(10, "here", req, time.Now()); ok {
		t.Fatal("granted a write with only view and history permissions")
	}
	composer := req
	composer.MessageID, composer.Audience = 0, &state.GameInviteAudience{GuildID: 100}
	if _, ok := s.st.GameInviteSession(10, "here", composer, time.Now()); ok {
		t.Fatal("granted a composer invitation without send permission")
	}
	if err := s.st.Apply("GUILD_ROLE_UPDATE", json.RawMessage(`{"guild_id":"100","role":{"id":"100","permissions":"68608"}}`)); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.st.GameInviteSession(10, "here", req, time.Now()); !ok {
		t.Fatal("did not pick up a send grant")
	}
}

func TestGameInviteRejectsStaleRequest(t *testing.T) {
	s := channelTestSession(t)
	req := prepareGameRequest(t, s, 201)
	s.rest = rest.New(requestDoerFunc(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		t.Fatal("sent an invitation after the approval changed")
		return nil, nil
	}))
	valid := func() error { return nil }
	for _, change := range []func(*state.GameInviteRequest){
		func(r *state.GameInviteRequest) { r.ApplicationID++ },
		func(r *state.GameInviteRequest) { r.ChannelID = 101 },
		func(r *state.GameInviteRequest) { r.MessageID++ },
		func(r *state.GameInviteRequest) { r.PartyID = "old" },
		func(r *state.GameInviteRequest) { r.ActivitySessionID = "forged" },
	} {
		other := req
		change(&other)
		if err := s.SendGameInvite(t.Context(), 10, "here", other, valid); err == nil {
			t.Fatal("accepted different request or session")
		}
	}
	until := req.MessageID.Timestamp().Add(2 * time.Hour)
	if _, ok := s.st.GameInviteSession(10, "here", req, until); !ok {
		t.Fatal("expired the request at the inclusive boundary")
	}
	if _, ok := s.st.GameInviteSession(10, "here", req, until.Add(time.Millisecond)); ok {
		t.Fatal("accepted an expired request")
	}
	if err := s.SendGameInvite(t.Context(), 10, "here", req, func() error { return context.Canceled }); !errors.Is(err, context.Canceled) {
		t.Fatal("ignored document revocation")
	}
	if err := s.SendGameInvite(t.Context(), 10, "old", req, valid); err == nil {
		t.Fatal("accepted another gateway session")
	}
	if err := s.SendGameInvite(t.Context(), 10, "here", req, func() error {
		return s.st.Apply("MESSAGE_DELETE", fmt.Appendf(nil, `{"channel_id":"201","id":"%s"}`, req.MessageID))
	}); err == nil {
		t.Fatal("accepted a deleted request")
	}
}

func TestGameInviteActivityChanges(t *testing.T) {
	s := channelTestSession(t)
	gameInviteSettings(t, s, inviteSharing)
	req := prepareGameRequest(t, s, 101)
	change := func(before, after string) {
		t.Helper()
		if err := s.st.Apply("SESSIONS_REPLACE", json.RawMessage(strings.Replace(invitePresence, before, after, 1))); err != nil {
			t.Fatal(err)
		}
	}
	for _, edit := range [][2]string{
		{`"activities"`, `"hidden_activities"`}, {`[2,4]`, `[4,4]`}, {`[2,4]`, `[-1,4]`}, {`[2,4]`, `[]`},
		{`"flags":2`, `"flags":0`}, {`"id":"party"`, `"id":"other"`}, {`"game"`, `"new"`},
		{`"flags":2`, `"flags":258`}, {`"flags":2`, `"flags":2,"type":2`},
		{`[{"active":true`, `[{"active":true,"activities":[]},{"active":false`},
	} {
		change(edit[0], edit[1])
		if _, ok := s.st.GameInviteSession(10, "here", req, time.Now()); ok {
			t.Errorf("approved after changing %s to %s", edit[0], edit[1])
		}
		composer := req
		composer.MessageID, composer.Audience = 0, &state.GameInviteAudience{GuildID: 100}
		if _, ok := s.st.GameInviteSession(10, "here", composer, time.Now()); ok {
			t.Errorf("composer approved after changing %s to %s", edit[0], edit[1])
		}
	}
	change(`"session_id":"game",`, "")
	req.ActivitySessionID = ""
	if session, ok := s.st.GameInviteSession(10, "here", req, time.Now()); !ok || session != "here" {
		t.Fatal("did not fill an omitted activity session from the current gateway")
	}
	if err := s.st.Apply("CHANNEL_DELETE", json.RawMessage(`{"id":"101","guild_id":"100"}`)); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.st.GameInviteSession(10, "here", req, time.Now()); ok {
		t.Fatal("accepted a deleted channel")
	}
}
