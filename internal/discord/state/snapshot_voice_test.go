package state

import (
	"bytes"
	"encoding/json"
	"reflect"
	"testing"
)

func checkCalls(t *testing.T, s *State, want string) json.RawMessage {
	t.Helper()
	raw, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Calls []map[string]any `json:"cached_calls"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	var expected []map[string]any
	if err := json.Unmarshal([]byte(want), &expected); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(doc.Calls, expected) {
		t.Fatalf("cached_calls = %v, want %s", doc.Calls, want)
	}
	return raw
}

func TestCallSnapshotAndUpdates(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"100"},"calls":[{"token":"private-value"}]}`)
	apply(t, s, "CALL_CREATE", `{"channel_id":"4000","message_id":"5000","region":"eu",
		"ongoing_rings":{"100":{"token":"private-value"}},"ringing":["200"],"token":"private-value",
		"voice_states":[{"user_id":"200","channel_id":"4000","token":"private-value"}]}`)
	snap := checkCalls(t, s, `[{"channel_id":"4000","message_id":"5000","region":"eu","incoming":true}]`)
	if bytes.Contains(snap, []byte("private-value")) {
		t.Fatal("snapshot retained private call data")
	}

	restored := New()
	if err := restored.Apply("READY", snap); err != nil {
		t.Fatal(err)
	}
	apply(t, restored, "CALL_UPDATE", `{"channel_id":"4000","region":null}`)
	checkCalls(t, restored, `[{"channel_id":"4000","message_id":"5000","region_updated":true,"incoming":true}]`)
	apply(t, restored, "CALL_UPDATE", `{"channel_id":"4000","region":"us","ongoing_rings":{},"ringing":["100"]}`)
	checkCalls(t, restored, `[{"channel_id":"4000","message_id":"5000","region":"us","region_updated":true,"incoming":false}]`)
	apply(t, restored, "CALL_UPDATE", `{"channel_id":"4000","ringing":["100"]}`)
	checkCalls(t, restored, `[{"channel_id":"4000","message_id":"5000","region":"us","region_updated":true,"incoming":true}]`)
	apply(t, restored, "CALL_UPDATE", `{"channel_id":"4000","ringing":[]}`)
	checkCalls(t, restored, `[{"channel_id":"4000","message_id":"5000","region":"us","region_updated":true,"incoming":false}]`)
	if got := restored.VoiceStates(0); len(got) != 1 || got[0].UserID != 200 {
		t.Fatalf("participants after call updates = %+v, want user 200", got)
	}
	apply(t, restored, "READY", `{"user":{"id":"100"}}`)
	checkCalls(t, restored, `[]`)
	if got := restored.VoiceStates(0); len(got) != 0 {
		t.Fatalf("participants survived fresh READY: %+v", got)
	}
}

func TestCallRegionAssignmentIsPerMessage(t *testing.T) {
	s := newReady(t)
	const initial = `{"channel_id":"4000","message_id":"5000","region":"eu","region_updated":true}`
	apply(t, s, "CALL_CREATE", initial)
	apply(t, s, "CALL_UPDATE", initial)
	checkCalls(t, s, `[{"channel_id":"4000","message_id":"5000","region":"eu","incoming":false}]`)
	apply(t, s, "CALL_UPDATE", `{"channel_id":"4000","region":"us"}`)
	const updated = `[{"channel_id":"4000","message_id":"5000","region":"us","region_updated":true,"incoming":false}]`
	snap := checkCalls(t, s, updated)
	restored := New()
	if err := restored.Apply("READY", snap); err != nil {
		t.Fatal(err)
	}
	apply(t, restored, "CALL_UPDATE", `{"channel_id":"4000","region":"us"}`)
	checkCalls(t, restored, updated)
	apply(t, restored, "CALL_UPDATE", `{"channel_id":"4000","message_id":"5001"}`)
	checkCalls(t, restored, `[{"channel_id":"4000","message_id":"5001","incoming":false}]`)
	apply(t, s, "CALL_CREATE", initial)
	checkCalls(t, s, `[{"channel_id":"4000","message_id":"5000","region":"eu","incoming":false}]`)
}

func TestIncomingRingEnds(t *testing.T) {
	s := newReady(t)
	const ring = `{"channel_id":"4000","message_id":"5000","ongoing_rings":{"100":"200"}}`
	apply(t, s, "CALL_CREATE", ring)
	apply(t, s, "CALL_UPDATE", `{"channel_id":"4000","ongoing_rings":{"100":null},"ringing":["100"]}`)
	checkCalls(t, s, `[{"channel_id":"4000","message_id":"5000","incoming":false}]`)
	apply(t, s, "CALL_UPDATE", ring)
	apply(t, s, "CALL_UPDATE", `{"channel_id":"4000","message_id":"5001"}`)
	checkCalls(t, s, `[{"channel_id":"4000","message_id":"5001","incoming":false}]`)
	apply(t, s, "CALL_CREATE", ring)
	apply(t, s, "VOICE_STATE_UPDATE", `{"channel_id":"4000","user_id":"100"}`)
	apply(t, s, "CALL_UPDATE", ring)
	apply(t, s, "VOICE_STATE_UPDATE", `{"channel_id":null,"user_id":"100"}`)
	checkCalls(t, s, `[{"channel_id":"4000","message_id":"5000","incoming":false}]`)
}

func TestCallReplacementAndDeletion(t *testing.T) {
	s := newReady(t)
	apply(t, s, "CALL_CREATE", `{"channel_id":"4000","message_id":"5000","voice_states":[
		{"user_id":"200","channel_id":"4000"},{"user_id":"300","channel_id":"4000"}]}`)
	apply(t, s, "CALL_CREATE", `{"channel_id":"4001","message_id":"5001",
		"voice_states":[{"user_id":"300","channel_id":"4001","self_mute":true}]}`)
	apply(t, s, "CALL_CREATE", `{"channel_id":"4000","message_id":"5000","voice_states":[
		{"user_id":"400","channel_id":"4000"},{"user_id":"300","channel_id":"4001"},
		{"user_id":"500","guild_id":"1000","channel_id":"4000"},{"user_id":"300","channel_id":null}]}`)
	if got := s.VoiceStates(0); len(got) != 2 || got[0].UserID != 300 || !got[0].SelfMute || got[1].UserID != 400 {
		t.Fatalf("participants after replacement = %+v, want muted user 300 and user 400", got)
	}
	apply(t, s, "CALL_CREATE", `{"channel_id":"4000","message_id":"5002","region":"eu","ringing":["100"]}`)
	if got := s.VoiceStates(0); len(got) != 1 || got[0].UserID != 300 {
		t.Fatalf("participants after new call = %+v, want only user 300", got)
	}
	apply(t, s, "VOICE_STATE_UPDATE", `{"channel_id":"4000","user_id":"200"}`)
	apply(t, s, "CALL_DELETE", `{"channel_id":"4000","unavailable":true}`)
	checkCalls(t, s, `[{"channel_id":"4000","message_id":"5002","region":"eu","incoming":false,"unavailable":true},
		{"channel_id":"4001","message_id":"5001","incoming":false}]`)
	if got := s.VoiceStates(0); len(got) != 1 || got[0].UserID != 300 {
		t.Fatalf("participants after unavailable delete = %+v, want only user 300", got)
	}
	apply(t, s, "CALL_CREATE", `{"channel_id":"4000","message_id":"5002","region":"eu"}`)
	apply(t, s, "CHANNEL_DELETE", `{"id":"4001"}`)
	checkCalls(t, s, `[{"channel_id":"4000","message_id":"5002","region":"eu","incoming":false}]`)
	if got := s.VoiceStates(0); len(got) != 0 {
		t.Fatalf("participants survived channel deletion: %+v", got)
	}
	apply(t, s, "CALL_DELETE", `{"channel_id":"4000"}`)
	checkCalls(t, s, `[]`)
	if got := s.VoiceStates(1000); len(got) != 1 || got[0].UserID != 300 {
		t.Fatalf("guild voice changed during DM calls: %+v", got)
	}
}

func TestSnapshotCallVoiceStates(t *testing.T) {
	s := newReady(t)
	apply(t, s, "READY_SUPPLEMENTAL", `{"guilds":[{"id":"1000","voice_states":[]}]}`)
	apply(t, s, "CALL_CREATE", `{"channel_id":"4000","voice_states":[
		{"user_id":"200","channel_id":"4000"},{"user_id":"300","channel_id":"4000"}]}`)
	apply(t, s, "VOICE_STATE_UPDATE_BATCH", `{"voice_states":[
		{"user_id":"300","channel_id":"4001","self_mute":true},
		{"user_id":"200","guild_id":"1000","channel_id":"2004"}]}`)
	apply(t, s, "CALL_DELETE", `{"channel_id":"4000"}`)
	snap, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Calls []struct {
			UserID    string `json:"user_id"`
			ChannelID string `json:"channel_id"`
			SelfMute  bool   `json:"self_mute"`
		} `json:"cached_call_voice_states"`
	}
	if err := json.Unmarshal(snap, &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Calls) != 1 || doc.Calls[0].UserID != "300" || doc.Calls[0].ChannelID != "4001" || !doc.Calls[0].SelfMute {
		t.Fatalf("snapshot calls = %+v, want only muted user 300 in 4001", doc.Calls)
	}

	restored := New()
	if err := restored.Apply("READY", snap); err != nil {
		t.Fatal(err)
	}
	if calls := restored.VoiceStates(0); len(calls) != 1 || calls[0].ChannelID == nil || *calls[0].ChannelID != 4001 {
		t.Fatalf("restored calls = %+v, want one participant in 4001", calls)
	}
	apply(t, restored, "CALL_DELETE", `{"channel_id":"4001"}`)
	if calls := restored.VoiceStates(0); len(calls) != 0 {
		t.Errorf("calls after delete = %+v, want none", calls)
	}
	if guild := restored.VoiceStates(1000); len(guild) != 1 || guild[0].ChannelID == nil || *guild[0].ChannelID != 2004 {
		t.Errorf("restored guild voice states = %+v, want one participant in 2004", guild)
	}
}
