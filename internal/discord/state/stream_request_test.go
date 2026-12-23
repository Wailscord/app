package state

import (
	"fmt"
	"testing"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

const streamGame = `{"type":0,"application_id":"42","party":{"id":"party"},"session_id":"game","created_at":"20"}`

func streamRequestFixture(t *testing.T, userRows, guildRows string) (*State, StreamRequest) {
	t.Helper()
	s := New()
	const grants = types.PermViewChannel | types.PermConnect | types.PermSendMessages | types.PermSendMessagesInThreads
	apply(t, s, "READY", fmt.Sprintf(`{"user":{"id":"10"},"session_id":"local",
		"apex_experiments":{"assignments":{"1":{"10":{"assignments":[%s]}}}},
		"guilds":[{"id":"100","owner_id":"20","experiments":{"assignments":[%s]},
		"roles":[{"id":"100","permissions":"%s"},{"id":"110","permissions":"%s"}],
		"members":[{"user_id":"10"},{"user":{"id":"11"},"roles":["110"]}],
		"channels":[{"id":"101","type":2},{"id":"102","type":15,"flags":4194304}],
		"threads":[{"id":"103","type":11,"parent_id":"102","thread_metadata":{"archived":false}}],
		"voice_states":[{"user_id":"10","channel_id":"101","session_id":"local"},
		{"user_id":"11","channel_id":"101","session_id":"peer"}],
		"presences":[{"user_id":"11","status":"online","activities":[%s]}]}]}`,
		userRows, guildRows, grants.String(), types.PermStream.String(), streamGame))
	return s, StreamRequest{ChannelID: 101, UserID: 11, VoiceSessionID: "peer", ApplicationID: 42, PartyID: "party", ActivitySessionID: "game"}
}

func checkStreamRequest(t *testing.T, s *State, req StreamRequest, want string) {
	t.Helper()
	if got, ok := s.StreamRequestSession(10, "local", req); got != want || ok != (want != "") {
		t.Fatalf("StreamRequestSession(%+v) = (%q, %t), want (%q, %t)", req, got, ok, want, want != "")
	}
}

func TestStreamRequestSessionGame(t *testing.T) {
	s, req := streamRequestFixture(t, "", "")
	checkStreamRequest(t, s, req, "game")
	for _, tc := range []struct {
		account snowflake.ID
		session string
	}{{0, "local"}, {12, "local"}, {10, ""}, {10, "old"}} {
		if got, ok := s.StreamRequestSession(tc.account, tc.session, req); got != "" || ok {
			t.Fatalf("wrong login %+v got (%q, %t)", tc, got, ok)
		}
	}
	for _, change := range []func(*StreamRequest){
		func(r *StreamRequest) { r.UserID, r.VoiceSessionID = 10, "local" },
		func(r *StreamRequest) { r.VoiceSessionID = "" },
		func(r *StreamRequest) { r.VoiceSessionID = "old" },
		func(r *StreamRequest) { r.ApplicationID = 43 },
		func(r *StreamRequest) { r.PartyID = "" },
		func(r *StreamRequest) { r.ActivitySessionID = "local" },
	} {
		other := req
		change(&other)
		checkStreamRequest(t, s, other, "")
	}
	apply(t, s, "PRESENCE_UPDATE", `{"user_id":"11","status":"idle","activities":[
		{"type":2,"application_id":"50"},{"type":0},{"type":0,"application_id":"0"},
		{"type":0,"application_id":"51","flags":256},{"type":0,"application_id":"438122941302046720"},
		{"type":0,"application_id":"52","platform":"xbox"},{"type":0,"application_id":"53","platform":"ps4"},
		{"type":0,"application_id":"54","platform":"ps5"},`+streamGame+`,
		{"type":0,"application_id":"43","created_at":10},{"type":0,"application_id":"44","created_at":10}]}`)
	checkStreamRequest(t, s, req, "")
	req.ApplicationID, req.PartyID, req.ActivitySessionID = 43, "", ""
	checkStreamRequest(t, s, req, "local")
	req.ApplicationID = 44
	checkStreamRequest(t, s, req, "")
	apply(t, s, "PRESENCE_UPDATE", `{"guild_id":"100","user_id":"11","status":"dnd","activities":[{"type":0,"application_id":"44","session_id":"rotated"}]}`)
	checkStreamRequest(t, s, req, "")
	req.ActivitySessionID = "rotated"
	checkStreamRequest(t, s, req, "rotated")
	apply(t, s, "PRESENCE_UPDATE", `{"guild_id":"100","user_id":"11","status":"invisible","activities":[{"type":0,"application_id":"44","session_id":"rotated"}]}`)
	checkStreamRequest(t, s, req, "")
}

func TestStreamRequestSessionRevoked(t *testing.T) {
	for _, tc := range []struct{ name, event, data string }{
		{"other device", "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"10","channel_id":"101","session_id":"elsewhere"}`},
		{"sender left", "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"10","channel_id":null}`},
		{"target moved", "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"11","channel_id":"103","session_id":"peer"}`},
		{"target rejoined", "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"11","channel_id":"101","session_id":"new"}`},
		{"already sharing", "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"11","channel_id":"101","session_id":"peer","self_stream":true}`},
		{"blocked", "RELATIONSHIP_ADD", `{"id":"11","type":2}`},
		{"ignored", "RELATIONSHIP_ADD", `{"id":"11","type":1,"user_ignored":true}`},
		{"spam", "RELATIONSHIP_ADD", `{"id":"11","type":1,"is_spam_request":true}`},
		{"bot", "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user":{"id":"11","bot":true}}`},
		{"system", "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user":{"id":"11","system":true}}`},
		{"target removed", "GUILD_MEMBER_REMOVE", `{"guild_id":"100","user":{"id":"11"}}`},
		{"sender removed", "GUILD_MEMBER_REMOVE", `{"guild_id":"100","user":{"id":"10"}}`},
		{"screening", "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"10","pending":true}`},
		{"verification", "GUILD_UPDATE", `{"id":"100","verification_role_id":"99"}`},
		{"AFK", "GUILD_UPDATE", `{"id":"100","afk_channel_id":"101"}`},
		{"age gate", "CHANNEL_UPDATE", `{"id":"101","nsfw":true}`},
		{"view", "CHANNEL_UPDATE", `{"id":"101","permission_overwrites":[{"id":"10","type":1,"deny":"1024"}]}`},
		{"send", "CHANNEL_UPDATE", `{"id":"101","permission_overwrites":[{"id":"10","type":1,"deny":"2048"}]}`},
		{"stream overwrite", "CHANNEL_UPDATE", `{"id":"101","permission_overwrites":[{"id":"11","type":1,"deny":"512"}]}`},
		{"lost role", "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"11","roles":[]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, req := streamRequestFixture(t, "", "")
			apply(t, s, tc.event, tc.data)
			checkStreamRequest(t, s, req, "")
		})
	}
	t.Run("other voice session is not the gateway", func(t *testing.T) {
		s, req := streamRequestFixture(t, "", "")
		apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"10","channel_id":"101","session_id":"elsewhere"}`)
		if got, ok := s.StreamRequestSession(10, "elsewhere", req); got != "" || ok {
			t.Fatalf("other device got (%q, %t)", got, ok)
		}
	})
	t.Run("live Stage", func(t *testing.T) {
		s, req := streamRequestFixture(t, "", "")
		apply(t, s, "CHANNEL_UPDATE", `{"id":"101","type":13}`)
		apply(t, s, "STAGE_INSTANCE_CREATE", `{"id":"31","guild_id":"100","channel_id":"101","topic":"Stage"}`)
		checkStreamRequest(t, s, req, "")
	})
}

func TestStreamRequestSessionGameThread(t *testing.T) {
	s, req := streamRequestFixture(t, "", "")
	req.ChannelID = 103
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"10","channel_id":"103","session_id":"local"}`)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"100","user_id":"11","channel_id":"103","session_id":"peer"}`)
	checkStreamRequest(t, s, req, "game")
	apply(t, s, "CHANNEL_UPDATE", `{"id":"102","permission_overwrites":[{"id":"10","type":1,"deny":"`+types.PermSendMessagesInThreads.String()+`"}]}`)
	checkStreamRequest(t, s, req, "")
	apply(t, s, "CHANNEL_UPDATE", `{"id":"102","permission_overwrites":[],"flags":0}`)
	checkStreamRequest(t, s, req, "")
}

func TestStreamRequestSessionPrivateCall(t *testing.T) {
	hash := murmur3([]byte("2026-10-request-to-stream-non-games"))
	for _, ch := range []string{`{"id":"201","type":1,"recipients":[{"id":"11"}]}`, `{"id":"201","type":3,"recipients":[{"id":"11"},{"id":"12"}]}`} {
		s := New()
		apply(t, s, "READY", fmt.Sprintf(`{"user":{"id":"10"},"session_id":"local","private_channels":[%s],
			"apex_experiments":{"assignments":{"1":{"10":{"assignments":[[%d,1,1]]}}}}}`, ch, hash))
		apply(t, s, "CALL_CREATE", `{"channel_id":"201","message_id":"202","region":"eu","voice_states":[
			{"user_id":"10","channel_id":"201","session_id":"local"},{"user_id":"11","channel_id":"201","session_id":"peer"}]}`)
		req := StreamRequest{ChannelID: 201, UserID: 11, VoiceSessionID: "peer"}
		checkStreamRequest(t, s, req, "")
		apply(t, s, "PRESENCE_UPDATE", `{"user_id":"11","status":"online","activities":[`+streamGame+`]}`)
		req.ApplicationID, req.ActivitySessionID, req.PartyID = 42, "game", "party"
		checkStreamRequest(t, s, req, "game")
		apply(t, s, "CALL_UPDATE", `{"channel_id":"201","region":null}`)
		checkStreamRequest(t, s, req, "")
		apply(t, s, "CALL_UPDATE", `{"channel_id":"201","region":"eu"}`)
		apply(t, s, "CHANNEL_UPDATE", `{"id":"201","is_message_request":true}`)
		checkStreamRequest(t, s, req, "")
		apply(t, s, "CHANNEL_UPDATE", `{"id":"201","is_message_request":false}`)
		apply(t, s, "CHANNEL_RECIPIENT_REMOVE", `{"channel_id":"201","user":{"id":"11"}}`)
		checkStreamRequest(t, s, req, "")
		apply(t, s, "CHANNEL_RECIPIENT_ADD", `{"channel_id":"201","user":{"id":"11"}}`)
		checkStreamRequest(t, s, req, "game")
		apply(t, s, "CALL_DELETE", `{"channel_id":"201","unavailable":true}`)
		checkStreamRequest(t, s, req, "")
	}
}

func TestStreamRequestSessionNonGames(t *testing.T) {
	hash := murmur3([]byte("2026-10-request-to-stream-non-games"))
	eligible := fmt.Sprintf("[%d,0,8]", hash)
	enabled := fmt.Sprintf("[%d,1]", hash)
	for _, tc := range []struct{ name, user, guild, want string }{
		{"missing eligibility", "", enabled, ""},
		{"user treatment only", enabled, enabled, ""},
		{"guild treatment", eligible, enabled, "local"},
		{"eligibility only", eligible, fmt.Sprintf("[%d,1,8]", hash), ""},
		{"other bucket", eligible, fmt.Sprintf("[%d,2]", hash), ""},
		{"last guild assignment", eligible, enabled + "," + fmt.Sprintf("[%d,0]", hash), ""},
		{"user override", fmt.Sprintf("[%d,1,1]", hash), "", "local"},
		{"control override", fmt.Sprintf("[%d,0,1]", hash), enabled, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, game := streamRequestFixture(t, tc.user, tc.guild)
			req := StreamRequest{ChannelID: 101, UserID: 11, VoiceSessionID: "peer"}
			checkStreamRequest(t, s, req, "")
			apply(t, s, "PRESENCE_UPDATE", `{"guild_id":"100","user_id":"11","status":"online","hidden_activities":[`+streamGame+`],"activities":[{"type":0,"application_id":"42","platform":"ps5"}]}`)
			checkStreamRequest(t, s, game, "")
			checkStreamRequest(t, s, req, tc.want)
			req.PartyID = "party"
			checkStreamRequest(t, s, req, "")
			req.PartyID, req.ActivitySessionID = "", "game"
			checkStreamRequest(t, s, req, "")
		})
	}
	s, _ := streamRequestFixture(t, eligible, enabled)
	req := StreamRequest{ChannelID: 101, UserID: 11, VoiceSessionID: "peer"}
	apply(t, s, "PRESENCE_UPDATE", `{"guild_id":"100","user_id":"11","status":"offline"}`)
	checkStreamRequest(t, s, req, "local")
	apply(t, s, "GUILD_CREATE", `{"id":"100","data_mode":"partial","experiments":{"assignments":[]}}`)
	checkStreamRequest(t, s, req, "")
}
