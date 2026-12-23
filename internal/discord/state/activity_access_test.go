package state

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestActivityChannelAccess(t *testing.T) {
	s := New()
	const grants = types.PermViewChannel | types.PermUseEmbeddedActivities | types.PermConnect
	apply(t, s, "READY", `{"user":{"id":"10"},"guilds":[{"id":"100","owner_id":"20",
		"roles":[{"id":"100","permissions":"`+grants.String()+`"}],"members":[{"user_id":"10"}],
		"channels":[{"id":"101","type":0,"parent_id":"103"},{"id":"102","type":20},
		{"id":"103","type":4},{"id":"104","type":2,"user_limit":1},{"id":"105","type":13}]}],
		"private_channels":[{"id":"201","type":1,"recipients":[{"id":"11"}]},
		{"id":"202","type":3,"recipients":[{"id":"11"},{"id":"12","bot":true}]},
		{"id":"203","type":1,"recipients":[{"id":"12","bot":true}]}]}`)
	check := func(guild, channel, bot snowflake.ID, want bool) {
		t.Helper()
		if _, ok := s.ActivityChannel(10, guild, channel, bot, "here"); ok != want {
			t.Fatalf("ActivityChannel(10, %d, %d, %d) = %t, want %t", guild, channel, bot, ok, want)
		}
	}
	check(100, 101, 0, true)
	check(0, 101, 0, false)
	check(100, 102, 0, true)
	check(100, 103, 0, false)
	check(100, 105, 0, false)
	check(100, 104, 0, false)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"100","channel_id":"104","user_id":"10","session_id":"remote"}`)
	check(100, 104, 0, false)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"100","channel_id":"104","user_id":"10","session_id":"here"}`)
	check(100, 104, 0, true)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"100","channel_id":"104","user_id":"20","session_id":"peer"}`)
	check(100, 104, 0, false)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"104","user_limit":2}`)
	apply(t, s, "GUILD_UPDATE", `{"id":"100","afk_channel_id":"104"}`)
	check(100, 104, 0, false)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"103","nsfw":true}`)
	check(100, 101, 0, false)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"101","parent_id":"102"}`)
	check(100, 101, 0, false)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"102","permission_overwrites":[{"id":"10","type":1,"deny":"`+types.PermUseEmbeddedActivities.String()+`"}]}`)
	check(100, 102, 0, false)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"102","permission_overwrites":[]}`)
	apply(t, s, "GUILD_MEMBER_REMOVE", `{"guild_id":"100","user":{"id":"10"}}`)
	check(100, 102, 0, false)
	check(0, 201, 0, true)
	check(0, 202, 0, true)
	check(0, 203, 12, true)
	check(0, 201, 12, false)
	check(0, 202, 12, false)
	check(0, 203, 11, false)
	apply(t, s, "RELATIONSHIP_ADD", `{"id":"11","type":1,"user_ignored":true}`)
	check(0, 201, 0, false)
	check(0, 202, 0, false)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"203","is_spam":true}`)
	check(0, 203, 12, false)
}

func TestActivitySelfMemberAccess(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"10"},"guilds":[{"id":"100","owner_id":"10",
		"channels":[{"id":"101","type":0}]}],"private_channels":[{"id":"201","type":1,"recipients":[{"id":"11"}]}]}`)
	room := ActivityRoom{Account: 10, Guild: 100, Channel: 101, SessionID: "here"}
	if member, _, allowed := s.ActivitySelfMember(room); !allowed || member.UserID != 0 {
		t.Fatal("missing owner member must be nullable")
	}
	for _, key := range [][3]snowflake.ID{{11, 100, 101}, {10, 200, 101}, {10, 0, 201}} {
		other := ActivityRoom{Account: key[0], Guild: key[1], Channel: key[2], SessionID: "here"}
		if _, _, allowed := s.ActivitySelfMember(other); allowed {
			t.Fatalf("member available outside active guild: %v", key)
		}
	}
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user":{"id":"10"},"nick":"Me","roles":[]}`)
	member, color, allowed := s.ActivitySelfMember(room)
	if !allowed || member.Nick == nil || *member.Nick != "Me" || color != 0 || member.User != nil {
		t.Fatal("incorrect self-member selection")
	}
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user":{"id":"10"},"pending":true}`)
	if _, _, allowed := s.ActivitySelfMember(room); allowed {
		t.Fatal("pending member retained access")
	}
}

func TestVoiceAppRollout(t *testing.T) {
	const eligible = `[2906847044,0,8]`
	const enabled = `[2906847044,1]`
	const conditional = `[2906847044,2]`
	for _, tc := range []struct {
		name, user, guild string
		want              bool
	}{
		{"missing eligibility", "", enabled, false},
		{"user bucket is not eligibility", enabled, enabled, false},
		{"guild enabled", eligible, enabled, true},
		{"guild eligibility only", eligible, `[2906847044,1,8]`, false},
		{"conditional missing user", eligible, conditional, false},
		{"conditional enabled", eligible + `,[2779831427,1,null,7,null,{}]`, conditional, true},
		{"conditional eligibility only", eligible + `,[2779831427,1,8]`, conditional, false},
		{"user override", `[2906847044,1,1]`, "", true},
		{"control override", `[2906847044,0,1]`, enabled, false},
		{"eligibility overrides cannot grant", `[2906847044,1,9]`, enabled, false},
		{"conditional override", `[2906847044,2,1],[2779831427,1,1]`, "", true},
		{"last user row", eligible + `,[2906847044,0]`, enabled, false},
		{"last guild row", eligible, enabled + `,[2906847044,null]`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := New()
			apply(t, s, "READY", fmt.Sprintf(`{"user":{"id":"10"},"session_id":"here",
				"apex_experiments":{"assignments":{"1":{"10":{"assignments":[%s]},"11":{"assignments":[[2906847044,1,1]]}}}},
				"guilds":[{"id":"100","owner_id":"10","experiments":{"assignments":[%s]},
				"channels":[{"id":"101","type":2,"application_id":"42"}],
				"voice_states":[{"user_id":"10","session_id":"here","channel_id":"101"}]}]}`, tc.user, tc.guild))
			room := ActivityRoom{Account: 10, Guild: 100, Channel: 101, Application: 42, SessionID: "here", VoiceApp: true}
			if got := s.ActivityRoomPermissions(room) != 0; got != tc.want {
				t.Fatalf("voice app allowed = %t, want %t", got, tc.want)
			}
		})
	}
}

func TestVoiceAppScopedReads(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"10"},"session_id":"here","users":[{"id":"11"}],
		"relationships":[{"id":"11","type":1}],"apex_experiments":{"assignments":{"1":{"10":{"assignments":[[2906847044,0,8]]}}}},
		"guilds":[{"id":"100","owner_id":"20","members":[{"user_id":"10","nick":"Me"}],
		"roles":[{"id":"100","permissions":"1049601"}],"experiments":{"assignments":[[2906847044,1]]},
		"channels":[{"id":"101","name":"Calls","type":2,"application_id":"42"}],
		"voice_states":[{"user_id":"10","session_id":"here","channel_id":"101"}]}]}`)
	room := ActivityRoom{Account: 10, Guild: 100, Channel: 101, Application: 42, Bot: 12, SessionID: "here", VoiceApp: true}
	check := func(r ActivityRoom, want bool) {
		t.Helper()
		member, _, memberOK := s.ActivitySelfMember(r)
		channel, channelOK := s.ActivityRoomChannel(r)
		if memberOK != want || channelOK != want || (s.ActivityRoomPermissions(r) != 0) != want {
			t.Fatalf("inconsistent read grants for %+v, want %t", r, want)
		}
		if want && (member.UserID != 10 || channel.Name == nil || *channel.Name != "Calls" || channel.Type != types.ChannelGuildVoice) {
			t.Fatal("voice frame read the wrong member or channel")
		}
	}
	check(room, true)
	if s.CanInviteActivityFriend(room, 11, nil, nil) || s.CanViewAppChannel(10, 100, 101, 42, 12) {
		t.Fatal("voice frame gained an invitation or dedicated-room grant")
	}
	other := room
	other.AppChannel = true
	check(other, false)
	other = room
	other.Application = 43
	check(other, false)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"10","session_id":"elsewhere","channel_id":"101"}`)
	check(room, false)
	other = room
	other.SessionID = "elsewhere"
	check(other, false)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"10","session_id":"here","channel_id":"101"}`)
	apply(t, s, "GUILD_CREATE", `{"id":"100","data_mode":"partial"}`)
	check(room, true)
	apply(t, s, "GUILD_CREATE", `{"id":"100","data_mode":"partial","experiments":{"assignments":[]}}`)
	check(room, false)
	apply(t, s, "GUILD_CREATE", `{"id":"100","data_mode":"partial","experiments":{"assignments":[[2906847044,1]]}}`)
	check(room, true)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"101","application_id":"43"}`)
	check(room, false)
}

func TestStateUpdateRefreshesRollouts(t *testing.T) {
	s := New()
	hash := func(name string) uint32 { return murmur3([]byte(name)) }
	filter, nitro := hash("2026-06-content-classification-embedded-activity-filter"), hash("2026-09-nitro-file-upload-rollout")
	drawing, echo := hash("2026-11-stream-drawing-guild"), hash("2026-09-soundboard-echo")
	refresh := func(format string, args ...any) {
		t.Helper()
		apply(t, s, "STATE_UPDATE", fmt.Sprintf(format, args...))
	}
	check := func(filtered, large, draws, echoes bool) {
		t.Helper()
		g := s.guilds[100]
		if s.ActivityContentFilter(10) != filtered || s.nitroUploads != large || g.streamDrawing != draws || g.soundboardEcho != echoes || s.voiceApps.sessionID != "s" {
			t.Fatalf("filter %t, uploads %t, drawing %t, echo %t, session %q", s.ActivityContentFilter(10), s.nitroUploads, g.streamDrawing, g.soundboardEcho, s.voiceApps.sessionID)
		}
	}
	refresh(`{"apex_experiments":{"assignments":{"1":{"10":{"assignments":[[%d,1]]}}}}}`, nitro)
	if s.nitroUploads {
		t.Fatal("accepted assignments before READY")
	}
	apply(t, s, "READY", fmt.Sprintf(`{"session_id":"s","user":{"id":"10"},"apex_experiments":{"assignments":{"1":{"10":{"assignments":[[%d,1],[%d,0,8]]}}}},
		"guilds":[{"id":"100","owner_id":"10","channels":[],"experiments":{"assignments":[[%d,1],[%d,1]]}}]}`, nitro, drawing, drawing, echo))
	check(false, true, true, false)
	for _, unrelated := range []string{`{}`, `{"apex_experiments":null}`, `{"apex_experiments":{"assignments":{"1":{"11":{"assignments":[]}},"3":{"x":{"assignments":[]}}}}}`} {
		refresh("%s", unrelated)
		check(false, true, true, false)
	}
	refresh(`{"apex_experiments":{"assignments":{"1":{"10":{"assignments":[[%d,1],[%d,0,8]]}}}}}`, filter, echo)
	check(true, false, false, true)
	raw, _ := s.ReadyField("apex_experiments")
	if !strings.Contains(string(raw), `"11"`) || !strings.Contains(string(raw), `"3"`) || strings.Contains(string(raw), fmt.Sprint(nitro)) {
		t.Fatalf("snapshot kept the wrong units: %s", raw)
	}
}

func TestActivityContentFilterAssignment(t *testing.T) {
	s := New()
	hash := murmur3([]byte("2026-06-content-classification-embedded-activity-filter"))
	for _, tc := range []struct {
		variant, flags int
		want           bool
	}{{1, 0, true}, {1, 1, true}, {1, 8, false}, {0, 0, false}} {
		apply(t, s, "READY", fmt.Sprintf(`{"user":{"id":"10"},"apex_experiments":{"assignments":{"1":{"10":{"assignments":[[%d,%d,%d]]}}}}}`, hash, tc.variant, tc.flags))
		if got := s.ActivityContentFilter(10); got != tc.want || s.ActivityContentFilter(11) {
			t.Fatalf("variant %d flags %d: filter = %t, want %t for current account only", tc.variant, tc.flags, got, tc.want)
		}
	}
}

func TestActivityClassificationRestrictions(t *testing.T) {
	for _, raw := range []string{
		`{"developer_age_restricted":true}`, `{"discord_classifications":1}`, `{"discord_classifications":"8"}`, `{"discord_classifications":16}`,
		`{"agency_ratings":{"esrb":{"rating":5}}}`, `{"agency_ratings":{"gop":{"classification":1}}}`, `{"agency_ratings":{"igdb":{"themes":[1,21]}}}`,
	} {
		var classification ActivityClassification
		if err := json.Unmarshal([]byte(raw), &classification); err != nil || !classification.Restricted() {
			t.Fatalf("classification %s passed or failed to decode: %v", raw, err)
		}
	}
	if (&ActivityClassification{Flags: "38"}).Restricted() {
		t.Fatal("unrelated classifications blocked the activity")
	}
}
