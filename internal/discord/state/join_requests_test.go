package state

import (
	"bytes"
	"encoding/json"
	"reflect"
	"testing"
)

func checkJoinRequests(t *testing.T, s *State, want string) json.RawMessage {
	t.Helper()
	snap, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Requests []obj `json:"guild_join_requests"`
	}
	if err := json.Unmarshal(snap, &doc); err != nil {
		t.Fatal(err)
	}
	var expected []obj
	if err := json.Unmarshal([]byte(want), &expected); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(doc.Requests, expected) {
		t.Fatalf("Snapshot() guild_join_requests mismatch, want %s in %s", want, snap)
	}
	return snap
}

func TestJoinRequestsReadyReplacement(t *testing.T) {
	const own = `{"guild_id":"10","user_id":"1","join_request_id":"31","application_status":"REJECTED","rejection_reason":"Try again","extra":42}`
	const other = `{"guild_id":"10","user_id":"2","join_request_id":"32","application_status":"REJECTED","rejection_reason":"private"}`
	const ready = `,"guild_join_requests":[` + own + `,` + other + `,
		{"guild_id":"20","user_id":"1","join_request_id":"33","application_status":"APPROVED","last_seen":"2026-01-02T00:00:00Z"},
		{"guild_id":"30","join_request_id":"34","application_status":"SUBMITTED"},
		{"guild_id":"40","user_id":"1","application_status":"STARTED"}]}`
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1"}`+ready)
	snap := checkJoinRequests(t, s, `[`+own+`]`)
	if bytes.Contains(snap, []byte(`"private"`)) {
		t.Fatalf("snapshot exposed another applicant: %s", snap)
	}
	if _, ok := s.Guild(10); ok {
		t.Fatal("an application created a guild")
	}
	apply(t, s, "READY", `{"user":{"id":"2"}`+ready)
	checkJoinRequests(t, s, `[`+other+`]`)
	apply(t, s, "READY", `{"user":{"id":"2"}}`)
	checkJoinRequests(t, s, `[]`)
}

func TestJoinRequestGatewayRoundTrip(t *testing.T) {
	const started = `{"guild_id":"10","user_id":"1","join_request_id":"31","application_status":"STARTED"}`
	const submitted = `{"guild_id":"10","user_id":"1","join_request_id":"32","application_status":"SUBMITTED"}`
	const approved = `{"guild_id":"20","user_id":"1","join_request_id":"33","application_status":"APPROVED","last_seen":null}`
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1"}}`)
	apply(t, s, "GUILD_JOIN_REQUEST_CREATE", `{"guild_id":"10","request":`+started+`}`)
	checkJoinRequests(t, s, `[`+started+`]`)
	apply(t, s, "GUILD_JOIN_REQUEST_UPDATE", `{"guild_id":"10","request":`+submitted+`}`)
	apply(t, s, "GUILD_JOIN_REQUEST_UPDATE", `{"guild_id":"10","request":`+started+`}`)
	apply(t, s, "GUILD_JOIN_REQUEST_UPDATE", `{"guild_id":"20","request":`+approved+`}`)
	apply(t, s, "GUILD_JOIN_REQUEST_UPDATE", `{"guild_id":"10","request":{"guild_id":"10","user_id":"2","join_request_id":"32","application_status":"REJECTED"}}`)
	apply(t, s, "GUILD_JOIN_REQUEST_CREATE", `{"guild_id":"20","request":`+started+`}`)
	apply(t, s, "GUILD_JOIN_REQUEST_DELETE", `{"guild_id":"10","user_id":"1","id":"31"}`)
	apply(t, s, "GUILD_JOIN_REQUEST_DELETE", `{"guild_id":"10","user_id":"2","id":"32"}`)
	const want = `[` + submitted + `,` + approved + `]`
	snap := checkJoinRequests(t, s, want)
	restored := New()
	if err := restored.Apply("READY", snap); err != nil {
		t.Fatal(err)
	}
	checkJoinRequests(t, restored, want)
	apply(t, restored, "GUILD_JOIN_REQUEST_DELETE", `{"guild_id":"10","user_id":"1","id":"32"}`)
	checkJoinRequests(t, restored, `[`+approved+`]`)
	apply(t, restored, "GUILD_JOIN_REQUEST_UPDATE", `{"guild_id":"20","request":{"guild_id":"20","user_id":"1","join_request_id":"33","application_status":"APPROVED","last_seen":0}}`)
	checkJoinRequests(t, restored, `[]`)
}

func TestJoinRequestUnseenApproval(t *testing.T) {
	const approved = `{"guild_id":"10","user_id":"1","join_request_id":"31","application_status":"APPROVED","last_seen":null}`
	const joined = `{"guild_id":"10","user":{"id":"1"},"pending":false}`
	for _, approvalFirst := range []bool{false, true} {
		s := New()
		apply(t, s, "READY", `{"user":{"id":"1"},"guilds":[{"id":"10"}],"merged_members":[[{"user_id":"1","pending":true}]]}`)
		if !approvalFirst {
			apply(t, s, "GUILD_MEMBER_UPDATE", joined)
		}
		apply(t, s, "GUILD_JOIN_REQUEST_UPDATE", `{"guild_id":"10","request":`+approved+`}`)
		if member, ok := s.Member(10, 1); !ok || member.Pending != approvalFirst {
			t.Fatal("approval changed membership")
		}
		if approvalFirst {
			apply(t, s, "GUILD_MEMBER_UPDATE", joined)
		}
		snap := checkJoinRequests(t, s, `[`+approved+`]`)
		apply(t, s, "READY", string(snap))
		checkJoinRequests(t, s, `[`+approved+`]`)
		apply(t, s, "GUILD_JOIN_REQUEST_UPDATE", `{"guild_id":"10","request":{"guild_id":"10","user_id":"1","join_request_id":"31","application_status":"APPROVED","last_seen":0}}`)
		checkJoinRequests(t, s, `[]`)
	}
}

func TestJoinRequestMembership(t *testing.T) {
	const request = `{"guild_id":"10","user_id":"1","join_request_id":"31","application_status":"SUBMITTED"}`
	const ready = `{"user":{"id":"1"},"guild_join_requests":[` + request + `]`
	s := New()
	apply(t, s, "READY", ready+`,"guilds":[{"id":"10"}],"merged_members":[[{"user_id":"1","pending":true}]]}`)
	apply(t, s, "GUILD_DELETE", `{"id":"10","unavailable":true}`)
	checkJoinRequests(t, s, `[`+request+`]`)
	apply(t, s, "GUILD_CREATE", `{"id":"10","members":[{"user_id":"1","pending":true}]}`)
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"10","user":{"id":"2"},"pending":false}`)
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"10","user":{"id":"1"},"roles":[]}`)
	checkJoinRequests(t, s, `[`+request+`]`)
	if member, ok := s.Member(10, 1); !ok || !member.Pending {
		t.Fatal("an unrelated update cleared screening")
	}
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"10","user":{"id":"1"},"pending":false}`)
	apply(t, s, "GUILD_JOIN_REQUEST_UPDATE", `{"guild_id":"10","request":`+request+`}`)
	checkJoinRequests(t, s, `[]`)
	apply(t, s, "READY", ready+`,"guilds":[{"id":"10"}],"merged_members":[[{"user_id":"1","pending":false}]]}`)
	checkJoinRequests(t, s, `[]`)
	for _, tc := range []struct{ event, data string }{
		{"GUILD_DELETE", `{"id":"10"}`},
		{"GUILD_MEMBER_REMOVE", `{"guild_id":"10","user":{"id":"1"}}`},
		{"GUILD_MEMBER_ADD", `{"guild_id":"10","user":{"id":"1"},"pending":false}`},
		{"GUILD_CREATE", `{"id":"10","members":[{"user_id":"1","pending":false}]}`},
	} {
		t.Run(tc.event, func(t *testing.T) {
			s := New()
			apply(t, s, "READY", ready+`}`)
			apply(t, s, tc.event, tc.data)
			checkJoinRequests(t, s, `[]`)
		})
	}
}
