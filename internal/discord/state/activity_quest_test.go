package state

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

const questReady = `{"user":{"id":"10"},"session_id":"ready"}`
const playTask = `"PLAY_ACTIVITY":{"type":"PLAY_ACTIVITY","applications":[{"id":"42"},{"id":"43"}]}`
const achievementTask = `"ACHIEVEMENT_IN_ACTIVITY":{"type":"ACHIEVEMENT_IN_ACTIVITY","applications":[{"id":"44"}]}`

func currentQuest(id int, tasks, status string) string {
	return fmt.Sprintf(`{"id":"%[1]d","user_status":%[3]s,"config":{"id":"%[1]d","config_version":2,
		"expires_at":"2026-03-19T13:00:00Z","cta_config":{"link":"https://example.org/play"},
		"rewards_config":{"platforms":[0]},"task_config_v2":{"tasks":{%[2]s}}}}`, id, tasks, status)
}

func questCatalog(entries ...string) json.RawMessage {
	return json.RawMessage(`{"quests":[` + strings.Join(entries, ",") + `]}`)
}

func questState(t *testing.T) *State {
	t.Helper()
	s := New()
	s.now = func() time.Time { return time.Date(2026, 3, 19, 12, 0, 0, 0, time.UTC) }
	if err := s.Apply("READY", json.RawMessage(questReady)); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestActivityQuestSelection(t *testing.T) {
	s := questState(t)
	first := currentQuest(30, achievementTask+","+playTask, "null")
	second := currentQuest(31, playTask, "null")
	achievement := currentQuest(32, achievementTask, "null")
	s.BeginActivityQuestRequest(0)(questCatalog(first, second, achievement))
	if got := s.ActivityQuest(10, 42, 0); got.ID != 30 || got.EnrolledAt != "" || got.Link != "https://example.org/play" {
		t.Fatalf("server order changed: %+v", got)
	}
	if got := s.ActivityQuest(10, 44, 0); got.ID != 32 {
		t.Fatalf("achievement selection: %+v", got)
	}
	for _, key := range [][3]snowflake.ID{{11, 42, 0}, {11, 42, 30}, {10, 43, 0}, {10, 43, 30}, {10, 44, 30}, {10, 42, 32}, {10, 42, 99}} {
		if got := s.ActivityQuest(key[0], key[1], key[2]); got != (ActivityQuestInfo{}) {
			t.Fatalf("unrelated request %v got %+v", key, got)
		}
	}
	const enrolled = `{"user_id":"10","quest_id":"30","enrolled_at":"2026-03-18T12:00:00Z"}`
	const completed = `{"user_id":"10","quest_id":"31","enrolled_at":"2026-03-18T07:01:00-05:00","completed_at":"2026-03-18T14:00:00Z","claimed_at":"2026-03-18T14:02:00Z"}`
	latest := strings.Replace(currentQuest(31, playTask, completed), `"platforms":[0]`, `"platforms":[]`, 1)
	s.BeginActivityQuestRequest(0)(questCatalog(first, latest))
	s.BeginActivityQuestRequest(30)(json.RawMessage(enrolled))
	if got := s.ActivityQuest(10, 42, 0); got.ID != 31 || got.CompletedAt != "2026-03-18T14:00:00Z" {
		t.Fatalf("did not select latest enrolled by absolute time: %+v", got)
	}
	end := s.now().Add(time.Hour)
	s.now = func() time.Time { return end }
	if got := s.ActivityQuest(10, 42, 0); got.ID != 0 {
		t.Fatalf("expired campaign at boundary: %+v", got)
	}
	if got := s.ActivityQuest(10, 42, 31); got != (ActivityQuestInfo{ID: 31, EnrolledAt: "2026-03-18T07:01:00-05:00"}) {
		t.Fatalf("explicit lookup exposed more than enrollment: %+v", got)
	}
}

func TestActivityQuestEligibility(t *testing.T) {
	s := questState(t)
	const status = `{"user_id":"10","quest_id":"30","enrolled_at":"2026-03-18T01:00:00Z"}`
	entry := currentQuest(30, playTask, status)
	for name, edit := range map[string][2]string{
		"account":         {`"user_id":"10"`, `"user_id":"11"`},
		"status id":       {`"quest_id":"30"`, `"quest_id":"31"`},
		"config id":       {`"config":{"id":"30"`, `"config":{"id":"29"`},
		"version":         {`"config_version":2`, `"config_version":1`},
		"preview":         {`"user_status":`, `"preview":true,"user_status":`},
		"malformed time":  {`2026-03-18T01:00:00Z`, `other`},
		"platform":        {`"platforms":[0]`, `"platforms":[]`},
		"desktop only":    {"PLAY_ACTIVITY", "PLAY_ON_DESKTOP"},
		"mismatched type": {`"type":"PLAY_ACTIVITY"`, `"type":"PLAY_ON_DESKTOP"`},
	} {
		s.BeginActivityQuestRequest(0)(questCatalog(strings.ReplaceAll(entry, edit[0], edit[1])))
		if s.ActivityQuest(10, 42, 0).ID != 0 || s.ActivityQuest(10, 42, 30).ID != 0 {
			t.Errorf("exposed %s quest", name)
		}
	}
	s.BeginActivityQuestRequest(0)(json.RawMessage(`{"quests":[` + entry + `],"excluded_quests":[{"id":"30"}]}`))
	if s.ActivityQuest(10, 42, 30).ID != 0 {
		t.Fatal("excluded campaign disclosed")
	}
	for _, link := range []string{"", "http://example.org/", "https://name:secret@example.org", "javascript:void(0)"} {
		s.BeginActivityQuestRequest(0)(questCatalog(strings.Replace(entry, "https://example.org/play", link, 1)))
		if s.ActivityQuest(10, 42, 0).ID != 0 || s.ActivityQuest(10, 42, 30).Link != "" {
			t.Errorf("returned unsafe link %q", link)
		}
	}
	const reserved = 545364944258990091
	s.BeginActivityQuestRequest(0)(questCatalog(strings.Replace(entry, `"42"`, `"545364944258990091"`, 1)))
	if s.ActivityQuest(10, reserved, 0).ID != 0 || s.ActivityQuest(10, reserved, 30).ID != 30 {
		t.Fatal("discovery exclusion applied to the wrong command")
	}
}

func TestActivityQuestEnrollmentWatch(t *testing.T) {
	s := questState(t)
	list := questCatalog(currentQuest(30, playTask, "null"), currentQuest(31, playTask, "null"), currentQuest(32, achievementTask, "null"))
	s.BeginActivityQuestRequest(0)(list)
	changes := make(chan struct{}, 1)
	for _, key := range [][3]snowflake.ID{{11, 42, 30}, {10, 43, 30}, {10, 42, 32}, {10, 42, 0}, {10, 42, 99}} {
		if s.WatchActivityQuest(key[0], key[1], key[2], changes) != nil {
			t.Fatalf("unauthorized enrollment watch %v", key)
		}
	}
	first := s.WatchActivityQuest(10, 42, 30, changes)
	second := s.WatchActivityQuest(10, 42, 31, changes)
	if len(changes) != 1 || first.Take() != (ActivityQuestInfo{ID: 30}) || second.Take() != (ActivityQuestInfo{ID: 31}) {
		t.Fatal("missing initial enrollment or unrelated fields exposed")
	}
	<-changes
	const status = `{"quest_id":"30","user_id":"10","enrolled_at":"2026-03-18T12:00:00Z"}`
	for _, invalid := range []string{`{"quest_id":"31","user_id":"10"}`, `{"quest_id":"30","user_id":"12"}`, `{"quest_id":"30","user_id":"10","enrolled_at":"invalid"}`} {
		s.BeginActivityQuestRequest(30)(json.RawMessage(invalid))
	}
	s.BeginActivityQuestRequest(0)(list)
	if len(changes) != 0 || first.Take().ID != 0 || second.Take().ID != 0 {
		t.Fatal("invalid enrollment or catalog refresh triggered an event")
	}
	s.BeginActivityQuestRequest(30)(json.RawMessage(status))
	if len(changes) != 1 || second.Take().ID != 0 || first.Take() != (ActivityQuestInfo{ID: 30, EnrolledAt: "2026-03-18T12:00:00Z"}) {
		t.Fatal("enrollment did not select the subscribed Quest")
	}
	<-changes
	s.BeginActivityQuestRequest(30)(json.RawMessage(status))
	s.BeginActivityQuestRequest(0)(questCatalog(currentQuest(30, achievementTask, "null")))
	if first.Take().ID != 0 {
		t.Fatal("ownership changed before delivery")
	}
	s.BeginActivityQuestRequest(0)(list)
	s.BeginActivityQuestRequest(30)(json.RawMessage(status))
	apply(t, s, "READY", questReady)
	s.BeginActivityQuestRequest(0)(list)
	s.BeginActivityQuestRequest(30)(json.RawMessage(status))
	if first.Take().ID != 0 || second.Take().ID != 0 {
		t.Fatal("old watch remained active in a new READY session")
	}
}

func TestActivityQuestStatusRaces(t *testing.T) {
	s := questState(t)
	list := questCatalog(currentQuest(30, playTask, "null"))
	s.BeginActivityQuestRequest(0)(list)
	refresh := s.BeginActivityQuestRequest(0)
	enroll := s.BeginActivityQuestRequest(30)
	const status = `{"user_id":"10","quest_id":"30","enrolled_at":"2026-03-18T12:00:00Z","completed_at":"2026-03-18T14:00:00Z"}`
	update := func(payload string) {
		t.Helper()
		if err := s.Apply("QUESTS_USER_STATUS_UPDATE", json.RawMessage(`{"user_status":`+payload+`}`)); err != nil {
			t.Fatal(err)
		}
	}
	update(status)
	update(`{"user_id":"11","quest_id":"30"}`)
	update(`{"user_id":"10","quest_id":"31"}`)
	enroll(json.RawMessage(`{"user_id":"10","quest_id":"30","enrolled_at":"2026-03-18T11:00:00Z"}`))
	refresh(list)
	if got := s.ActivityQuest(10, 42, 0); got.EnrolledAt != "2026-03-18T12:00:00Z" || got.CompletedAt != "2026-03-18T14:00:00Z" {
		t.Fatalf("newest gateway event lost: %+v", got)
	}
	update(`{"user_id":"10","quest_id":"30","enrolled_at":null,"completed_at":null}`)
	if got := s.ActivityQuest(10, 42, 0); got.EnrolledAt != "" || got.CompletedAt != "" || got.ID != 30 {
		t.Fatalf("reset ignored: %+v", got)
	}
	refresh = s.BeginActivityQuestRequest(0)
	s.BeginActivityQuestRequest(0)(questCatalog())
	refresh(list)
	if s.ActivityQuest(10, 42, 30).ID != 0 {
		t.Fatal("older response reinstated a removed campaign")
	}
	s.BeginActivityQuestRequest(0)(list)
	refresh = s.BeginActivityQuestRequest(0)
	enroll = s.BeginActivityQuestRequest(30)
	if err := s.Apply("READY", json.RawMessage(questReady)); err != nil {
		t.Fatal(err)
	}
	refresh(list)
	if s.ActivityQuest(10, 42, 30).ID != 0 {
		t.Fatal("catalog crossed a same-account READY")
	}
	s.BeginActivityQuestRequest(0)(list)
	enroll(json.RawMessage(status))
	if s.ActivityQuest(10, 42, 30).EnrolledAt != "" {
		t.Fatal("late status crossed a same-account READY")
	}
}
