package state

import (
	"testing"

	"github.com/Wailscord/app/sdk/snowflake"
)

func voiceNotificationState(t *testing.T) *State {
	t.Helper()
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1"},"session_id":"local","guilds":[{
		"id":"2","roles":[{"id":"2","permissions":"1049600"}],
		"channels":[{"id":"3","type":13,"user_limit":1},{"id":"4","type":2},{"id":"5","type":13}],
		"stage_instances":[{"id":"6","guild_id":"2","channel_id":"3"}],
		"voice_states":[{"user_id":"7","channel_id":"3"},{"user_id":"1","channel_id":"4","session_id":"local"}],
		"guild_scheduled_events":[
			{"id":"8","guild_id":"2","channel_id":"3","entity_type":1,"status":2},
			{"id":"9","guild_id":"2","channel_id":"4","entity_type":2,"status":2},
			{"id":"10","guild_id":"2","channel_id":null,"entity_type":3,"status":2},
			{"id":"11","guild_id":"12","entity_type":3,"status":2}
		]
	},{"id":"12","roles":[{"id":"12","permissions":"1049600"}]}]}`)
	return s
}

func TestCanNotifyStage(t *testing.T) {
	s := voiceNotificationState(t)
	if !s.CanNotifyStage(1, 2, 3, 6, false) {
		t.Fatal("full Stage hidden while listening elsewhere without history access")
	}
	if s.CanNotifyStage(0, 2, 3, 6, false) || s.CanNotifyStage(7, 2, 3, 6, false) || s.CanNotifyStage(1, 12, 3, 6, false) ||
		s.CanNotifyStage(1, 2, 5, 6, false) || s.CanNotifyStage(1, 2, 5, 0, false) {
		t.Fatal("accepted a mismatched account, guild, channel or instance")
	}
	const next = `{"id":"13","guild_id":"2","channel_id":"3"}`
	apply(t, s, "STAGE_INSTANCE_CREATE", next)
	if s.CanNotifyStage(1, 2, 3, 6, false) || !s.CanNotifyStage(1, 2, 3, 13, false) {
		t.Fatal("Stage grant did not follow the replacement instance")
	}
	apply(t, s, "STAGE_INSTANCE_DELETE", next)
	if s.CanNotifyStage(1, 2, 3, 13, false) {
		t.Fatal("ended Stage still eligible")
	}
}

func TestCanNotifyStageInvite(t *testing.T) {
	s := voiceNotificationState(t)
	const request = `"request_to_speak_timestamp":"2026-03-05T00:00:00Z"`
	const local = `"channel_id":"3","session_id":"local",`
	for _, tc := range []struct {
		name, fields string
		want         bool
	}{
		{"raised hand", local + `"suppress":true,` + request, false},
		{"invited", local + `"suppress":false,` + request, true},
		{"accepted", local + `"suppress":false,"request_to_speak_timestamp":null`, false},
		{"other device", `"channel_id":"3","session_id":"remote",` + request, false},
		{"no session", `"channel_id":"3",` + request, false},
		{"moved", `"channel_id":"5","session_id":"local",` + request, false},
		{"left", `"channel_id":null`, false},
	} {
		apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"1",`+tc.fields+`}`)
		if got := s.CanNotifyStage(1, 2, 3, 6, true); got != tc.want {
			t.Errorf("%s: speaker invitation = %t, want %t", tc.name, got, tc.want)
		}
	}
}

func TestCanNotifyEvent(t *testing.T) {
	s := voiceNotificationState(t)
	for _, tc := range []struct {
		account, guild, channel, event snowflake.ID
		want                           bool
	}{
		{1, 2, 3, 8, true}, {1, 2, 4, 9, true}, {1, 2, 0, 10, true},
		{0, 2, 0, 10, false}, {7, 2, 0, 10, false}, {1, 12, 0, 10, false},
		{1, 2, 0, 11, false}, {1, 2, 0, 0, false}, {1, 2, 3, 10, false},
		{1, 2, 0, 8, false}, {1, 2, 5, 8, false}, {1, 2, 3, 9, false},
	} {
		if got := s.CanNotifyEvent(tc.account, tc.guild, tc.channel, tc.event); got != tc.want {
			t.Errorf("CanNotifyEvent(%d, %d, %d, %d) = %t, want %t", tc.account, tc.guild, tc.channel, tc.event, got, tc.want)
		}
	}
	const moved = `{"id":"8","guild_id":"2","channel_id":"5","entity_type":1,"status":2}`
	apply(t, s, "GUILD_SCHEDULED_EVENT_UPDATE", moved)
	if s.CanNotifyEvent(1, 2, 3, 8) || !s.CanNotifyEvent(1, 2, 5, 8) {
		t.Fatal("active event should follow the new Stage channel before its instance arrives")
	}
	apply(t, s, "GUILD_SCHEDULED_EVENT_DELETE", moved)
	if s.CanNotifyEvent(1, 2, 5, 8) {
		t.Fatal("deleted event still eligible")
	}
	for _, fields := range []string{
		`"entity_type":2,"status":1`, `"entity_type":2,"status":3`, `"entity_type":2,"status":4`,
		`"entity_type":1,"status":2`, `"entity_type":3,"status":2`, `"entity_type":4,"status":2`,
	} {
		apply(t, s, "GUILD_SCHEDULED_EVENT_UPDATE", `{"id":"9","guild_id":"2","channel_id":"4",`+fields+`}`)
		if s.CanNotifyEvent(1, 2, 4, 9) || s.CanNotifyEvent(1, 2, 0, 9) {
			t.Errorf("accepted inactive or mismatched voice event: %s", fields)
		}
	}
}

func TestCanNotifyVoiceRevocation(t *testing.T) {
	for _, tc := range []struct {
		name, dispatch, data string
		external             bool
	}{
		{"connect denied", "CHANNEL_UPDATE", `{"id":"3","permission_overwrites":[{"id":"2","deny":"1048576"}]}`, true},
		{"view denied", "GUILD_ROLE_UPDATE", `{"guild_id":"2","role":{"id":"2","permissions":"1048576"}}`, true},
		{"age-restricted channel", "CHANNEL_UPDATE", `{"id":"3","nsfw":true}`, true},
		{"pending deletion", "CHANNEL_UPDATE", `{"id":"3","flags":512}`, true},
		{"changed type", "CHANNEL_UPDATE", `{"id":"3","type":2}`, true},
		{"changed guild", "CHANNEL_UPDATE", `{"id":"3","guild_id":"12"}`, true},
		{"age-restricted guild", "GUILD_UPDATE", `{"id":"2","nsfw_level":1}`, false},
		{"regional restriction", "GUILD_UPDATE", `{"id":"2","geo_restricted":true}`, false},
		{"unavailable", "GUILD_DELETE", `{"id":"2","unavailable":true}`, false},
		{"left guild", "GUILD_DELETE", `{"id":"2"}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := voiceNotificationState(t)
			apply(t, s, tc.dispatch, tc.data)
			if s.CanNotifyStage(1, 2, 3, 6, false) || s.CanNotifyEvent(1, 2, 3, 8) {
				t.Fatal("Stage or scheduled event still eligible after losing channel access")
			}
			if got := s.CanNotifyEvent(1, 2, 0, 10); got != tc.external {
				t.Errorf("external event eligibility = %t, want %t", got, tc.external)
			}
		})
	}
}
