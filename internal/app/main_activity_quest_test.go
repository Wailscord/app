package app

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

const mainQuestCatalog = `{"quests":[{"id":"30","config":{
		"id":"30","config_version":2,"expires_at":"2999-01-01T00:00:00Z","rewards_config":{"platforms":[1]},
		"task_config_v2":{"tasks":{"PLAY_ACTIVITY":{"type":"PLAY_ACTIVITY","applications":[{"id":"42"}]}}},
		"cta_config":{"link":"https://example.org/play","subtitle":"private"}},"traffic_metadata_sealed":"private"}]}`

func TestMainActivityQuestRPC(t *testing.T) {
	r := channelActivityRPC(t)
	r.host.events = make(chan MainActivityEvent, 1)
	st := r.host.session.State()
	st.BeginActivityQuestRequest(0)(json.RawMessage(mainQuestCatalog))
	const status = "GET_QUEST_ENROLLMENT_STATUS"
	const target = `{"quest_id":"30"}`
	call := func(command, args string, code int) string {
		t.Helper()
		packets, closed := r.handle(`[1,{"cmd":"` + command + `","args":` + args + `,"nonce":"read"}]`)
		if closed || len(packets) != 1 {
			t.Fatal("expected exactly one reply")
		}
		result := packets[0][1].(map[string]any)
		failure, failed := result["data"].(mainActivityError)
		if failure.Code != code || failed != (code != 0) || failed != (result["evt"] == "ERROR") || result["nonce"] != "read" {
			t.Fatalf("unexpected %s reply: %v", command, result)
		}
		raw, err := json.Marshal(result["data"])
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
	call("GET_QUEST", "null", 4009)
	r.expires = time.Now().Add(time.Hour)
	call(status, target, 4009)
	r.scopes = []string{"identify"}
	for _, args := range []string{`{}`, `{"quest_id":"0"}`, `{"quest_id":"030"}`, `{"quest_id":30}`, `{"quest_id":"30","user_id":"1"}`} {
		call(status, args, 4000)
	}
	call("GET_QUEST", `{"application_id":"42"}`, 4000)
	call("QUEST_START_TIMER", target, 4002)
	if got := call("GET_QUEST", "null", 0); got != `{"completed_at":null,"enrolled_at":null,"external_cta_url":"https://example.org/play","quest_id":"30"}` {
		t.Fatalf("unexpected selection: %s", got)
	}
	if got := call(status, target, 0); got != `{"enrolled_at":null,"is_enrolled":false,"quest_id":"30"}` {
		t.Fatalf("unexpected enrollment: %s", got)
	}
	if err := st.Apply("QUESTS_USER_STATUS_UPDATE", json.RawMessage(`{"user_status":{"user_id":"1","quest_id":"30","enrolled_at":"2026-03-18T01:00:00Z","completed_at":"2026-03-18T02:00:00Z","progress":{"internal":"private"}}}`)); err != nil {
		t.Fatal(err)
	}
	if got := call(status, target, 0); got != `{"enrolled_at":"2026-03-18T01:00:00Z","is_enrolled":true,"quest_id":"30"}` {
		t.Fatalf("unexpected enrollment fields: %s", got)
	}
	if got := call("QUEST_START_TIMER", target, 0); got != `{"success":true}` {
		t.Fatalf("unexpected timer reply: %s", got)
	}
	if event := <-r.host.events; event.Type != "questTimer" || event.QuestID != "30" {
		t.Fatalf("unexpected timer event: %+v", event)
	}
	call("QUEST_START_TIMER", `{"quest_id":"99"}`, 4002)
	call("QUEST_START_TIMER", `{}`, 4000)
	if got := call("GET_QUEST", `{}`, 0); got != `{"completed_at":"2026-03-18T02:00:00Z","enrolled_at":"2026-03-18T01:00:00Z","external_cta_url":"https://example.org/play","quest_id":"30"}` {
		t.Fatalf("unexpected completed selection: %s", got)
	}
	unknown := call(status, `{"quest_id":"99"}`, 4002)
	r.host.app.ID = 43
	call("GET_QUEST", `{}`, 4002)
	call(status, target, 4002)
	if got := call(status, `{"quest_id":"99"}`, 4002); got != unknown {
		t.Fatal("a missing quest depended on application membership")
	}
	r.host.app.ID = 42
	r.host.lease.markRevoked()
	call(status, target, 4009)
}

const watchQuest = `[1,{"cmd":"SUBSCRIBE","evt":"QUEST_ENROLLMENT_STATUS_UPDATE","args":{"quest_id":"30"},"nonce":"watch"}]`

func TestMainActivityQuestSubscription(t *testing.T) {
	r := channelActivityRPC(t)
	t.Cleanup(r.logout)
	frame := &dialogFrame{}
	r.host.view = frame
	st := r.host.session.State()
	st.BeginActivityQuestRequest(0)(json.RawMessage(mainQuestCatalog))
	call := func(packet string, code int) {
		t.Helper()
		out, closed := r.handle(packet)
		if closed || len(out) != 1 {
			t.Fatal("expected acknowledgment before any event")
		}
		reply := out[0][1].(map[string]any)
		if code != 0 {
			if reply["evt"] != "ERROR" || reply["data"].(mainActivityError).Code != code {
				t.Fatalf("expected error %d: %v", code, reply)
			}
		} else if reply["evt"] != nil || reply["data"].(map[string]string)["evt"] != questEnrollmentEvent {
			t.Fatalf("invalid acknowledgment: %v", reply)
		}
	}
	call(watchQuest, 4009)
	r.scopes, r.expires = []string{"identify"}, time.Now().Add(time.Hour)
	for _, args := range []string{`{}`, `{"quest_id":"0"}`, `{"quest_id":"030"}`, `{"quest_id":30}`, `{"quest_id":"30","application_id":"42"}`} {
		call(strings.Replace(watchQuest, `{"quest_id":"30"}`, args, 1), 4000)
	}
	call(strings.Replace(watchQuest, `"30"`, `"31"`, 1), 4002)
	r.host.app.ID = 43
	call(watchQuest, 4002)
	r.host.app.ID = 42
	call(watchQuest, 0)
	deliver := func(data string) {
		t.Helper()
		select {
		case <-r.questChanges:
		default:
			t.Fatal("missing enrollment signal")
		}
		want := `[1,{"cmd":"DISPATCH","data":` + data + `,"evt":"QUEST_ENROLLMENT_STATUS_UPDATE","nonce":null}]`
		if !r.sendQuestUpdates() || len(frame.packets) != 1 || frame.packets[0] != want {
			t.Fatalf("wrong enrollment data: %v, want %s", frame.packets, want)
		}
		frame.packets = nil
	}
	deliver(`{"enrolled_at":null,"is_enrolled":false,"quest_id":"30"}`)
	call(watchQuest, 0)
	const status = `{"user_id":"1","quest_id":"30","enrolled_at":"2026-03-19T13:00:00Z","completed_at":"2026-03-19T14:00:00Z","progress":{"details":"private"}}`
	enroll := st.BeginActivityQuestRequest(30)
	if err := st.Apply("QUESTS_USER_STATUS_UPDATE", json.RawMessage(`{"user_status":`+status+`}`)); err != nil {
		t.Fatal(err)
	}
	if len(r.questChanges) != 0 {
		t.Fatal("duplicate subscribe or progress update disclosed an enrollment")
	}
	enroll(json.RawMessage(status))
	deliver(`{"enrolled_at":"2026-03-19T13:00:00Z","is_enrolled":true,"quest_id":"30"}`)
	old := r.quests[30]
	st.BeginActivityQuestRequest(30)(json.RawMessage(status))
	call(strings.Replace(watchQuest, "SUBSCRIBE", "UNSUBSCRIBE", 1), 0)
	call(watchQuest, 0)
	if _, ok := r.questUpdate(old); ok {
		t.Fatal("queued event crossed unsubscribe and resubscribe")
	}
	r.expires = time.Now().Add(-time.Minute)
	if !r.sendQuestUpdates() || len(frame.packets) != 0 {
		t.Fatal("expired subscription delivered enrollment")
	}
	r.expires = time.Now().Add(time.Hour)
	r.host.lease.markRevoked()
	if !r.sendQuestUpdates() || len(frame.packets) != 0 {
		t.Fatal("revoked activity delivered enrollment")
	}
	r.logout()
	if len(r.quests) != 0 || r.questChanges != nil {
		t.Fatal("subscription retained across logout")
	}
}
