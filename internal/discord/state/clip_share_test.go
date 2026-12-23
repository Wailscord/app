package state

import (
	"fmt"
	"testing"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestClipShareAudience(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"session_id":"s","user":{"id":"10"},"guilds":[{"id":"100","owner_id":"20",
		"roles":[{"id":"100","permissions":"274877942784"}],"members":[{"user_id":"10"}],
		"channels":[{"id":"101","type":0},{"id":"102","type":0,"permission_overwrites":[{"type":1,"id":"10","deny":"1024"}]},
		{"id":"103","type":0,"flags":67108864},{"id":"104","type":20},{"id":"105","type":0,"nsfw":true}],
		"threads":[{"id":"106","type":11,"parent_id":"101","thread_metadata":{"archived":false}}]}],
		"private_channels":[{"id":"201","type":1,"recipients":[{"id":"11"}]},
		{"id":"202","type":3,"recipients":[{"id":"11"},{"id":"12"}]}]}`)
	guild := GameInviteAudience{GuildID: 100}
	dm := GameInviteAudience{Type: types.ChannelDM, RecipientIDs: []snowflake.ID{11}}
	group := GameInviteAudience{Type: types.ChannelGroupDM, RecipientIDs: []snowflake.ID{11, 12}}
	thread := GameInviteAudience{Type: types.ChannelPublicThread, GuildID: 100}
	can := func(id snowflake.ID, audience GameInviteAudience) bool {
		return s.CanShareClips(10, "s", id, audience, nil, ClipShareAccess{Largest: 1})
	}
	for id, target := range map[snowflake.ID]GameInviteAudience{101: guild, 106: thread, 201: dm, 202: group} {
		if !can(id, target) || s.CanShareClips(11, "s", id, target, nil, ClipShareAccess{}) || s.CanShareClips(10, "old", id, target, nil, ClipShareAccess{}) {
			t.Errorf("lost account or session boundary on %d", id)
		}
	}
	if can(102, guild) || can(103, guild) || can(104, GameInviteAudience{Type: types.ChannelGuildSpace, GuildID: 100}) || can(105, guild) ||
		can(201, group) || can(202, dm) || can(101, GameInviteAudience{GuildID: 200}) || s.CanShareClips(10, "s", 201, dm, nil, ClipShareAccess{Official: true}) {
		t.Fatal("accepted a hidden, incompatible or replaced destination")
	}
	apply(t, s, "CHANNEL_RECIPIENT_ADD", `{"channel_id":"202","user":{"id":"13"}}`)
	apply(t, s, "THREAD_UPDATE", `{"id":"106","guild_id":"100","type":11,"parent_id":"101","thread_metadata":{"archived":true}}`)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"101","permission_overwrites":[{"type":1,"id":"10","deny":"32768"}]}`)
	if can(202, group) || can(106, thread) || can(101, guild) || !s.CanShareCheckpoint(10, "s", 101, guild, nil) {
		t.Fatal("lost the reviewed group, archive or attachment permission gate")
	}
	apply(t, s, "CHANNEL_UPDATE", `{"id":"101","permission_overwrites":[]}`)
	if !can(101, guild) || can(106, thread) {
		t.Fatal("restoring attachment permission must not unarchive a thread")
	}
	apply(t, s, "GUILD_MEMBER_REMOVE", `{"guild_id":"100","user":{"id":"10"}}`)
	if can(101, guild) {
		t.Fatal("sent using @everyone permissions after leaving the guild")
	}
}

func TestClipShareBasicTreatment(t *testing.T) {
	s := New()
	hash := murmur3([]byte("2026-11-eclair"))
	for _, tc := range []struct {
		account, premium, flags, limit int
	}{{10, 3, 0, 100}, {11, 3, 0, 50}, {10, 3, 8, 50}, {10, 1, 0, 50}, {10, 0, 0, 20}} {
		apply(t, s, "READY", fmt.Sprintf(`{"session_id":"s","user":{"id":"10","premium_type":%d},
			"apex_experiments":{"assignments":{"1":{"%d":{"assignments":[[%d,1,%d]]}}}},
			"guilds":[{"id":"100","owner_id":"10","members":[{"user_id":"10"}],"channels":[{"id":"101","type":0}]}]}`, tc.premium, tc.account, hash, tc.flags))
		can := func(size int, total int64) bool {
			return s.CanShareClips(10, "s", 101, GameInviteAudience{GuildID: 100}, nil, ClipShareAccess{Largest: size, Total: total})
		}
		if !can(tc.limit<<20, int64(tc.limit)<<20) || can(tc.limit<<20+1, int64(tc.limit)<<20+1) {
			t.Fatalf("incorrect tier for %+v", tc)
		}
		apply(t, s, "GUILD_UPDATE", `{"id":"100","features":["MAX_FILE_SIZE_100_MB"]}`)
		if !can(100<<20, 500<<20) || can(100<<20, 500<<20+1) || can(100<<20+1, 500<<20) {
			t.Fatal("guild feature or cumulative cap not honored")
		}
	}
}

func TestClipShareOfficialAndReply(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"session_id":"s","user":{"id":"10"},"guilds":[{"id":"100","owner_id":"10",
		"features":["VERIFIED"],"members":[{"user_id":"10"}],"channels":[{"id":"101","type":0},{"id":"102","type":2}]}]}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"300","channel_id":"101","author":{"id":"11"}}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"301","channel_id":"101","author":{"id":"11"},"flags":64}`)
	can := func(id snowflake.ID, kind int, reply snowflake.ID) bool {
		return s.CanShareClips(10, "s", id, GameInviteAudience{GuildID: 100, Type: kind}, nil, ClipShareAccess{Official: true, ReplyID: reply})
	}
	if !can(101, 0, 300) || can(101, 0, 301) || can(102, 2, 0) {
		t.Fatal("official reply must target a visible message in an eligible channel")
	}
	apply(t, s, "GUILD_UPDATE", `{"id":"100","features":[]}`)
	if can(101, 0, 300) {
		t.Fatal("official reply remained eligible after verification was removed")
	}
}

func TestClipShareFreshDMAndUploadLimits(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"session_id":"s","user":{"id":"10"},"users":[{"id":"11"},{"id":"12"}],
		"guilds":[{"id":"100","premium_tier":2,"roles":[{"id":"100","permissions":"35840"}],
		"members":[{"user_id":"10"}],"channels":[{"id":"101","type":0}]}]}`)
	dm := GameInviteAudience{Type: types.ChannelDM, RecipientIDs: []snowflake.ID{11}}
	opened := &types.Channel{ID: 201, Type: types.ChannelDM, Recipients: []types.User{{ID: 11}}}
	can := func(size int) bool { return s.CanShareClips(10, "s", 201, dm, opened, ClipShareAccess{Largest: size}) }
	guild := func(size int) bool {
		return s.CanShareClips(10, "s", 101, GameInviteAudience{GuildID: 100}, nil, ClipShareAccess{Largest: size})
	}
	if !can(20<<20) || can(20<<20+1) || !guild(50<<20) || guild(50<<20+1) {
		t.Fatal("ignored the free account limit or destination's boost tier")
	}
	if s.CanShareClips(10, "s", 201, dm, opened, ClipShareAccess{TTS: true}) {
		t.Fatal("allowed TTS outside a guild")
	}
	if s.CanShareClips(10, "old", 201, dm, opened, ClipShareAccess{}) || s.CanShareClips(10, "s", 202, dm, opened, ClipShareAccess{}) {
		t.Fatal("reused a fresh DM from a different session or channel")
	}
	apply(t, s, "GUILD_UPDATE", `{"id":"100","premium_tier":3}`)
	apply(t, s, "USER_UPDATE", `{"id":"10","premium_type":3}`)
	if !can(50<<20) || can(50<<20+1) || !guild(100<<20) || guild(100<<20+1) {
		t.Fatal("ignored personal or boosted upload limits")
	}
	apply(t, s, "USER_UPDATE", `{"id":"10","premium_type":2}`)
	if !can(500<<20) || can(500<<20+1) || !guild(500<<20) {
		t.Fatal("ignored personal upload allowance")
	}
	apply(t, s, "CHANNEL_CREATE", `{"id":"201","type":1,"recipients":[{"id":"12"}]}`)
	if can(1) {
		t.Fatal("REST lookup overrode a different live DM recipient")
	}
}
