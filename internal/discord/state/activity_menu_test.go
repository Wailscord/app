package state

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

const menuSource = `{"application_id":"42","launch_id":"3","composite_instance_id":"gc:20:3",
	"location":{"id":"20","kind":"gc","guild_id":"10","channel_id":"20"},
	"participants":[{"user_id":"1","session_id":"here"}],"content_classification":{"loaded":true}}`

func menuActivity(channel snowflake.ID) string {
	return fmt.Sprintf(`{"application_id":"42","launch_id":"4","composite_instance_id":"gc:%d:4",
		"location":{"id":"%d","kind":"gc","guild_id":"11","channel_id":"%d"},
		"participants":[{"user_id":"2","session_id":"peer"}],"content_classification":{"loaded":true}}`, channel, channel, channel)
}

func menuReady(t *testing.T) (*State, ActivityRoom, *types.ActivityInstance, ActivityMenuTarget) {
	t.Helper()
	s := New()
	const invite = types.PermViewChannel | types.PermCreateInstantInvite
	hash := murmur3([]byte("2026-06-content-classification-embedded-activity-filter"))
	apply(t, s, "READY", fmt.Sprintf(`{"user":{"id":"1"},"session_id":"here","users":[{"id":"2"},{"id":"3"}],
		"apex_experiments":{"assignments":{"1":{"1":{"assignments":[[%d,1]]}}}},
		"guilds":[{"id":"10","owner_id":"9","members":[{"user_id":"1"}],"roles":[{"id":"10","permissions":"%s"}],
			"channels":[{"id":"20","type":0}],"activity_instances":[%s]},
			{"id":"11","owner_id":"9","members":[{"user_id":"1"}],"roles":[{"id":"11","permissions":"%s"}],
			"channels":[{"id":"30","type":0},{"id":"31","type":20},{"id":"32","type":2,
				"permission_overwrites":[{"id":"1","type":1,"deny":"%s"}]},{"id":"33","type":5}]}],
		"private_channels":[{"id":"40","type":3,"recipient_ids":["2","3"]},{"id":"41","type":1,"recipient_ids":["2"]}]}`,
		hash, (invite|types.PermUseEmbeddedActivities).String(), menuSource, (invite|types.PermSendMessages).String(), types.PermSendMessages.String()))
	for _, id := range []snowflake.ID{30, 31, 32, 33} {
		apply(t, s, "EMBEDDED_ACTIVITY_UPDATE_V2", menuActivity(id))
	}
	var joined types.ActivityInstance
	if err := json.Unmarshal([]byte(menuSource), &joined); err != nil {
		t.Fatal(err)
	}
	room := ActivityRoom{Account: 1, SessionID: "here", Guild: 10, Channel: 20, Application: 42, Bot: 43}
	target := ActivityMenuTarget{ApplicationID: 42, SourceChannelID: 20, SourceInstanceID: "gc:20:3",
		ChannelID: 30, InstanceID: "gc:30:4", Audience: GameInviteAudience{GuildID: 11, Type: types.ChannelGuildText}}
	return s, room, &joined, target
}

func TestActivityMenuApproval(t *testing.T) {
	s, room, joined, target := menuReady(t)
	for _, tc := range []struct {
		channel snowflake.ID
		kind    int
		share   bool
		create  bool
	}{
		{30, types.ChannelGuildText, true, false},
		{31, types.ChannelGuildSpace, true, false},
		{32, types.ChannelGuildVoice, false, true},
		{33, types.ChannelGuildAnnouncement, false, false},
		{40, types.ChannelGroupDM, false, false},
		{41, types.ChannelDM, false, false},
	} {
		selected := target
		selected.ChannelID = tc.channel
		selected.InstanceID = fmt.Sprintf("gc:%d:4", tc.channel)
		selected.Audience.Type = tc.kind
		if tc.kind == types.ChannelGroupDM || tc.kind == types.ChannelDM {
			ch, _ := s.Channel(tc.channel)
			selected.Audience = GameInviteAudience{Type: tc.kind, RecipientIDs: ch.RecipientIDs}
			selected.InstanceID = fmt.Sprintf("pc:%d:4", tc.channel)
			row := strings.NewReplacer(`"guild_id":"11",`, "", "gc", "pc").Replace(menuActivity(tc.channel))
			apply(t, s, "EMBEDDED_ACTIVITY_UPDATE_V2", row)
		}
		share := s.ActivityMenuGuard(room, joined, selected, true)()
		create := s.ActivityMenuGuard(room, joined, selected, false)()
		if share != tc.share || create != tc.create {
			t.Errorf("channel %d: share=%t create=%t, want %t/%t", tc.channel, share, create, tc.share, tc.create)
		}
	}
	for name, change := range map[string]func(*ActivityMenuTarget){
		"other app":       func(x *ActivityMenuTarget) { x.ApplicationID++ },
		"other source":    func(x *ActivityMenuTarget) { x.SourceChannelID++ },
		"earlier room":    func(x *ActivityMenuTarget) { x.SourceInstanceID = "gc:20:2" },
		"earlier target":  func(x *ActivityMenuTarget) { x.InstanceID = "gc:30:2" },
		"other audience":  func(x *ActivityMenuTarget) { x.Audience.GuildID++ },
		"changed type":    func(x *ActivityMenuTarget) { x.Audience.Type = types.ChannelGuildSpace },
		"private members": func(x *ActivityMenuTarget) { x.Audience.RecipientIDs = []snowflake.ID{2} },
	} {
		selected := target
		change(&selected)
		if s.ActivityMenuGuard(room, joined, selected, true)() {
			t.Errorf("accepted %s", name)
		}
	}
}

func TestActivityMenuSameRoom(t *testing.T) {
	s, room, joined, target := menuReady(t)
	target.ChannelID, target.InstanceID, target.Audience.GuildID = room.Channel, joined.InstanceID, room.Guild
	if s.ActivityMenuGuard(room, joined, target, true)() {
		t.Fatal("joined room bypassed send permission")
	}
	apply(t, s, "CHANNEL_UPDATE", `{"id":"20","permission_overwrites":[{"id":"1","type":1,"allow":"`+types.PermSendMessages.String()+`"}]}`)
	if !s.ActivityMenuGuard(room, joined, target, true)() {
		t.Fatal("could not share to the joined text channel")
	}
	target.InstanceID = "earlier"
	if s.ActivityMenuGuard(room, joined, target, true)() {
		t.Fatal("same room bypassed the reviewed instance")
	}
}

func TestActivityMenuRevocation(t *testing.T) {
	const update = "EMBEDDED_ACTIVITY_UPDATE_V2"
	deny := func(channel string, permission types.Permissions) string {
		return `{"id":"` + channel + `","permission_overwrites":[{"id":"1","type":1,"deny":"` + permission.String() + `"}]}`
	}
	for _, tc := range []struct{ name, event, data string }{
		{"source invite", "CHANNEL_UPDATE", deny("20", types.PermCreateInstantInvite)},
		{"assigned channel", "CHANNEL_UPDATE", `{"id":"20","application_id":"42"}`},
		{"target invite", "CHANNEL_UPDATE", deny("30", types.PermCreateInstantInvite)},
		{"target send", "CHANNEL_UPDATE", deny("30", types.PermSendMessages)},
		{"target view", "CHANNEL_UPDATE", deny("30", types.PermViewChannel)},
		{"hidden channel", "CHANNEL_UPDATE", `{"id":"30","nsfw":true}`},
		{"pending member", "GUILD_MEMBER_UPDATE", `{"guild_id":"11","user":{"id":"1"},"pending":true}`},
		{"blocked app", "RELATIONSHIP_ADD", `{"id":"42","type":2}`},
		{"ignored bot", "RELATIONSHIP_ADD", `{"id":"43","type":1,"user_ignored":true}`},
		{"other device", update, strings.Replace(menuSource, "here", "elsewhere", 1)},
		{"different launch", update, strings.Replace(menuSource, `"launch_id":"3"`, `"launch_id":"9"`, 1)},
		{"source ended", update, `{"application_id":"42","location":{"guild_id":"10","id":"20"}}`},
		{"target ended", update, `{"application_id":"42","location":{"guild_id":"11","id":"30"}}`},
		{"target replaced", update, strings.Replace(menuActivity(30), "gc:30:4", "gc:30:5", 1)},
		{"target relaunched", update, strings.Replace(menuActivity(30), `"launch_id":"4"`, `"launch_id":"9"`, 1)},
		{"target ambiguous", update, strings.Replace(menuActivity(30), `"id":"30"`, `"id":"other"`, 1)},
		{"target hidden", update, strings.Replace(menuActivity(30), `"loaded":true`, `"loaded":false`, 1)},
		{"target restricted", update, strings.Replace(menuActivity(30), `"loaded":true`, `"loaded":true,"data":{"developer_age_restricted":true}`, 1)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, room, joined, target := menuReady(t)
			allowed := s.ActivityMenuGuard(room, joined, target, true)
			if !allowed() {
				t.Fatal("valid menu selection rejected")
			}
			apply(t, s, tc.event, tc.data)
			if allowed() {
				t.Fatal("approval survived revocation")
			}
		})
	}
}
