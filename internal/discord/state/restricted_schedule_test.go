package state

import (
	"encoding/json"
	"testing"
	"time"
)

func TestOwnRestrictedScheduleSnapshotLifecycle(t *testing.T) {
	st := New()
	apply := func(event, data string) {
		t.Helper()
		if err := st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	userSnapshot := func() map[string]json.RawMessage {
		t.Helper()
		raw, err := st.Snapshot()
		if err != nil {
			t.Fatal(err)
		}
		var snapshot struct {
			User map[string]json.RawMessage `json:"user"`
		}
		if err := json.Unmarshal(raw, &snapshot); err != nil {
			t.Fatal(err)
		}
		return snapshot.User
	}
	const schedule = `{"rules":[{"rule_id":"bedtime","days":[7],"enabled":true,"start_time":{"hours":22,"minutes":0},"end_time":{"hours":6,"minutes":0}}]}`
	apply("READY", `{"user":{"id":"1","username":"self","restricted_schedule":`+schedule+`}}`)
	apply("USER_UPDATE", `{"id":"1","username":"renamed"}`)
	apply("USER_UPDATE", `{"id":"2","restricted_schedule":null}`)
	apply("MESSAGE_CREATE", `{"id":"5","channel_id":"10","author":{"id":"1","restricted_schedule":null}}`)
	monday := time.Date(2026, 1, 5, 0, 0, 0, 0, time.UTC)
	if blocked, next := st.Downtime(monday.Add(-2*time.Hour - time.Nanosecond)); blocked || !next.Equal(monday.Add(-2*time.Hour)) {
		t.Fatalf("before Sunday start: %v, %v", blocked, next)
	}
	for _, offset := range []time.Duration{-2 * time.Hour, 0, 6*time.Hour - time.Nanosecond} {
		if blocked, next := st.Downtime(monday.Add(offset)); !blocked || !next.Equal(monday.Add(6*time.Hour)) {
			t.Fatalf("overnight at %v: %v, %v", offset, blocked, next)
		}
	}
	if blocked, next := st.Downtime(monday.Add(6 * time.Hour)); blocked || !next.Equal(monday.Add(166*time.Hour)) {
		t.Fatalf("Monday end: %v, %v", blocked, next)
	}
	if got := string(userSnapshot()["restricted_schedule"]); got != schedule {
		t.Fatalf("schedule after partial USER_UPDATE = %s, want %s", got, schedule)
	}
	apply("USER_UPDATE", `{"id":"1","restricted_schedule":null}`)
	if blocked, next := st.Downtime(monday); blocked || !next.IsZero() {
		t.Fatal("cleared schedule still limits extension access")
	}
	if got := string(userSnapshot()["restricted_schedule"]); got != "null" {
		t.Fatalf("cleared schedule = %s, want null", got)
	}
	apply("USER_UPDATE", `{"id":"1","restricted_schedule":`+schedule+`}`)
	apply("READY", `{"user":{"id":"2","username":"other"}}`)
	if blocked, next := st.Downtime(monday); blocked || !next.IsZero() {
		t.Fatal("replacement account inherited extension restrictions")
	}
	if got := userSnapshot()["restricted_schedule"]; got != nil {
		t.Fatalf("replacement account inherited schedule: %s", got)
	}
}

func TestDowntimeLocalClock(t *testing.T) {
	zone, err := time.LoadLocation("America/New_York")
	if err != nil {
		t.Fatal(err)
	}
	st := New()
	if err := st.Apply("READY", json.RawMessage(`{"user":{"id":"1","restricted_schedule":{"rules":[
		{"enabled":false,"days":[7],"start_time":{"hours":0},"end_time":{"hours":22}},
		{"enabled":true,"days":[7],"start_time":{"hours":0},"end_time":{"hours":0}},
		{"enabled":true,"days":[7],"start_time":{"hours":1,"minutes":30},"end_time":{"hours":1,"minutes":45}},
		{"enabled":true,"days":[7],"start_time":{"hours":2,"minutes":15},"end_time":{"hours":3,"minutes":15}}
	]}}}`)); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		at, next string
		blocked  bool
	}{
		{"2026-03-08T06:59:59Z", "2026-03-08T07:00:00Z", false},
		{"2026-03-08T07:00:00Z", "2026-03-08T07:15:00Z", true},
		{"2026-11-01T05:30:00Z", "2026-11-01T05:45:00Z", true},
		{"2026-11-01T05:50:00Z", "2026-11-01T06:30:00Z", false},
		{"2026-11-01T06:30:00Z", "2026-11-01T06:45:00Z", true},
	} {
		at, err := time.Parse(time.RFC3339, tc.at)
		if err != nil {
			t.Fatal(err)
		}
		blocked, next := st.Downtime(at.In(zone))
		if blocked != tc.blocked || next.UTC().Format(time.RFC3339) != tc.next {
			t.Errorf("%s: blocked=%t next=%v, want %t %s", tc.at, blocked, next, tc.blocked, tc.next)
		}
	}
}
