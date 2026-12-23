package state

import (
	"testing"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestMemberActivityAudience(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"10"},"guilds":[{"id":"100","owner_id":"20","member_count":22,
		"roles":[{"id":"100","permissions":"3072"}],"members":[{"user_id":"10"},{"user_id":"11"}],
		"channels":[{"id":"101","type":0},{"id":"102","type":5},{"id":"103","type":2}]}],
		"private_channels":[{"id":"201","type":1,"recipients":[{"id":"11"}]},
		{"id":"202","type":3,"recipients":[{"id":"11"},{"id":"12"}]},{"id":"203","type":1,"recipients":[{"id":"12"}]}]}`)
	for _, tc := range []struct {
		source, destination snowflake.ID
		want                bool
	}{
		{101, 101, true}, {101, 102, false}, {102, 102, true}, {101, 201, true}, {101, 202, false}, {101, 203, false}, {103, 103, false}, {103, 201, true},
	} {
		if s.CanReplyToActivity(10, 11, tc.source, tc.destination, nil) != tc.want {
			t.Errorf("wrong permission for %+v", tc)
		}
	}
	dm := &types.Channel{ID: 204, Type: types.ChannelDM, RecipientIDs: []snowflake.ID{11}}
	if !s.CanReplyToActivity(10, 11, 101, 204, dm) || s.CanReplyToActivity(10, 11, 101, 205, dm) || s.CanReplyToActivity(12, 11, 101, 201, nil) {
		t.Fatal("could not bind a new DM to the selected recipient and account")
	}
	apply(t, s, "CHANNEL_CREATE", `{"id":"204","type":1,"recipients":[{"id":"12"}]}`)
	if s.CanReplyToActivity(10, 11, 101, 204, dm) {
		t.Fatal("stale REST answer overrode gateway recipient")
	}
	apply(t, s, "CHANNEL_UPDATE", `{"id":"101","permission_overwrites":[{"id":"11","type":1,"deny":"1024"}]}`)
	if s.CanReplyToActivity(10, 11, 101, 201, nil) || s.CanReplyToActivity(10, 11, 101, 101, nil) {
		t.Fatal("hidden source still allowed a reply")
	}
	apply(t, s, "RELATIONSHIP_ADD", `{"id":"11","type":1,"user_ignored":true}`)
	if s.CanReplyToActivity(10, 11, 102, 102, nil) || s.CanReplyToActivity(10, 11, 102, 201, nil) {
		t.Fatal("ignored author still allowed a reply")
	}
}
