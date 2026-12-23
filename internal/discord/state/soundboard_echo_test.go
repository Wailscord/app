package state

import (
	"fmt"
	"testing"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func echoState(t *testing.T, userRows, guildRows string) *State {
	t.Helper()
	s := New()
	const grants = types.PermViewChannel | types.PermConnect | types.PermSpeak | types.PermUseSoundboard
	apply(t, s, "READY", fmt.Sprintf(`{"user":{"id":"1"},"session_id":"here",
		"apex_experiments":{"assignments":{"1":{"1":{"assignments":[%s]},"2":{"assignments":[[1564205367,1,1]]}}}},
		"guilds":[{"id":"3","owner_id":"2","experiments":{"assignments":[%s]},
		"roles":[{"id":"3","permissions":"%s"}],"members":[{"user_id":"1"}],
		"channels":[{"id":"4","type":2},{"id":"5","type":15,"flags":4194304},{"id":"7","type":13}],
		"threads":[{"id":"6","type":11,"parent_id":"5","thread_metadata":{"archived":false}}],
		"stage_instances":[{"id":"8","guild_id":"3","channel_id":"7"}],
		"voice_states":[{"user_id":"1","channel_id":"4","session_id":"here","self_mute":true},
		{"user_id":"2","channel_id":"4","session_id":"peer"}]}]}`, userRows, guildRows, grants.String()))
	return s
}

func TestSoundboardEchoRollout(t *testing.T) {
	const eligible = `[1564205367,0,8]`
	const enabled = `[1564205367,1]`
	for _, tc := range []struct{ name, user, guild, want string }{
		{"other account only", "", enabled, ""},
		{"user treatment only", enabled, enabled, ""},
		{"guild treatment", eligible, enabled, "peer"},
		{"guild eligibility only", eligible, `[1564205367,1,8]`, ""},
		{"last guild bucket", eligible, enabled + `,[1564205367,2]`, ""},
		{"account override", `[1564205367,1,1]`, "", "peer"},
		{"control override", eligible + `,[1564205367,0,1]`, enabled, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := echoState(t, tc.user, tc.guild)
			if got := s.SoundboardEchoSession(1, 3, 4, 2, 2, "here"); got != tc.want {
				t.Fatalf("echo player session = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestSoundboardEchoAccess(t *testing.T) {
	s := echoState(t, `[1564205367,0,8]`, `[1564205367,1]`)
	check := func(channel snowflake.ID, session, want string) {
		t.Helper()
		if got := s.SoundboardEchoSession(1, 3, channel, 2, 2, session); got != want {
			t.Fatalf("channel %s, login %q: player session = %q, want %q", channel, session, got, want)
		}
	}
	const self = `{"guild_id":"3","channel_id":"4","user_id":"1","session_id":"here",`
	for _, flag := range []string{"mute", "deaf", "self_deaf", "suppress"} {
		apply(t, s, "VOICE_STATE_UPDATE", self+`"`+flag+`":true}`)
		check(4, "here", "")
	}
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"3","channel_id":"4","user_id":"1","session_id":"other"}`)
	check(4, "other", "")
	check(4, "here", "")
	apply(t, s, "VOICE_STATE_UPDATE", self+`"self_mute":true}`)
	check(4, "here", "peer")
	apply(t, s, "GUILD_UPDATE", `{"id":"3","verification_role_id":"10"}`)
	check(4, "here", "")
	apply(t, s, "GUILD_UPDATE", `{"id":"3","verification_role_id":null}`)
	move := func(channel string) {
		apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"3","channel_id":"`+channel+`","user_id":"1","session_id":"here"}`)
		apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"3","channel_id":"`+channel+`","user_id":"2","session_id":"peer"}`)
	}
	move("7")
	check(7, "here", "")
	move("6")
	check(6, "here", "peer")
	for _, denied := range []types.Permissions{types.PermSpeak, types.PermUseSoundboard} {
		apply(t, s, "CHANNEL_UPDATE", `{"id":"5","permission_overwrites":[{"id":"1","type":1,"deny":"`+denied.String()+`"}]}`)
		check(6, "here", "")
	}
	apply(t, s, "CHANNEL_UPDATE", `{"id":"5","permission_overwrites":[]}`)
	check(6, "here", "peer")
	apply(t, s, "GUILD_CREATE", `{"id":"3","data_mode":"partial","experiments":{"assignments":[]}}`)
	check(6, "here", "")
}
