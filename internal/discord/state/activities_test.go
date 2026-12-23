package state

import (
	"encoding/json"
	"strings"
	"testing"

	types "github.com/Wailscord/app/sdk/discord"
)

func TestActivityInstanceSnapshots(t *testing.T) {
	s := newReady(t)
	const event = "EMBEDDED_ACTIVITY_UPDATE_V2"
	const guild = `{"application_id":"37","launch_id":"900","composite_instance_id":"gc:2001:900","location":{"id":"2001","kind":"gc","guild_id":"1000","channel_id":"2001"},"participants":[{"user_id":"901","session_id":"remote","member":{"joined_at":"2026-03-19T13:00:00Z","user":{"id":"901","username":"artist"},"nick":"Brush","roles":[]}}]}`
	const dm = `{"application_id":"37","launch_id":"903","composite_instance_id":"pc:5000:903","location":{"id":"5000","kind":"pc","channel_id":"5000"},"participants":[{"user_id":"400","session_id":"friend"}]}`
	apply(t, s, event, guild)
	if u, ok := s.User(901); !ok || u.Username != "artist" {
		t.Fatal("participant user missing")
	}
	if _, ok := s.Member(1000, 901); !ok {
		t.Fatal("participant member missing")
	}
	apply(t, s, event, strings.ReplaceAll(guild, "900", "902"))
	apply(t, s, event, dm)
	if err := s.ApplyGateway(event, json.RawMessage(strings.Replace(guild, `"id":"901"`, `"id":"955"`, 1)), 52); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.User(955); ok {
		t.Fatal("hydrated a user different from the participant")
	}
	raw, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	var snapshot struct {
		Seq    int64                    `json:"gateway_seq"`
		DM     []types.ActivityInstance `json:"cached_dm_activities"`
		Guilds []struct {
			Games []types.ActivityInstance `json:"activity_instances"`
		} `json:"guilds"`
	}
	if err := json.Unmarshal(raw, &snapshot); err != nil {
		t.Fatal(err)
	}
	if snapshot.Seq != 52 || len(snapshot.DM) != 1 || snapshot.DM[0].InstanceID != "pc:5000:903" || len(snapshot.Guilds[0].Games) != 1 || snapshot.Guilds[0].Games[0].InstanceID != "gc:2001:900" {
		t.Fatalf("snapshot did not cover latest dispatch: %+v", snapshot)
	}
	copy := New()
	apply(t, copy, "READY", string(raw))
	apply(t, copy, event, `{"application_id":"37","location":{"id":"2001","kind":"gc","guild_id":"1000","channel_id":"2001"}}`)
	if len(copy.guilds[1000].activityInstances) != 0 || len(copy.dmActivities) != 1 {
		t.Fatal("guild removal should leave only the private instance")
	}
	apply(t, copy, "CHANNEL_DELETE", `{"id":"5000"}`)
	if len(copy.dmActivities) != 0 {
		t.Fatal("private activity survived channel deletion")
	}
	apply(t, s, "READY_SUPPLEMENTAL", `{"guilds":[{"id":"1000"}]}`)
	if len(s.dmActivities) != 0 || len(s.guilds[1000].activityInstances) != 0 {
		t.Fatal("supplemental retained stale instances")
	}
	apply(t, s, "READY_SUPPLEMENTAL", `{"guilds":[{"id":"1000","activity_instances":[`+guild+`]}]}`)
	if len(s.guilds[1000].activityInstances) != 1 {
		t.Fatal("activity without a voice state was lost")
	}
	apply(t, s, "CHANNEL_DELETE", `{"id":"2001","guild_id":"1000"}`)
	if len(s.guilds[1000].activityInstances) != 0 {
		t.Fatal("guild activity survived channel deletion")
	}
}
