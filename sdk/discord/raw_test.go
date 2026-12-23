package discord

import (
	"encoding/json"
	"testing"
)

func TestMergeRaw(t *testing.T) {
	got, err := MergeRaw(json.RawMessage(`{"a":1,"b":{"x":1},"c":"keep"}`), json.RawMessage(`{"a":2,"b":{"y":2},"d":null}`))
	if err != nil {
		t.Fatal(err)
	}
	var m map[string]any
	if err := json.Unmarshal(got, &m); err != nil {
		t.Fatal(err)
	}
	want := map[string]any{"a": 2.0, "b": map[string]any{"y": 2.0}, "c": "keep", "d": nil}
	if len(m) != len(want) || m["a"] != want["a"] || m["c"] != "keep" || m["d"] != nil {
		t.Errorf("MergeRaw = %s; want %v", got, want)
	}
	if b := m["b"].(map[string]any); len(b) != 1 || b["y"] != 2.0 {
		t.Errorf("MergeRaw nested = %v; want the patch object to replace the cached one", b)
	}
}

func TestPermissionsJSON(t *testing.T) {
	for in, want := range map[string]Permissions{`"2251799813685247"`: 1<<51 - 1, `1024`: PermViewChannel, `null`: 0, `""`: 0} {
		var p Permissions
		if err := json.Unmarshal([]byte(in), &p); err != nil || p != want {
			t.Errorf("Unmarshal(%s) = %d, %v; want %d", in, p, err, want)
		}
	}
	if b, _ := json.Marshal(PermAdministrator); string(b) != `"8"` {
		t.Errorf("Marshal(PermAdministrator) = %s; want \"8\"", b)
	}
}

func TestCurrentUserRestrictedSchedulePreservesRaw(t *testing.T) {
	for _, raw := range []string{
		`{"id":"1","username":"self","restricted_schedule":{"rules":[{"rule_id":"bedtime","days":[7],"enabled":true,"start_time":{"hours":22,"minutes":0},"end_time":{"hours":6,"minutes":0}}]}}`,
		`{"id":"1","restricted_schedule":null}`,
	} {
		var user User
		if err := json.Unmarshal([]byte(raw), &user); err != nil {
			t.Fatal(err)
		}
		encoded, err := json.Marshal(user)
		if err != nil || string(encoded) != raw {
			t.Fatalf("self user roundtrip = %s, %v; want %s", encoded, err, raw)
		}
	}
}

func TestReferencedMessageDeleted(t *testing.T) {
	var m Message
	if err := json.Unmarshal([]byte(`{"id":"1","channel_id":"2","content":"","timestamp":"2024-01-01T00:00:00+00:00","type":19,"message_reference":{"message_id":"3"},"referenced_message":null}`), &m); err != nil {
		t.Fatal(err)
	}
	if !m.ReferencedMessageDeleted || m.ReferencedMessage != nil {
		t.Errorf("ReferencedMessageDeleted = %v; want true for an explicit null", m.ReferencedMessageDeleted)
	}
}
