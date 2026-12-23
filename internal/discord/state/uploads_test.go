package state

import (
	"fmt"
	"testing"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestUploadLimits(t *testing.T) {
	s := New()
	hash := murmur3([]byte("2026-09-nitro-file-upload-rollout"))
	ready := func(user, session, assignments string) {
		apply(t, s, "READY", fmt.Sprintf(`{"session_id":"%s","user":{"id":"%s","premium_type":2},
			"apex_experiments":{"assignments":{"1":{"10":{"assignments":[%s]}}}},
			"guilds":[{"id":"100","owner_id":"%s","members":[{"user_id":"%s"}],"channels":[{"id":"101","type":0}]}]}`,
			session, user, assignments, user, user))
	}
	check := func(account snowflake.ID, session string, largest int, total int64, want bool) {
		t.Helper()
		audience := GameInviteAudience{GuildID: 100}
		ordinary := s.CanUploadAttachments(account, session, 101, audience, "message", largest, total)
		clips := s.CanShareClips(account, session, 101, audience, nil, ClipShareAccess{Largest: largest, Total: total})
		if ordinary != want || clips != want {
			t.Fatalf("largest %d, total %d: attachments = %t, clips = %t; want both %t", largest, total, ordinary, clips, want)
		}
	}
	const oldLimit, newLimit = 500 << 20, 1 << 30
	bucket := fmt.Sprintf(`[%d,1,0]`, hash)
	ready("10", "s", bucket)
	check(10, "s", newLimit, newLimit, true)
	check(10, "s", newLimit, newLimit+1, false)
	check(10, "s", newLimit+1, newLimit+1, false)
	apply(t, s, "USER_UPDATE", `{"id":"10","premium_type":0}`)
	check(10, "s", 20<<20, 20<<20, true)
	check(10, "s", 20<<20+1, 20<<20+1, false)
	apply(t, s, "GUILD_UPDATE", `{"id":"100","features":["MAX_FILE_SIZE_100_MB"]}`)
	check(10, "s", 100<<20, 1000<<20, true)
	check(10, "s", 100<<20+1, 1000<<20, false)
	apply(t, s, "GUILD_UPDATE", `{"id":"100","features":["MAX_FILE_SIZE_50_MB"]}`)
	check(10, "s", 50<<20, 50<<20, true)
	check(10, "s", 50<<20+1, 50<<20+1, false)

	ready("11", "next", bucket)
	check(10, "s", 1, 1, false)
	check(11, "next", oldLimit+1, oldLimit+1, false)
	for _, rows := range []string{bucket + fmt.Sprintf(`,[%d,1,8]`, hash), fmt.Sprintf(`[%d,2,0]`, hash), ""} {
		ready("10", "new", rows)
		check(10, "s", 1, 1, false)
		check(10, "new", oldLimit, oldLimit, true)
		check(10, "new", oldLimit+1, oldLimit+1, false)
		check(10, "new", oldLimit, oldLimit+1, false)
	}
}

func TestUploadPrivateAudience(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"session_id":"s","user":{"id":"10"},"private_channels":[
		{"id":"20","type":1,"recipients":[{"id":"11","bot":true}]},
		{"id":"21","type":3,"recipients":[{"id":"12"},{"id":"13"}]},
		{"id":"22","type":1,"recipients":[{"id":"14","system":true,"bot":true}]},
		{"id":"23","type":1,"recipient_ids":["12"],"is_message_request":true}]}`)
	can := func(channel snowflake.ID, kind string, typ int, ids ...snowflake.ID) bool {
		return s.CanUploadAttachments(10, "s", channel, GameInviteAudience{Type: typ, RecipientIDs: ids}, kind, 1, 1)
	}
	for _, kind := range []string{"message", "command", "voice"} {
		if !can(20, kind, 1, 11) || !can(21, kind, 3, 12, 13) || can(22, kind, 1, 14) || can(23, kind, 1, 12) {
			t.Fatalf("%s: expected only the listed bot DM and group to be writable", kind)
		}
	}
	if can(20, "forum", 1, 11) || can(20, "message", 3, 11) || can(20, "message", 1, 12) || can(20, "Message", 1, 11) {
		t.Fatal("accepted an incompatible upload kind, channel type or recipient")
	}
	apply(t, s, "CHANNEL_RECIPIENT_ADD", `{"channel_id":"21","user":{"id":"15"}}`)
	if can(21, "message", 3, 12, 13) || !can(21, "message", 3, 12, 13, 15) {
		t.Fatal("group additions must invalidate the previous audience")
	}
	apply(t, s, "CHANNEL_RECIPIENT_REMOVE", `{"channel_id":"21","user":{"id":"13"}}`)
	if can(21, "message", 3, 12, 13, 15) || can(21, "message", 3, 12, 13) || !can(21, "message", 3, 12, 15) {
		t.Fatal("group removal or replacement did not invalidate the reviewed audience")
	}
	apply(t, s, "RELATIONSHIP_ADD", `{"id":"11","type":2}`)
	apply(t, s, "RELATIONSHIP_ADD", `{"id":"15","type":2}`)
	if can(20, "command", 1, 11) || can(21, "voice", 3, 12, 15) {
		t.Fatal("allowed uploads after blocking a recipient")
	}
}

func TestUploadGuildGrants(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"session_id":"s","user":{"id":"10"},"guilds":[{"id":"100",
		"roles":[{"id":"100","permissions":"3072"},{"id":"200","permissions":"32768"}],"members":[{"user_id":"10","roles":["200"]}],
		"channels":[{"id":"101","type":0},{"id":"102","type":15},{"id":"103","type":16},{"id":"104","type":15,"flags":4194304},
		{"id":"105","type":15,"flags":524288},{"id":"106","type":4},{"id":"107","type":2},{"id":"108","type":5},{"id":"109","type":13}]}]}`)
	can := func(id snowflake.ID, typ int, kind string) bool {
		return s.CanUploadAttachments(10, "s", id, GameInviteAudience{GuildID: 100, Type: typ}, kind, 1, 1)
	}
	for id, typ := range map[snowflake.ID]int{101: 0, 107: 2, 108: 5, 109: 13} {
		if !can(id, typ, "message") || !can(id, typ, "command") || can(id, typ, "voice") || can(id, typ, "forum") {
			t.Fatalf("channel %d: expected chat and personal command files only", id)
		}
	}
	if !can(102, 15, "forum") || !can(103, 16, "forum") || can(102, 15, "message") || can(103, 16, "command") ||
		can(104, 15, "forum") || can(105, 15, "forum") || can(106, 4, "message") {
		t.Fatal("expected forum posts only on ordinary forum and media parents")
	}
	for _, audience := range []GameInviteAudience{{GuildID: 200}, {GuildID: 100, RecipientIDs: []snowflake.ID{11}}, {GuildID: 100, Type: 5}} {
		if s.CanUploadAttachments(10, "s", 101, audience, "message", 1, 1) {
			t.Fatalf("accepted different audience %+v", audience)
		}
	}
	for _, sizes := range [][2]int{{0, 0}, {-1, 1}, {1, 0}, {2, 1}} {
		if s.CanUploadAttachments(10, "s", 101, GameInviteAudience{GuildID: 100}, "message", sizes[0], int64(sizes[1])) {
			t.Fatalf("accepted invalid byte counts %v", sizes)
		}
	}
	apply(t, s, "GUILD_ROLE_UPDATE", fmt.Sprintf(`{"guild_id":"100","role":{"id":"200","permissions":"%s"}}`, types.PermAttachFiles|types.PermSendVoiceMessages))
	if !can(101, 0, "voice") {
		t.Fatal("new role grant did not enable voice messages")
	}
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"10","roles":[]}`)
	if can(101, 0, "voice") || can(101, 0, "message") || can(102, 15, "forum") || can(101, 0, "command") {
		t.Fatal("retained attachment permission after role loss")
	}
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"10","roles":["200"],"flags":16}`)
	if !can(101, 0, "message") || can(102, 15, "forum") {
		t.Fatal("guest access must not authorize new forum posts")
	}
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"10","flags":0,"pending":true}`)
	if can(101, 0, "message") || can(102, 15, "forum") {
		t.Fatal("allowed an unscreened member to attach files")
	}
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"10","pending":false}`)
	apply(t, s, "GUILD_UPDATE", `{"id":"100","verification_role_id":"201"}`)
	if can(101, 0, "command") || can(102, 15, "forum") {
		t.Fatal("bypassed guild participation requirements")
	}
}

func TestUploadThreadAccess(t *testing.T) {
	s := New()
	apply(t, s, "READY", fmt.Sprintf(`{"session_id":"s","user":{"id":"10"},"guilds":[{"id":"100",
		"roles":[{"id":"100","permissions":"%s"}],"members":[{"user_id":"10"}],"channels":[{"id":"101","type":0},{"id":"102","type":16}],
		"threads":[{"id":"111","type":11,"parent_id":"101"},{"id":"112","type":12,"parent_id":"101","member":{"user_id":"10"}},
		{"id":"113","type":11,"parent_id":"102"},{"id":"114","type":19,"parent_id":"102"}]}]}`,
		types.PermViewChannel|types.PermSendMessagesInThreads|types.PermAttachFiles))
	can := func(id snowflake.ID, typ int, kind string) bool {
		return s.CanUploadAttachments(10, "s", id, GameInviteAudience{GuildID: 100, Type: typ}, kind, 1, 1)
	}
	if can(101, 0, "message") || !can(111, 11, "message") || !can(112, 12, "message") || !can(111, 11, "command") ||
		can(113, 11, "command") || can(114, 19, "message") {
		t.Fatal("thread send grants or media restrictions not respected")
	}
	apply(t, s, "THREAD_MEMBERS_UPDATE", `{"id":"112","guild_id":"100","removed_member_ids":["10"]}`)
	if can(112, 12, "message") {
		t.Fatal("retained access to private thread after removal")
	}
	for _, deny := range []types.Permissions{types.PermViewChannel, types.PermAttachFiles, types.PermSendMessagesInThreads} {
		apply(t, s, "CHANNEL_UPDATE", fmt.Sprintf(`{"id":"101","permission_overwrites":[{"type":1,"id":"10","deny":"%s"}]}`, deny))
		if can(111, 11, "message") || can(111, 11, "command") {
			t.Fatalf("parent deny %s did not revoke upload", deny)
		}
	}
	apply(t, s, "CHANNEL_UPDATE", `{"id":"101","permission_overwrites":[]}`)
	apply(t, s, "THREAD_UPDATE", `{"id":"111","thread_metadata":{"archived":true}}`)
	if can(111, 11, "message") {
		t.Fatal("upload survived archival")
	}
	apply(t, s, "THREAD_UPDATE", `{"id":"111","thread_metadata":{"archived":false}}`)
	if !can(111, 11, "message") {
		t.Fatal("reopened thread lost its upload grants")
	}
	apply(t, s, "GUILD_MEMBER_REMOVE", `{"guild_id":"100","user":{"id":"10"}}`)
	if can(111, 11, "message") {
		t.Fatal("@everyone grants survived loss of membership")
	}
}
