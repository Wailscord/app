package state

import (
	"encoding/json"
	"strings"
	"testing"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	inviteTrack = "0123456789abCDefGHijKL"
	inviteSong  = `{"type":2,"name":"Spotify","flags":48,"party":{"id":"spotify:10"},"sync_id":"` + inviteTrack + `","session_id":"music_1"}`
	inviteSelf  = `{"active":true,"status":"online","activities":[` + inviteSong + `]}`
)

func spotifyInviteFixture(t *testing.T) (*State, SpotifyInviteRequest) {
	t.Helper()
	s := New()
	apply(t, s, "READY", `{"user":{"id":"10"},"session_id":"here","sessions":[`+inviteSelf+`],
		"private_channels":[{"id":"201","type":1,"recipients":[{"id":"11"}]},
		{"id":"202","type":3,"recipients":[{"id":"11"},{"id":"12"}]}],
		"guilds":[{"id":"100","owner_id":"20","members":[{"user_id":"10"}],
		"roles":[{"id":"100","permissions":"3072"}],"channels":[{"id":"101","type":0}]}]}`)
	return s, SpotifyInviteRequest{ChannelID: 201, Audience: GameInviteAudience{Type: types.ChannelDM, RecipientIDs: []snowflake.ID{11}},
		SyncID: inviteTrack, ActivitySessionID: "music_1"}
}

func TestSpotifyInviteSession(t *testing.T) {
	s, req := spotifyInviteFixture(t)
	for _, tc := range []struct {
		account snowflake.ID
		gateway string
	}{{0, "here"}, {11, "here"}, {10, "old"}, {10, ""}} {
		if id, ok := s.SpotifyInviteSession(tc.account, tc.gateway, req); ok || id != "" {
			t.Fatalf("session resolved for wrong login %+v", tc)
		}
	}
	replace := func(old, next string) string { return strings.Replace(inviteSelf, old, next, 1) }
	const withoutID = `,"session_id":"music_1"`
	const emptyActive = `{"active":true,"status":"online","activities":[]}`
	for _, tc := range []struct {
		name, rows, reviewed, want string
	}{
		{"active after other device", `{"status":"offline"},` + inviteSelf, "music_1", "music_1"},
		{"first without active marker", replace(`"active":true,`, ""), "music_1", "music_1"},
		{"sync without play", replace("48", "16"), "music_1", "music_1"},
		{"idle", replace("online", "idle"), "music_1", "music_1"},
		{"busy", replace("online", "dnd"), "music_1", "music_1"},
		{"missing session", replace(withoutID, ""), "", "here"},
		{"null session", replace(`"music_1"`, "null"), "", "here"},
		{"lost session", replace(withoutID, ""), "music_1", ""},
		{"gained session", inviteSelf, "", ""},
		{"rotated session", inviteSelf, "old", ""},
		{"explicit empty", replace("music_1", ""), "", ""},
		{"malformed session", replace("music_1", "one/two"), "one/two", ""},
		{"wrong session type", replace(`"music_1"`, "12"), "", ""},
		{"inactive only", replace(`"active":true`, `"active":false`) + `,` + emptyActive, "music_1", ""},
		{"second active", emptyActive + `,` + inviteSelf, "music_1", ""},
		{"hidden", replace(`"activities"`, `"hidden_activities"`), "music_1", ""},
		{"invisible", replace("online", "invisible"), "music_1", ""},
		{"offline", replace("online", "offline"), "music_1", ""},
		{"unknown status", replace("online", ""), "music_1", ""},
		{"another host", replace("spotify:10", "spotify:11"), "music_1", ""},
		{"another app", replace(`"type":2`, `"type":2,"application_id":"42"`), "music_1", ""},
		{"embedded platform", replace(`"type":2`, `"type":2,"platform":"embedded"`), "music_1", ""},
		{"embedded flag", replace("48", "304"), "music_1", ""},
		{"play only", replace("48", "32"), "music_1", ""},
		{"not listening", replace(`"type":2`, `"type":0`), "music_1", ""},
		{"other player", replace("Spotify", "Radio"), "music_1", ""},
		{"changed track", replace(inviteTrack, strings.Repeat("a", 22)), "music_1", ""},
		{"cleared", "", "music_1", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			apply(t, s, "SESSIONS_REPLACE", "["+tc.rows+"]")
			r := req
			r.ActivitySessionID = tc.reviewed
			if id, ok := s.SpotifyInviteSession(10, "here", r); id != tc.want || ok != (tc.want != "") {
				t.Fatalf("SpotifyInviteSession = (%q, %t), want (%q, %t)", id, ok, tc.want, tc.want != "")
			}
		})
	}
	for _, track := range []string{"", inviteTrack[:21], inviteTrack + "a", inviteTrack[:21] + "-"} {
		apply(t, s, "SESSIONS_REPLACE", "["+replace(inviteTrack, track)+"]")
		req.SyncID = track
		if id, ok := s.SpotifyInviteSession(10, "here", req); ok || id != "" {
			t.Fatalf("accepted invalid track %q in both review and presence", track)
		}
	}
}

func TestSpotifyInviteStatusSetting(t *testing.T) {
	s, req := spotifyInviteFixture(t)
	for _, status := range []string{"invisible", "offline", "online"} {
		patch, err := s.SettingsPatch(1, json.RawMessage(`{"status":{"status":"`+status+`","showCurrentGame":false}}`))
		if err != nil {
			t.Fatal(err)
		}
		apply(t, s, "USER_SETTINGS_PROTO_UPDATE", `{"settings":{"type":1,"proto":"`+patch+`"},"partial":true}`)
		if _, ok := s.SpotifyInviteSession(10, "here", req); ok != (status == "online") {
			t.Fatalf("status %q with game sharing disabled: allowed = %t", status, ok)
		}
	}
}

func TestSpotifyInvitePeerParty(t *testing.T) {
	s, req := spotifyInviteFixture(t)
	update := func(activity string, want bool) {
		t.Helper()
		apply(t, s, "PRESENCE_UPDATE", `{"user_id":"11","status":"online","activities":[`+activity+`]}`)
		if _, ok := s.SpotifyInviteSession(10, "here", req); ok != want {
			t.Fatalf("peer activity %s: allowed = %t, want %t", activity, ok, want)
		}
	}
	update(strings.Replace(inviteSong, "spotify:10", "spotify:11", 1), true)
	update(strings.Replace(inviteSong, inviteTrack, strings.Repeat("b", 22), 1), false)
	update("", true)
}

func TestSpotifyInviteAudience(t *testing.T) {
	for _, tc := range []struct {
		name        string
		channel     snowflake.ID
		event, data string
	}{
		{"recipient replaced", 201, "CHANNEL_UPDATE", `{"id":"201","recipient_ids":["12"]}`},
		{"message request", 201, "CHANNEL_UPDATE", `{"id":"201","is_message_request":true}`},
		{"spam", 201, "CHANNEL_UPDATE", `{"id":"201","is_spam":true}`},
		{"stranger", 201, "RELATIONSHIP_ADD", `{"id":"11","type":5,"stranger_request":true}`},
		{"pending", 201, "RELATIONSHIP_ADD", `{"id":"11","type":3}`},
		{"blocked", 201, "RELATIONSHIP_ADD", `{"id":"11","type":2}`},
		{"system", 201, "CHANNEL_UPDATE", `{"id":"201","recipients":[{"id":"11","system":true}]}`},
		{"bot in group", 202, "CHANNEL_UPDATE", `{"id":"202","recipients":[{"id":"11"},{"id":"12","bot":true}]}`},
		{"ignored in group", 202, "RELATIONSHIP_ADD", `{"id":"12","type":1,"user_ignored":true}`},
		{"group changed", 202, "CHANNEL_UPDATE", `{"id":"202","recipients":[{"id":"11"},{"id":"13"}]}`},
		{"managed", 202, "CHANNEL_UPDATE", `{"id":"202","managed":true}`},
		{"read only", 101, "CHANNEL_UPDATE", `{"id":"101","permission_overwrites":[{"id":"10","type":1,"deny":"2048"}]}`},
		{"lost membership", 101, "GUILD_MEMBER_REMOVE", `{"guild_id":"100","user":{"id":"10"}}`},
		{"screening", 101, "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user":{"id":"10"},"pending":true}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, req := spotifyInviteFixture(t)
			req.ChannelID = tc.channel
			switch tc.channel {
			case 101:
				req.Audience = GameInviteAudience{Type: types.ChannelGuildText, GuildID: 100}
			case 202:
				req.Audience = GameInviteAudience{Type: types.ChannelGroupDM, RecipientIDs: []snowflake.ID{11, 12}}
			}
			if id, ok := s.SpotifyInviteSession(10, "here", req); !ok || id != "music_1" {
				t.Fatalf("initial invitation = (%q, %t), want music_1, true", id, ok)
			}
			apply(t, s, tc.event, tc.data)
			if id, ok := s.SpotifyInviteSession(10, "here", req); ok || id != "" {
				t.Fatalf("invitation after %s = (%q, %t), want denial", tc.event, id, ok)
			}
		})
	}
}
