package state

import (
	"bytes"
	"testing"
	"testing/synctest"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func checkVoiceAccess(t *testing.T, s *State, account, channel snowflake.ID, want VoiceAccess, allowed bool) {
	t.Helper()
	if got, ok := s.VoiceAccess(account, channel); got != want || ok != allowed {
		t.Fatalf("VoiceAccess(%d, %d) = %+v, %t; want %+v, %t", account, channel, got, ok, want, allowed)
	}
}

func TestVoiceAccessGuildPermissions(t *testing.T) {
	s := newReady(t)
	grant := func(p types.Permissions) {
		t.Helper()
		apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"1000","role":{"id":"1000","permissions":"`+p.String()+`"}}`)
	}
	grant(types.PermViewChannel | types.PermConnect)
	want := VoiceAccess{GuildID: 1000, CanHear: true, RequiresPTT: true}
	checkVoiceAccess(t, s, 100, 2004, want, true)
	checkVoiceAccess(t, s, 200, 2004, VoiceAccess{}, false)
	checkVoiceAccess(t, s, 100, 2001, VoiceAccess{}, false)
	apply(t, s, "CHANNEL_CREATE", `{"id":"2010","guild_id":"1000","type":13}`)
	checkVoiceAccess(t, s, 100, 2010, VoiceAccess{GuildID: 1000, StageID: 2010, CanHear: true}, true)

	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"1000","user_id":"100","channel_id":"2004","session_id":"here"}`)
	want.Joined, want.SessionID = true, "here"
	grant(types.PermViewChannel | types.PermConnect | types.PermSpeak)
	want.CanSpeak = true
	checkVoiceAccess(t, s, 100, 2004, want, true)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"2004","permission_overwrites":[{"id":"100","type":1,"allow":"256"}]}`)
	want.CanPriority = true
	checkVoiceAccess(t, s, 100, 2004, want, true)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"2004","permission_overwrites":[]}`)
	grant(types.PermViewChannel | types.PermConnect | types.PermSpeak | types.PermUseVAD | types.PermPrioritySpeaker)
	want.RequiresPTT = false
	checkVoiceAccess(t, s, 100, 2004, want, true)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"2004","permission_overwrites":[{"id":"100","type":1,"deny":"256"}]}`)
	want.CanPriority = false
	checkVoiceAccess(t, s, 100, 2004, want, true)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"2004","permission_overwrites":[{"id":"100","type":1,"deny":"33554432"}]}`)
	want.RequiresPTT, want.CanPriority = true, true
	checkVoiceAccess(t, s, 100, 2004, want, true)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"2004","permission_overwrites":[{"id":"100","type":1,"deny":"2097152"}]}`)
	want.CanSpeak, want.RequiresPTT, want.CanPriority = false, false, false
	checkVoiceAccess(t, s, 100, 2004, want, true)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"2004","permission_overwrites":[{"id":"100","type":1,"deny":"1048576"}]}`)
	checkVoiceAccess(t, s, 100, 2004, VoiceAccess{}, false)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"2004","permission_overwrites":[]}`)
	grant(types.PermConnect | types.PermSpeak)
	checkVoiceAccess(t, s, 100, 2004, VoiceAccess{}, false)
	grant(types.PermViewChannel | types.PermConnect | types.PermSpeak)
	apply(t, s, "GUILD_DELETE", `{"id":"1000","unavailable":true}`)
	checkVoiceAccess(t, s, 100, 2004, VoiceAccess{}, false)
}

func gameThreadVoiceState(t *testing.T) *State {
	t.Helper()
	s := New()
	const grants = types.PermViewChannel | types.PermConnect | types.PermSpeak | types.PermUseVAD |
		types.PermPrioritySpeaker | types.PermStream | types.PermUseSoundboard |
		types.PermSendMessages | types.PermSendMessagesInThreads | types.PermManageThreads
	apply(t, s, "READY", `{"user":{"id":"1","nsfw_allowed":false},"guilds":[{
		"id":"2","roles":[{"id":"2","permissions":"`+grants.String()+`"}],"members":[{"user_id":"1","roles":[]}],
		"channels":[{"id":"3","type":15,"flags":4194304,"available_tags":[{"id":"7","name":"no mic"},{"id":"8","name":"No Mic"}]}],
		"threads":[{"id":"4","type":11,"parent_id":"3","thread_metadata":{"archived":false},"applied_tags":["7"],
			"user_limit":1,"permission_overwrites":[{"id":"1","type":1,"allow":"`+grants.String()+`"}]}]},
		{"id":"5","roles":[{"id":"5","permissions":"`+grants.String()+`"}],"members":[{"user_id":"1","roles":[]}],
		"channels":[{"id":"6","type":15,"flags":4194304}]}]}`)
	return s
}

func TestVoiceGameThreadPermissions(t *testing.T) {
	s := gameThreadVoiceState(t)
	want := VoiceAccess{GuildID: 2, CanHear: true, CanSpeak: true, CanPriority: true}
	if got, ok := s.VoiceJoinAccess(1, 4); !ok || got != want {
		t.Fatalf("game thread join = %+v, %t; want %+v, true", got, ok, want)
	}
	checkVoiceAccess(t, s, 9, 4, VoiceAccess{}, false)
	checkVoiceAccess(t, s, 1, 3, VoiceAccess{}, false)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"9","channel_id":"4","session_id":"peer"}`)
	if _, ok := s.VoiceJoinAccess(1, 4); ok {
		t.Fatal("joined a full game thread")
	}
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"9","channel_id":null}`)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"1","channel_id":"4","session_id":"here"}`)
	want.Joined, want.SessionID, want.CanVideo, want.CanShare = true, "here", true, true
	checkVoiceAccess(t, s, 1, 4, want, true)
	if _, ok := s.VoiceSoundAccess(1, 4, 0); !ok {
		t.Fatal("forum soundboard grant not inherited")
	}
	const denied = types.PermPrioritySpeaker | types.PermUseVAD | types.PermStream | types.PermUseSoundboard
	apply(t, s, "CHANNEL_UPDATE", `{"id":"3","permission_overwrites":[{"id":"1","type":1,"deny":"`+denied.String()+`"}]}`)
	want.CanPriority, want.CanVideo, want.CanShare, want.RequiresPTT = false, false, false, true
	checkVoiceAccess(t, s, 1, 4, want, true)
	if _, ok := s.VoiceSoundAccess(1, 4, 0); ok {
		t.Fatal("thread overwrite bypassed the forum's soundboard denial")
	}
}

func TestVoiceGameThreadArchive(t *testing.T) {
	for _, tc := range []struct {
		name     string
		metadata string
		deny     types.Permissions
		allowed  bool
	}{
		{"active locked read-only", `{"archived":false,"locked":true}`, types.PermSendMessages | types.PermSendMessagesInThreads, true},
		{"archived writable", `{"archived":true}`, 0, true},
		{"archived locked even for manager", `{"archived":true,"locked":true}`, 0, false},
		{"archived no posts", `{"archived":true}`, types.PermSendMessages, false},
		{"archived no replies", `{"archived":true}`, types.PermSendMessagesInThreads, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := gameThreadVoiceState(t)
			apply(t, s, "THREAD_UPDATE", `{"id":"4","thread_metadata":`+tc.metadata+`}`)
			apply(t, s, "CHANNEL_UPDATE", `{"id":"3","permission_overwrites":[{"id":"1","type":1,"deny":"`+tc.deny.String()+`"}]}`)
			if _, ok := s.VoiceJoinAccess(1, 4); ok != tc.allowed {
				t.Fatalf("game thread join = %t; want %t", ok, tc.allowed)
			}
		})
	}
}

func TestVoiceGameThreadRevocation(t *testing.T) {
	for _, tc := range []struct{ name, event, data string }{
		{"private", "THREAD_UPDATE", `{"id":"4","type":12}`},
		{"media", "THREAD_UPDATE", `{"id":"4","type":19}`},
		{"announcement", "THREAD_UPDATE", `{"id":"4","type":10}`},
		{"missing metadata", "THREAD_UPDATE", `{"id":"4","thread_metadata":null}`},
		{"missing parent", "THREAD_UPDATE", `{"id":"4","parent_id":null}`},
		{"different guild", "THREAD_UPDATE", `{"id":"4","parent_id":"6"}`},
		{"media forum", "CHANNEL_UPDATE", `{"id":"3","type":16}`},
		{"text channel", "CHANNEL_UPDATE", `{"id":"3","type":0}`},
		{"ordinary forum", "CHANNEL_UPDATE", `{"id":"3","flags":0}`},
		{"deleting forum", "CHANNEL_UPDATE", `{"id":"3","flags":4194816}`},
		{"deleting thread", "THREAD_UPDATE", `{"id":"4","flags":512}`},
		{"removed forum", "CHANNEL_DELETE", `{"id":"3","guild_id":"2"}`},
		{"new No Mic ID", "CHANNEL_UPDATE", `{"id":"3","available_tags":[{"id":"8","name":"No Mic"},{"id":"7","name":"No Mic"}]}`},
		{"age-restricted forum", "CHANNEL_UPDATE", `{"id":"3","nsfw":true}`},
		{"age-restricted post", "THREAD_UPDATE", `{"id":"4","nsfw":true}`},
		{"view denied", "CHANNEL_UPDATE", `{"id":"3","permission_overwrites":[{"id":"1","type":1,"deny":"1024"}]}`},
		{"connect denied", "CHANNEL_UPDATE", `{"id":"3","permission_overwrites":[{"id":"1","type":1,"deny":"1048576"}]}`},
		{"verification", "GUILD_UPDATE", `{"id":"2","verification_role_id":"9"}`},
		{"preview", "GUILD_UPDATE", `{"id":"2","joined_at":null}`},
		{"restricted guild", "GUILD_UPDATE", `{"id":"2","geo_restricted":true}`},
		{"membership removed", "GUILD_MEMBER_REMOVE", `{"guild_id":"2","user":{"id":"1"}}`},
		{"screening", "GUILD_MEMBER_UPDATE", `{"guild_id":"2","user_id":"1","pending":true}`},
		{"guest", "GUILD_MEMBER_UPDATE", `{"guild_id":"2","user_id":"1","flags":16}`},
		{"timeout", "GUILD_MEMBER_UPDATE", `{"guild_id":"2","user_id":"1","communication_disabled_until":"2999-01-01T00:00:00Z"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := gameThreadVoiceState(t)
			apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","channel_id":"4","user_id":"1","session_id":"here"}`)
			apply(t, s, tc.event, tc.data)
			checkVoiceAccess(t, s, 1, 4, VoiceAccess{}, false)
			apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","channel_id":null,"user_id":"1"}`)
			if _, ok := s.VoiceJoinAccess(1, 4); ok {
				t.Fatal("allowed rejoining the restricted game thread")
			}
		})
	}
}

func TestGuestVoiceInviteScope(t *testing.T) {
	s := newReady(t)
	perms := types.PermViewChannel | types.PermConnect | types.PermSpeak | types.PermReadMessageHistory | types.PermManageGuild
	apply(t, s, "GUILD_CREATE", `{"id":"1000","name":"Guest room","owner_id":"200","joined_at":null,"roles":[{"id":"1000","permissions":"`+perms.String()+`"}],"channels":[{"id":"2011","type":2}],"members":[{"user":{"id":"100"},"roles":[],"flags":16}],"voice_states":[]}`)
	want := VoiceAccess{GuildID: 1000, CanHear: true, CanSpeak: true, RequiresPTT: true}
	checkVoiceAccess(t, s, 100, 2011, want, true)
	checkVoiceAccess(t, s, 100, 2004, VoiceAccess{}, false)
	if got, ok := s.VoiceJoinAccess(100, 2011); !ok || got != want {
		t.Fatalf("guest VoiceJoinAccess = %+v, %t; want %+v, true", got, ok, want)
	}
	if got := s.Permissions(1000, 2011, 100); got.Has(types.PermReadMessageHistory) || got.Has(types.PermManageGuild) {
		t.Fatalf("guest permissions leaked history or administration: %v", got)
	}
	apply(t, s, "GUILD_DELETE", `{"id":"1000"}`)
	checkVoiceAccess(t, s, 100, 2011, VoiceAccess{}, false)
}

func TestVoiceSoundAccess(t *testing.T) {
	s := newReady(t)
	check := func(channel, source snowflake.ID, want bool) {
		t.Helper()
		if _, ok := s.VoiceSoundAccess(100, channel, source); ok != want {
			t.Fatalf("VoiceSoundAccess(100, %d, %d) = %t; want %t", channel, source, ok, want)
		}
	}
	grant := func(p types.Permissions) {
		t.Helper()
		apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"1000","role":{"id":"1000","permissions":"`+p.String()+`"}}`)
	}
	const base = types.PermViewChannel | types.PermConnect
	const play = base | types.PermSpeak | types.PermUseSoundboard
	const joined = `{"guild_id":"1000","user_id":"100","channel_id":"2004","session_id":"local",`
	grant(play)
	check(2004, 0, false)
	for _, flag := range []string{"mute", "deaf", "self_deaf", "suppress"} {
		apply(t, s, "VOICE_STATE_UPDATE", joined+`"`+flag+`":true}`)
		check(2004, 0, false)
	}
	apply(t, s, "VOICE_STATE_UPDATE", joined+`"self_mute":true}`)
	check(2004, 0, true)
	check(2004, 1000, true)
	grant(base | types.PermUseSoundboard)
	check(2004, 0, false)
	grant(base | types.PermSpeak)
	check(2004, 0, false)

	apply(t, s, "GUILD_CREATE", `{"id":"1200","properties":{"id":"1200"},"members":[{"user_id":"100"}]}`)
	grant(play | types.PermUseExternalSounds)
	check(2004, 1200, true)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"2004","permission_overwrites":[{"id":"100","type":1,"deny":"`+types.PermUseExternalSounds.String()+`"}]}`)
	check(2004, 1200, false)
	check(2004, 1000, true)

	apply(t, s, "CALL_CREATE", `{"channel_id":"5001","message_id":"5100","region":"eu","voice_states":[{"channel_id":"5001","user_id":"100","session_id":"local"}]}`)
	check(5001, 0, true)
	check(5001, 1200, true)
	apply(t, s, "GUILD_MEMBER_REMOVE", `{"guild_id":"1200","user":{"id":"100"}}`)
	check(5001, 1200, false)
	check(5001, 1100, false)

	apply(t, s, "CHANNEL_CREATE", `{"id":"2010","guild_id":"1000","type":13}`)
	apply(t, s, "STAGE_INSTANCE_CREATE", `{"id":"31","guild_id":"1000","channel_id":"2010"}`)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"1000","user_id":"100","channel_id":"2010","session_id":"local","suppress":false}`)
	check(2010, 0, false)
}

func TestVoiceJoinVerificationDeadlines(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		time.Sleep(time.Until(time.Date(2026, time.March, 4, 12, 0, 0, 0, time.UTC)))
		now := time.Now()
		account := snowflake.FromTime(now)
		s := New()
		apply(t, s, "READY", `{"user":{"id":"`+account.String()+`","email":"me@example.invalid","verified":true},
			"guilds":[{"id":"2","properties":{"verification_level":2},"joined_at":"`+now.Format(time.RFC3339)+`",
			"roles":[{"id":"2","permissions":"1049600"}],"channels":[{"id":"3","type":2}]}],
			"merged_members":[[{"user_id":"`+account.String()+`","roles":[],"joined_at":"2020-01-01T00:00:00Z"}]]}`)
		check := func(want bool) {
			t.Helper()
			if _, allowed := s.VoiceJoinAccess(account, 3); allowed != want {
				t.Fatalf("join at %v = %t, want %t", time.Since(now), allowed, want)
			}
			if scope, ok := s.ChannelScope(3); !ok || scope.ViewDenied || scope.ParticipationDenied == want {
				t.Fatalf("channel scope at %v = %+v", time.Since(now), scope)
			}
		}
		time.Sleep(5*time.Minute - time.Millisecond)
		check(false)
		time.Sleep(time.Millisecond)
		check(true)
		apply(t, s, "GUILD_UPDATE", `{"id":"2","verification_level":3}`)
		time.Sleep(5*time.Minute - time.Millisecond)
		check(false)
		time.Sleep(time.Millisecond)
		check(true)
		apply(t, s, "GUILD_UPDATE", `{"id":"2","verification_role_id":"4"}`)
		check(false)
		apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"2","user_id":"`+account.String()+`","roles":["4"]}`)
		check(true)
		apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","channel_id":"3","user_id":"`+account.String()+`","session_id":"here"}`)
		apply(t, s, "GUILD_UPDATE", `{"id":"2","verification_level":4}`)
		if a, ok := s.VoiceAccess(account, 3); !ok || !a.Joined {
			t.Fatal("raising the verification level interrupted an existing call")
		}
	})
}

func TestVoiceJoinCapacity(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1"},"guilds":[{
		"id":"2","properties":{"id":"2","owner_id":"9","max_video_channel_users":2,"max_stage_video_channel_users":1},
		"roles":[{"id":"2","permissions":"1049600"}],
		"channels":[{"id":"3","type":2,"user_limit":1},{"id":"4","type":13}],
		"stage_instances":[{"id":"5","channel_id":"4","guild_id":"2"}],
		"voice_states":[{"user_id":"6","channel_id":"3"},{"user_id":"7","channel_id":"4","self_stream":true}]
	}]}`)
	join := func(channel snowflake.ID, want bool) {
		t.Helper()
		if _, ok := s.VoiceJoinAccess(1, channel); ok != want {
			t.Fatalf("VoiceJoinAccess(1, %d) allowed = %t, want %t", channel, ok, want)
		}
	}
	join(3, false)
	join(4, false)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"3","user_limit":2}`)
	join(3, true)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"3","user_limit":0}`)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"8","channel_id":"3","self_stream":true}`)
	join(3, true)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"8","channel_id":"3","self_video":true}`)
	join(3, false)
	permissions := types.PermViewChannel | types.PermConnect | types.PermMoveMembers
	apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"2","role":{"id":"2","permissions":"`+permissions.String()+`"}}`)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"3","user_limit":1}`)
	join(3, true)
	join(4, false)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"9","channel_id":"3"}`)
	join(3, false)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"7","channel_id":"4"}`)
	join(4, true)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"1","channel_id":"3","session_id":"here"}`)
	if a, ok := s.VoiceAccess(1, 3); !ok || !a.Joined || !a.CanHear {
		t.Fatal("a full room interrupted an existing call")
	}
}

func TestVoiceJoinWaitsForExitAcrossDevices(t *testing.T) {
	s := newReady(t)
	apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"1000","role":{"id":"1000","permissions":"1049600"}}`)
	apply(t, s, "CHANNEL_CREATE", `{"id":"4100","type":1,"recipient_ids":["200"]}`)
	check := func(want bool) {
		t.Helper()
		for _, channel := range []snowflake.ID{2004, 4100} {
			if _, ok := s.VoiceJoinAccess(100, channel); ok != want {
				t.Fatalf("VoiceJoinAccess(100, %d) allowed = %t, want %t", channel, ok, want)
			}
		}
	}
	check(true)
	apply(t, s, "VOICE_STATE_UPDATE", `{"user_id":"100","session_id":"other","guild_id":"1000","channel_id":"2004"}`)
	check(false)
	apply(t, s, "VOICE_STATE_UPDATE", `{"user_id":"100","guild_id":"1000","channel_id":null}`)
	check(true)
	apply(t, s, "VOICE_STATE_UPDATE", `{"user_id":"100","session_id":"other","channel_id":"4100"}`)
	check(false)
	apply(t, s, "VOICE_STATE_UPDATE", `{"user_id":"100","channel_id":null}`)
	check(true)
}

func TestVoiceAccessGuildSession(t *testing.T) {
	s := newReady(t)
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"1000","user_id":"100","roles":["1002"]}`)
	for _, tc := range []struct {
		flags       string
		speak, hear bool
	}{
		{`"self_mute":true,"self_deaf":true`, true, true},
		{`"mute":true`, false, true},
		{`"suppress":true`, false, true},
		{`"deaf":true`, false, false},
	} {
		apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"1000","user_id":"100","channel_id":"2004","session_id":"voice",`+tc.flags+`}`)
		checkVoiceAccess(t, s, 100, 2004, VoiceAccess{
			GuildID: 1000, CanSpeak: tc.speak, CanPriority: tc.speak, CanHear: tc.hear, CanVideo: true, CanShare: true, ScreenPerks: Screen60FPS,
			Joined: true, SessionID: "voice",
		}, true)
	}
	apply(t, s, "CHANNEL_CREATE", `{"id":"2010","guild_id":"1000","type":2}`)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"1000","user_id":"100","channel_id":"2010","session_id":"elsewhere","deaf":true}`)
	checkVoiceAccess(t, s, 100, 2004, VoiceAccess{GuildID: 1000, CanSpeak: true, CanPriority: true, CanHear: true}, true)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"2010","nsfw":true}`)
	apply(t, s, "USER_UPDATE", `{"id":"100","nsfw_allowed":false}`)
	checkVoiceAccess(t, s, 100, 2010, VoiceAccess{}, false)
}

func TestScreenPerksFollowAccountAndGuild(t *testing.T) {
	s := newReady(t)
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"1000","user_id":"100","roles":["1002"]}`)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"1000","user_id":"100","channel_id":"2004","session_id":"voice"}`)
	check := func(fast, hd, source bool) {
		t.Helper()
		a, ok := s.VoiceAccess(100, 2004)
		p := a.ScreenPerks
		if !ok || !a.CanShare || !p.Allows(720, 30) || !p.Allows(0, 5) || p.Allows(720, 5) ||
			p.Allows(720, 60) != fast || p.Allows(1080, 15) != hd || p.Allows(1440, 60) != hd ||
			p.Allows(0, 15) != source || p.Allows(0, 60) != source {
			t.Fatalf("access = %+v, want fast %t, HD %t, source %t", a, fast, hd, source)
		}
	}
	check(true, false, false)
	apply(t, s, "GUILD_UPDATE", `{"id":"1000","premium_tier":2}`)
	check(true, true, false)
	apply(t, s, "GUILD_UPDATE", `{"id":"1000","premium_tier":0}`)
	check(false, false, false)
	apply(t, s, "USER_UPDATE", `{"id":"100","premium_type":1}`)
	check(true, true, false)
	apply(t, s, "USER_UPDATE", `{"id":"100","premium_type":2}`)
	check(true, true, true)
	apply(t, s, "USER_UPDATE", `{"id":"100","perks":{"active_perks_bitmask":["9223372036854776832"]}}`)
	check(false, false, true)
	apply(t, s, "USER_UPDATE", `{"id":"100","perks":{"active_perks_bitmask":[512]}}`)
	check(true, true, false)
	apply(t, s, "USER_UPDATE", `{"id":"100","perks":{"active_perks_bitmask":[]}}`)
	check(false, false, false)
	apply(t, s, "USER_UPDATE", `{"id":"100","premium_type":3,"perks":null}`)
	check(false, false, false)
}

func TestStageAccessFollowsLiveInstance(t *testing.T) {
	s := newReady(t)
	apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"1000","role":{"id":"1000","permissions":"1049600"}}`)
	apply(t, s, "CHANNEL_CREATE", `{"id":"2010","guild_id":"1000","type":13}`)
	const first = `{"id":"31","guild_id":"1000","channel_id":"2010","topic":"First"}`
	const next = `{"id":"32","guild_id":"1000","channel_id":"2010","topic":"Next","privacy_level":2}`
	apply(t, s, "STAGE_INSTANCE_CREATE", first)
	checkVoiceAccess(t, s, 100, 2010, VoiceAccess{GuildID: 1000, StageID: 31, CanHear: true}, true)
	apply(t, s, "STAGE_INSTANCE_CREATE", next)
	apply(t, s, "STAGE_INSTANCE_DELETE", first)
	apply(t, s, "STAGE_INSTANCE_UPDATE", first)
	apply(t, s, "STAGE_INSTANCE_UPDATE", `{"id":"32","guild_id":"1000","channel_id":"2010","topic":"Edited"}`)
	want := VoiceAccess{GuildID: 1000, StageID: 32, CanHear: true}
	checkVoiceAccess(t, s, 100, 2010, want, true)
	snap, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(snap, []byte(`"topic":"Edited"`)) || !bytes.Contains(snap, []byte(`"privacy_level":2`)) {
		t.Fatal("snapshot lost the new topic or the unchanged privacy level")
	}
	restored := New()
	apply(t, restored, "READY", string(snap))
	checkVoiceAccess(t, restored, 100, 2010, want, true)
	apply(t, restored, "STAGE_INSTANCE_DELETE", next)
	idle := VoiceAccess{GuildID: 1000, StageID: 2010, CanHear: true}
	checkVoiceAccess(t, restored, 100, 2010, idle, true)
	apply(t, s, "CHANNEL_DELETE", `{"id":"2010","guild_id":"1000"}`)
	apply(t, s, "CHANNEL_CREATE", `{"id":"2010","guild_id":"1000","type":13}`)
	checkVoiceAccess(t, s, 100, 2010, idle, true)
}

func TestStageAccessRequiresAcceptedInvitationAndAge(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1"},"regional_feature_config":{"age_gated_features":128},
		"guilds":[{"id":"2","properties":{"id":"2","owner_id":"9"},
		"roles":[{"id":"2","permissions":"1049856"}],"channels":[{"id":"3","type":13}],
		"stage_instances":[{"id":"4","guild_id":"2","channel_id":"3"}]}]}`)
	const state = `{"guild_id":"2","user_id":"1","channel_id":"3","session_id":"local",`
	want := VoiceAccess{GuildID: 2, StageID: 4, Joined: true, SessionID: "local", CanHear: true}
	apply(t, s, "VOICE_STATE_UPDATE", state+`"suppress":false}`)
	checkVoiceAccess(t, s, 1, 3, want, true)
	apply(t, s, "USER_UPDATE", `{"id":"1","age_verification_status":3}`)
	want.CanSpeak, want.CanPriority = true, true
	checkVoiceAccess(t, s, 1, 3, want, true)
	want.CanSpeak, want.CanPriority = false, false
	want.StageRevocations = 1
	for _, flags := range []string{
		`"suppress":true`, `"suppress":true,"request_to_speak_timestamp":"2026-03-05T00:00:00Z"`,
		`"suppress":false,"request_to_speak_timestamp":"2026-03-05T00:00:00Z"`, `"suppress":false,"mute":true`,
	} {
		apply(t, s, "VOICE_STATE_UPDATE", state+flags+`}`)
		checkVoiceAccess(t, s, 1, 3, want, true)
	}
	apply(t, s, "VOICE_STATE_UPDATE", state+`"suppress":false,"request_to_speak_timestamp":null}`)
	apply(t, s, "USER_UPDATE", `{"id":"1","age_verification_status":2}`)
	checkVoiceAccess(t, s, 1, 3, want, true)
	apply(t, s, "USER_UPDATE", `{"id":"1","age_verification_status":4}`)
	want.CanSpeak, want.CanPriority = true, true
	checkVoiceAccess(t, s, 1, 3, want, true)
	apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"2","role":{"id":"2","permissions":"1024"}}`)
	checkVoiceAccess(t, s, 1, 3, VoiceAccess{}, false)
}

func TestStageCameraCapacity(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1"},"guilds":[{
		"id":"2","properties":{"id":"2","owner_id":"9","max_stage_video_channel_users":6},
		"roles":[{"id":"2","permissions":"1050112"}],"channels":[{"id":"3","type":13},{"id":"4","type":2}],
		"stage_instances":[{"id":"5","channel_id":"3","guild_id":"2"}],
		"voice_states":[{"user_id":"1","channel_id":"3","self_mute":true,"self_video":true},
		{"user_id":"7","channel_id":"3","self_video":true},{"user_id":"8","channel_id":"3","self_video":true},
		{"user_id":"9","channel_id":"3","self_video":true},{"user_id":"10","channel_id":"3","self_video":true},
		{"user_id":"11","channel_id":"3","self_video":true,"request_to_speak_timestamp":"2026-03-05T00:00:00Z"}]
	}]}`)
	check := func(want bool) {
		t.Helper()
		a, ok := s.VoiceAccess(1, 3)
		if !ok || !a.CanSpeak || a.CanVideo != want {
			t.Fatalf("Stage access = %+v, %t, want camera %t", a, ok, want)
		}
	}
	check(true)
	if !s.StageCamera(2, 3, 5, 7) || s.StageCamera(2, 3, 5, 11) || s.StageCamera(2, 3, 6, 7) {
		t.Fatal("only accepted speakers on this Stage can publish video")
	}
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"11","channel_id":"3","self_video":true}`)
	check(false)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"11","channel_id":"4","self_video":true}`)
	check(true)
	apply(t, s, "GUILD_UPDATE", `{"id":"2","max_stage_video_channel_users":5}`)
	check(true)
	apply(t, s, "PASSIVE_UPDATE_V2", `{"guild_id":"2","updated_voice_states":[{"user_id":"12","channel_id":"3","suppress":true}]}`)
	check(false)
	apply(t, s, "PASSIVE_UPDATE_V2", `{"guild_id":"2","removed_voice_states":["12"]}`)
	check(true)
	apply(t, s, "GUILD_UPDATE", `{"id":"2","max_stage_video_channel_users":0}`)
	check(false)
	apply(t, s, "GUILD_UPDATE", `{"id":"2","max_stage_video_channel_users":50,"afk_channel_id":"3"}`)
	check(false)
	apply(t, s, "GUILD_UPDATE", `{"id":"2","afk_channel_id":null}`)
	check(true)
	apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"2","role":{"id":"2","permissions":"1049600"}}`)
	check(false)
}

func TestStageScreenCapacity(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1"},"guilds":[{
		"id":"2","properties":{"id":"2","owner_id":"9","max_stage_video_channel_users":3},
		"roles":[{"id":"2","permissions":"1050112"}],"channels":[{"id":"3","type":13,"rtc_region":"us-west"}],
		"stage_instances":[{"id":"5","channel_id":"3","guild_id":"2"}]
	}]}`)
	const local = `{"guild_id":"2","channel_id":"3","user_id":"1","session_id":"local",`
	check := func(share, camera bool) {
		t.Helper()
		a, ok := s.VoiceAccess(1, 3)
		if !ok || a.CanShare != share || a.CanVideo != camera || a.Region != "us-west" {
			t.Fatalf("Stage access = %+v, want screen %t and camera %t", a, share, camera)
		}
	}
	apply(t, s, "VOICE_STATE_UPDATE", local+`"suppress":true}`)
	check(false, false)
	apply(t, s, "VOICE_STATE_UPDATE", local+`"self_mute":true}`)
	check(true, true)
	apply(t, s, "VOICE_STATE_UPDATE", local+`"self_stream":true}`)
	check(true, true)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","channel_id":"3","user_id":"4","self_stream":true}`)
	check(false, true)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","channel_id":"3","user_id":"4","self_video":true}`)
	check(true, true)
	apply(t, s, "GUILD_UPDATE", `{"id":"2","max_stage_video_channel_users":1}`)
	check(false, false)
}

func TestVoiceAccessPrivateCall(t *testing.T) {
	s := newReady(t)
	apply(t, s, "CHANNEL_CREATE", `{"id":"4100","type":1,"recipient_ids":["100","200","200"]}`)
	idle := VoiceAccess{CanHear: true, CanSpeak: true, CanRing: true}
	checkVoiceAccess(t, s, 100, 4100, idle, true)
	checkVoiceAccess(t, s, 200, 4100, VoiceAccess{}, false)
	apply(t, s, "CALL_CREATE", `{"channel_id":"4100","message_id":"4200","ringing":["100"]}`)
	want := idle
	want.Incoming, want.MessageID = true, 4200
	checkVoiceAccess(t, s, 100, 4100, want, true)
	apply(t, s, "CALL_UPDATE", `{"channel_id":"4100","region":"eu"}`)
	want.Active = true
	checkVoiceAccess(t, s, 100, 4100, want, true)
	apply(t, s, "VOICE_STATE_UPDATE", `{"channel_id":"4100","user_id":"100","session_id":"private","self_mute":true}`)
	want.Incoming, want.Joined, want.SessionID = false, true, "private"
	want.CanVideo, want.CanShare, want.Region = true, true, "eu"
	checkVoiceAccess(t, s, 100, 4100, want, true)
	checkVoiceAccess(t, s, 100, 5001, idle, true)
	apply(t, s, "CALL_DELETE", `{"channel_id":"4100","unavailable":true}`)
	want = idle
	want.MessageID = 4200
	checkVoiceAccess(t, s, 100, 4100, want, true)
	apply(t, s, "CALL_DELETE", `{"channel_id":"4100"}`)
	checkVoiceAccess(t, s, 100, 4100, idle, true)
	apply(t, s, "CHANNEL_DELETE", `{"id":"4100"}`)
	checkVoiceAccess(t, s, 100, 4100, VoiceAccess{}, false)
}

func TestVoiceRingEligibility(t *testing.T) {
	s := newReady(t)
	apply(t, s, "CHANNEL_CREATE", `{"id":"4100","type":1,"recipient_ids":["100","300"]}`)
	apply(t, s, "CHANNEL_CREATE", `{"id":"4101","type":3,"recipient_ids":["200","300"],"application_id":"800"}`)
	check := func(id snowflake.ID, ring bool) {
		t.Helper()
		a, ok := s.VoiceJoinAccess(100, id)
		if !ok || a.CanRing != ring {
			t.Fatalf("channel %d: join=%v ring=%v, want join=true ring=%v", id, ok, a.CanRing, ring)
		}
	}
	check(4100, false)
	check(4101, false)
	check(5001, true)
	apply(t, s, "RELATIONSHIP_ADD", `{"id":"300","user_id":"300","type":1}`)
	check(4100, true)
	apply(t, s, "RELATIONSHIP_REMOVE", `{"id":"300","type":1}`)
	check(4100, false)
}

func TestVoiceAccessPrivateDenials(t *testing.T) {
	s := newReady(t)
	for _, tc := range []struct{ name, channel string }{
		{"self only", `{"id":"4100","type":1,"recipient_ids":["100"]}`},
		{"unknown", `{"id":"4100","type":1,"recipient_ids":["999"]}`},
		{"multiple peers", `{"id":"4100","type":1,"recipient_ids":["200","999"]}`},
		{"bot", `{"id":"4100","type":1,"recipient_ids":["400"]}`},
		{"system", `{"id":"4100","type":1,"recipients":[{"id":"800","system":true}]}`},
		{"guild", `{"id":"4100","type":1,"guild_id":"1000","recipient_ids":["200"]}`},
		{"request", `{"id":"4100","type":1,"is_message_request":true,"recipient_ids":["200"]}`},
		{"spam", `{"id":"4100","type":1,"is_spam":true,"recipient_ids":["200"]}`},
		{"spam flag", `{"id":"4100","type":3,"flags":32,"recipient_ids":["200"]}`},
		{"unlisted", `{"id":"4100","type":3,"flags":67108864,"recipient_ids":["200"]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			apply(t, s, "CHANNEL_CREATE", tc.channel)
			checkVoiceAccess(t, s, 100, 4100, VoiceAccess{}, false)
		})
	}
}

func TestStreamGroupMembership(t *testing.T) {
	s := newReady(t)
	apply(t, s, "CALL_CREATE", `{"channel_id":"5001","message_id":"5100","region":"eu","voice_states":[
		{"channel_id":"5001","user_id":"100","session_id":"local"},
		{"channel_id":"5001","user_id":"300","session_id":"peer","self_stream":true}
	]}`)
	check := func(want bool) {
		t.Helper()
		_, generation := s.StreamAccess(100, 5001, 300, "peer")
		if (generation != 0) != want {
			t.Fatalf("share generation = %d, want access %t", generation, want)
		}
	}
	check(true)
	apply(t, s, "RELATIONSHIP_ADD", `{"id":"300","type":1,"user_ignored":true}`)
	check(false)
	apply(t, s, "RELATIONSHIP_UPDATE", `{"id":"300","type":1,"user_ignored":false}`)
	check(true)
	apply(t, s, "CHANNEL_RECIPIENT_REMOVE", `{"channel_id":"5001","user":{"id":"300"}}`)
	check(false)
	if a, ok := s.VoiceAccess(100, 5001); !ok || !a.Joined {
		t.Fatal("removing one of two peers ended the group call")
	}
}

func TestStreamStageAudience(t *testing.T) {
	s := newReady(t)
	apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"1000","role":{"id":"1000","permissions":"1049600"}}`)
	apply(t, s, "CHANNEL_CREATE", `{"id":"2010","guild_id":"1000","type":13}`)
	apply(t, s, "STAGE_INSTANCE_CREATE", `{"id":"31","guild_id":"1000","channel_id":"2010","topic":"Talk"}`)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"1000","channel_id":"2010","user_id":"100","session_id":"local","suppress":true}`)
	const owner = `{"guild_id":"1000","channel_id":"2010","user_id":"300","session_id":"peer","self_stream":true`
	apply(t, s, "VOICE_STATE_UPDATE", owner+`}`)
	first, generation := s.StreamAccess(100, 2010, 300, "peer")
	if first.CanSpeak || !first.CanHear || generation == 0 {
		t.Fatalf("listener access = %+v, generation %d", first, generation)
	}
	for _, role := range []string{`,"suppress":true}`, `,"request_to_speak_timestamp":"2026-03-05T00:00:00Z"}`} {
		apply(t, s, "VOICE_STATE_UPDATE", owner+role)
		if _, got := s.StreamAccess(100, 2010, 300, "peer"); got != 0 {
			t.Fatal("received a stream from a listener or an unaccepted invitation")
		}
	}
	apply(t, s, "VOICE_STATE_UPDATE", owner+`}`)
	if _, got := s.StreamAccess(100, 2010, 300, "peer"); got == 0 || got == generation {
		t.Fatal("promotion did not require a new watch")
	}
}

func TestVoiceAccessGroupRecipients(t *testing.T) {
	s := newReady(t)
	apply(t, s, "CALL_CREATE", `{"channel_id":"5001","message_id":"5100","region":"eu"}`)
	apply(t, s, "RELATIONSHIP_ADD", `{"id":"200","type":2}`)
	want := VoiceAccess{CanSpeak: true, CanHear: true, CanRing: true, Active: true, MessageID: 5100}
	checkVoiceAccess(t, s, 100, 5001, want, true)
	apply(t, s, "RELATIONSHIP_ADD", `{"id":"300","type":3}`)
	checkVoiceAccess(t, s, 100, 5001, VoiceAccess{}, false)
	apply(t, s, "RELATIONSHIP_UPDATE", `{"id":"300","type":4}`)
	checkVoiceAccess(t, s, 100, 5001, VoiceAccess{}, false)
	apply(t, s, "RELATIONSHIP_UPDATE", `{"id":"300","type":1,"user_ignored":true}`)
	checkVoiceAccess(t, s, 100, 5001, VoiceAccess{}, false)
	apply(t, s, "RELATIONSHIP_UPDATE", `{"id":"300","type":1,"user_ignored":false}`)
	checkVoiceAccess(t, s, 100, 5001, want, true)
	apply(t, s, "CHANNEL_RECIPIENT_REMOVE", `{"channel_id":"5001","user":{"id":"300"}}`)
	checkVoiceAccess(t, s, 100, 5001, VoiceAccess{}, false)
}

func TestChannelsRestrictedByName(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1","nsfw_allowed":false},"guilds":[{
		"id":"2","roles":[{"id":"2","permissions":"1024"}],"members":[{"user_id":"1","roles":[]}],
		"channels":[{"id":"3","type":0,"name":"nsfw-art"},{"id":"4","type":0,"name":"nsfwish"},{"id":"5","type":15,"name":"nsfw"}],
		"threads":[{"id":"6","type":11,"parent_id":"3","name":"sketches"}]}]}`)
	for id, visible := range map[snowflake.ID]bool{3: false, 4: true, 5: true, 6: false} {
		if scope, ok := s.ChannelScope(id); !ok || scope.ViewDenied == visible {
			t.Errorf("channel %d denied = %t, want %t", id, scope.ViewDenied, !visible)
		}
	}
}
