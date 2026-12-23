package state

import (
	"testing"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestCheckpointAudience(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"session_id":"s","user":{"id":"10"},"guilds":[{"id":"100","owner_id":"20","member_count":22,
		"roles":[{"id":"100","permissions":"3072"}],"members":[{"user_id":"10"},{"user_id":"11"}],
		"channels":[{"id":"101","type":0}]}],"private_channels":[{"id":"201","type":1,"recipients":[{"id":"11"}]},
		{"id":"202","type":3,"recipients":[{"id":"11"},{"id":"12"}]}]}`)
	guild := GameInviteAudience{GuildID: 100}
	dm := GameInviteAudience{Type: 1, RecipientIDs: []snowflake.ID{11}}
	group := GameInviteAudience{Type: 3, RecipientIDs: []snowflake.ID{11, 12}}
	for id, target := range map[snowflake.ID]GameInviteAudience{101: guild, 201: dm, 202: group} {
		if !s.CanShareCheckpoint(10, "s", id, target, nil) || s.CanShareCheckpoint(11, "s", id, target, nil) || s.CanShareCheckpoint(10, "old", id, target, nil) {
			t.Errorf("lost session boundary for %d", id)
		}
	}
	if s.CanShareCheckpoint(10, "s", 201, group, nil) || s.CanShareCheckpoint(10, "s", 101, dm, nil) {
		t.Error("accepted a different audience")
	}
	opened := &types.Channel{ID: 204, Type: types.ChannelDM, RecipientIDs: []snowflake.ID{11}}
	if !s.CanShareCheckpoint(10, "s", 204, dm, opened) || s.CanShareCheckpoint(10, "old", 204, dm, opened) || s.CanShareCheckpoint(10, "s", 205, dm, opened) {
		t.Error("new DM was not bound to the reviewed session and channel")
	}
	apply(t, s, "CHANNEL_CREATE", `{"id":"204","type":1,"recipients":[{"id":"12"}]}`)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"101","permission_overwrites":[{"id":"10","type":1,"deny":"2048"}]}`)
	apply(t, s, "CHANNEL_RECIPIENT_ADD", `{"channel_id":"202","user":{"id":"13"}}`)
	if s.CanShareCheckpoint(10, "s", 204, dm, opened) || s.CanShareCheckpoint(10, "s", 101, guild, nil) || s.CanShareCheckpoint(10, "s", 202, group, nil) {
		t.Error("accepted a stale REST recipient, revoked permission or changed group")
	}
}
