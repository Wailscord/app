package state

import (
	"testing"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

const badgeReady = `{
	"user":{"id":"1"}, "notification_settings":{"flags":48},
	"guilds":[{"id":"10","default_message_notifications":1,
		"roles":[{"id":"10","permissions":"1024"},{"id":"30","permissions":"0"}],
		"members":[{"user_id":"1","roles":["30"]}],
		"channels":[{"id":"11","type":0,"parent_id":"12"},{"id":"12","type":4},
			{"id":"13","type":2},{"id":"14","type":13}],
		"threads":[{"id":"15","type":11,"parent_id":"11","member":{"flags":1}}]}],
	"private_channels":[{"id":"20","type":1},{"id":"21","type":3}]
}`

func checkBadge(t *testing.T, s *State, channel snowflake.ID, count, flags int) {
	t.Helper()
	rs, _ := s.ReadState(channel)
	if rs.MentionCount != count || rs.Flags != flags {
		t.Fatalf("ReadState(%s) count, flags = %d, %d; want %d, %d", channel, rs.MentionCount, rs.Flags, count, flags)
	}
}

func TestBadgeImportanceAndAck(t *testing.T) {
	s := New()
	apply(t, s, "READY", badgeReady)
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":"10","message_notifications":0}`)
	apply(t, s, "MESSAGE_ACK", `{"channel_id":"11","message_id":"40","flags":9}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"41","channel_id":"11","author":{"id":"2"}}`)
	checkBadge(t, s, 11, 1, 13)
	apply(t, s, "MESSAGE_CREATE", `{"id":"42","channel_id":"11","author":{"id":"2"},"flags":64,"mentions":[{"id":"1"}]}`)
	checkBadge(t, s, 11, 1, 13)
	apply(t, s, "MESSAGE_CREATE", `{"id":"43","channel_id":"11","author":{"id":"2"},"mentions":[{"id":"1"}]}`)
	checkBadge(t, s, 11, 2, 9)
	apply(t, s, "MESSAGE_CREATE", `{"id":"44","channel_id":"11","author":{"id":"2"}}`)
	checkBadge(t, s, 11, 3, 9)
	apply(t, s, "MESSAGE_ACK", `{"channel_id":"11","message_id":"44","mention_count":1,"flags":20}`)
	checkBadge(t, s, 11, 1, 20)
	apply(t, s, "MESSAGE_ACK", `{"channel_id":"11","message_id":"42","mention_count":2,"manual":true}`)
	checkBadge(t, s, 11, 2, 16)
	apply(t, s, "MESSAGE_ACK", `{"channel_id":"11","message_id":"45"}`)
	checkBadge(t, s, 11, 0, 16)
	apply(t, s, "MESSAGE_CREATE", `{"id":"46","channel_id":"11","author":{"id":"1"},"type":46}`)
	checkBadge(t, s, 11, 1, 20)
	apply(t, s, "MESSAGE_CREATE", `{"id":"47","channel_id":"11","author":{"id":"1"}}`)
	checkBadge(t, s, 11, 0, 16)
	if rs, _ := s.ReadState(11); rs.LastMessageID != 47 {
		t.Errorf("own message ack = %s; want 47", rs.LastMessageID)
	}
}

func TestBadgeSettingsSnapshot(t *testing.T) {
	s := New()
	apply(t, s, "READY", badgeReady)
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":"10","channel_overrides":[{"channel_id":"11","message_notifications":0}]}`)
	apply(t, s, "NOTIFICATION_SETTINGS_UPDATE", `{"flags":16}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"41","channel_id":"11","author":{"id":"2"}}`)
	checkBadge(t, s, 11, 0, 0)
	apply(t, s, "NOTIFICATION_SETTINGS_UPDATE", `{"flags":32}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"42","channel_id":"11","author":{"id":"2"}}`)
	checkBadge(t, s, 11, 1, 4)
	snapshot, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	s = New()
	if err := s.Apply("READY", snapshot); err != nil {
		t.Fatal(err)
	}
	checkBadge(t, s, 11, 1, 4)
	apply(t, s, "MESSAGE_CREATE", `{"id":"43","channel_id":"11","author":{"id":"2"}}`)
	checkBadge(t, s, 11, 2, 4)
	apply(t, s, "NOTIFICATION_SETTINGS_UPDATE", `{}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"44","channel_id":"11","author":{"id":"2"}}`)
	checkBadge(t, s, 11, 2, 4)
}

func TestBadgeLevelAndMuteInheritance(t *testing.T) {
	for _, tc := range []struct {
		name     string
		settings string
		text     int
		thread   int
	}{
		{"guild default", `"channel_overrides":[{"channel_id":"11","flags":32}]`, 0, 0},
		{"inherit guild default", `"message_notifications":3`, 0, 0},
		{"guild all", `"message_notifications":0`, 1, 1},
		{"guild muted", `"message_notifications":0,"muted":true`, 1, 0},
		{"category muted", `"message_notifications":0,"channel_overrides":[{"channel_id":"12","muted":true}]`, 1, 0},
		{"channel muted", `"message_notifications":0,"channel_overrides":[{"channel_id":"11","muted":true}]`, 0, 0},
		{"inherit category", `"channel_overrides":[{"channel_id":"11","message_notifications":3},{"channel_id":"12","message_notifications":0}]`, 1, 1},
		{"channel wins", `"channel_overrides":[{"channel_id":"11","message_notifications":2},{"channel_id":"12","message_notifications":0}]`, 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := New()
			apply(t, s, "READY", badgeReady)
			apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":"10",`+tc.settings+`}`)
			apply(t, s, "MESSAGE_CREATE", `{"id":"41","channel_id":"11","author":{"id":"2"}}`)
			apply(t, s, "MESSAGE_CREATE", `{"id":"42","channel_id":"15","author":{"id":"2"}}`)
			checkBadge(t, s, 11, tc.text, tc.text*4)
			checkBadge(t, s, 15, tc.thread, tc.thread*4)
		})
	}
}

func TestBadgeThreadFlagsAndVoice(t *testing.T) {
	s := New()
	apply(t, s, "READY", badgeReady)
	apply(t, s, "GUILD_UPDATE", `{"id":"10","default_message_notifications":0}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"41","channel_id":"11","author":{"id":"2"}}`)
	checkBadge(t, s, 11, 1, 4)
	apply(t, s, "MESSAGE_CREATE", `{"id":"42","channel_id":"13","author":{"id":"2"}}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"43","channel_id":"14","author":{"id":"2"}}`)
	checkBadge(t, s, 13, 0, 0)
	checkBadge(t, s, 14, 0, 0)
	apply(t, s, "MESSAGE_CREATE", `{"id":"44","channel_id":"14","author":{"id":"2"},"mentions":[{"id":"1"}]}`)
	checkBadge(t, s, 14, 1, 0)
	apply(t, s, "THREAD_MEMBER_UPDATE", `{"id":"15","flags":5}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"45","channel_id":"15","author":{"id":"2"}}`)
	apply(t, s, "THREAD_MEMBER_UPDATE", `{"id":"15","flags":8}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"46","channel_id":"15","author":{"id":"2"}}`)
	apply(t, s, "THREAD_MEMBERS_UPDATE", `{"id":"15","guild_id":"10","removed_member_ids":["1"]}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"47","channel_id":"15","author":{"id":"2"}}`)
	checkBadge(t, s, 15, 0, 0)
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":"10","muted":true,"message_notifications":2}`)
	apply(t, s, "THREAD_MEMBER_UPDATE", `{"id":"15","flags":14}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"48","channel_id":"15","author":{"id":"2"}}`)
	checkBadge(t, s, 15, 1, 4)
}

func TestBadgeMutedPingsAndDMExpiry(t *testing.T) {
	s := New()
	apply(t, s, "READY", badgeReady)
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":"10","channel_overrides":[{"channel_id":"11","muted":true}]}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"41","channel_id":"11","author":{"id":"2"},"mention_roles":["30"]}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"42","channel_id":"11","author":{"id":"2"},"mention_everyone":true}`)
	checkBadge(t, s, 11, 2, 0)
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":"10","suppress_roles":true,"suppress_everyone":true}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"43","channel_id":"11","author":{"id":"2"},"mention_everyone":true,"mention_roles":["30"]}`)
	checkBadge(t, s, 11, 2, 0)

	clock := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	s.now = func() time.Time { return clock }
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":null,"channel_overrides":[{"channel_id":"20","muted":true,"mute_config":{"end_time":"2026-01-01T00:01:00Z"}}]}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"44","channel_id":"20","author":{"id":"2"}}`)
	checkBadge(t, s, 20, 0, 0)
	apply(t, s, "MESSAGE_CREATE", `{"id":"45","channel_id":"20","author":{"id":"2"},"mentions":[{"id":"1"}]}`)
	checkBadge(t, s, 20, 1, 0)
	clock = clock.Add(time.Minute)
	apply(t, s, "MESSAGE_CREATE", `{"id":"46","channel_id":"20","author":{"id":"2"}}`)
	checkBadge(t, s, 20, 2, 0)
	apply(t, s, "MESSAGE_CREATE", `{"id":"47","channel_id":"21","type":2,"author":{"id":"2"},"mentions":[{"id":"1"}]}`)
	checkBadge(t, s, 21, 0, 0)
	apply(t, s, "MESSAGE_CREATE", `{"id":"48","channel_id":"21","author":{"id":"2"}}`)
	checkBadge(t, s, 21, 1, 0)
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":null,"muted":true}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"49","channel_id":"21","author":{"id":"2"}}`)
	checkBadge(t, s, 21, 1, 0)
	apply(t, s, "MESSAGE_CREATE", `{"id":"50","channel_id":"21","author":{"id":"2"},"mentions":[{"id":"1"}]}`)
	checkBadge(t, s, 21, 2, 0)
}

func TestBadgeExcludedAuthorsAndAgeRestrictions(t *testing.T) {
	s := New()
	apply(t, s, "READY", badgeReady)
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":"10","message_notifications":0}`)
	apply(t, s, "RELATIONSHIP_ADD", `{"id":"2","type":2}`)
	apply(t, s, "RELATIONSHIP_ADD", `{"id":"3","type":1,"user_ignored":true}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"41","channel_id":"20","author":{"id":"2"}}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"42","channel_id":"11","author":{"id":"3"},"mentions":[{"id":"1"}]}`)
	checkBadge(t, s, 20, 0, 0)
	checkBadge(t, s, 11, 0, 0)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"11","type":0,"guild_id":"10","nsfw":true}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"43","channel_id":"11","author":{"id":"4"},"mentions":[{"id":"1"}]}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"44","channel_id":"15","author":{"id":"4"}}`)
	checkBadge(t, s, 11, 0, 0)
	checkBadge(t, s, 15, 0, 0)
	apply(t, s, "USER_UPDATE", `{"id":"1","nsfw_allowed":false}`)
	apply(t, s, "GUILD_UPDATE", `{"id":"10","owner_configured_content_level":3}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"45","channel_id":"13","author":{"id":"4"},"mentions":[{"id":"1"}]}`)
	checkBadge(t, s, 13, 0, 0)
	apply(t, s, "USER_UPDATE", `{"id":"1","nsfw_allowed":true}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"46","channel_id":"15","author":{"id":"4"}}`)
	checkBadge(t, s, 15, 1, 4)
}
