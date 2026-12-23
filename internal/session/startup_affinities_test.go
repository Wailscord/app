package session

import (
	"encoding/json"
	"maps"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestDMAffinityProjection(t *testing.T) {
	c, d, cancel := newInventoryTest(t)
	consent := func(raw string) {
		t.Helper()
		if err := c.s.st.Apply("UPDATE_CONSENTS", json.RawMessage(raw)); err != nil {
			t.Fatal(err)
		}
	}
	const grant = `{"personalization":{"consented":true}}`
	const revoke = `{"personalization":{"consented":false}}`
	if c.s.HasDMAffinity(1, "first", 2) {
		t.Fatal("read before consent")
	}
	consent(grant)
	if c.s.HasDMAffinity(2, "first", 3) || c.s.HasDMAffinity(1, "second", 2) || c.s.HasDMAffinity(1, "first", 1) || len(d.requests()) != 0 {
		t.Fatal("ineligible view queried affinities")
	}
	d.respond = func(_ candidateRequest, _ int) (*httpx.Response, error) {
		return &httpx.Response{Status: 200, Body: []byte(`{"user_affinities":[{"other_user_id":"2","dm_probability":0.01},{"other_user_id":"3","dm_probability":0},{"other_user_id":"4","vc_probability":1}]}`)}, nil
	}
	c.fetchUserAffinities(false)
	if !c.s.HasDMAffinity(1, "first", 2) || c.s.HasDMAffinity(1, "first", 3) || c.s.HasDMAffinity(1, "first", 4) {
		t.Fatal("expected only the positive DM result")
	}
	if got := d.requests(); len(got) != 1 || got[0].path != "/users/@me/affinities/v2/users" {
		t.Fatalf("startup read not shared with DM views: %v", got)
	}
	consent(revoke)
	if c.s.HasDMAffinity(1, "first", 2) {
		t.Fatal("revoked consent left the projection readable")
	}
	consent(grant)
	cancel()
	if c.s.HasDMAffinity(1, "first", 2) || len(d.requests()) != 1 {
		t.Fatal("cancelled login exposed or refreshed affinity")
	}
}

func TestFriendsWidgetOrder(t *testing.T) {
	c, d, _ := newInventoryTest(t)
	const ready = `{"user":{"id":"1"},"session_id":"first","consents":{"personalization":{"consented":true}},
		"users":[{"id":"2","username":"a"},{"id":"3","username":"b"},{"id":"4","username":"c"},
			{"id":"5","username":"d"},{"id":"6","username":"e"},{"id":"7","username":"f"},
			{"id":"8","username":"g"},{"id":"9","username":"h"},{"id":"10","username":"bot","bot":true}],
		"relationships":[{"id":"2","type":1},{"id":"3","type":1},{"id":"4","type":1},
			{"id":"5","type":2},{"id":"6","type":3},{"id":"7","type":5,"user_ignored":true}]}`
	if err := c.s.st.Apply("READY", json.RawMessage(ready)); err != nil {
		t.Fatal(err)
	}
	if got := c.s.FriendsWidgetOrder(1, "first"); got.Friends != nil || len(d.requests()) != 0 {
		t.Fatal("unassigned title button read private ordering")
	}
	c.experiments = map[uint32]int{208675351: 1}
	d.respond = func(_ candidateRequest, _ int) (*httpx.Response, error) {
		return &httpx.Response{Status: 200, Body: []byte(`{"user_affinities":[
			{"other_user_id":"2","communication_probability":0.01,"dm_probability":1},
			{"other_user_id":"3","communication_probability":0.8},{"other_user_id":"4","communication_probability":0.80000001},
			{"other_user_id":"5","communication_probability":0.9},{"other_user_id":"6","communication_probability":0.9},
			{"other_user_id":"7","communication_probability":0.9},{"other_user_id":"8","communication_probability":0.1634},
			{"other_user_id":"9","communication_probability":0.1634001},{"other_user_id":"10","communication_probability":0.9},
			{"other_user_id":"11","communication_probability":0.9}]}`)}, nil
	}
	c.fetchUserAffinities(false)
	got := c.s.FriendsWidgetOrder(1, "first")
	if len(got.Friends) != 3 || got.Friends[3] != 0 || got.Friends[4] != 0 || got.Friends[2] != 1 ||
		!maps.Equal(got.Suggestions, map[snowflake.ID]int{9: 0}) || len(d.requests()) != 1 {
		t.Fatalf("unexpected projected order: %+v", got)
	}
	if err := c.s.st.Apply("RELATIONSHIP_ADD", json.RawMessage(`{"id":"9","type":4}`)); err != nil {
		t.Fatal(err)
	}
	if len(c.s.FriendsWidgetOrder(1, "first").Suggestions) != 0 || c.s.FriendsWidgetOrder(2, "first").Friends != nil ||
		c.s.FriendsWidgetOrder(1, "other").Friends != nil {
		t.Fatal("a pending request or another session inherited private ordering")
	}
	if err := c.s.st.Apply("UPDATE_CONSENTS", json.RawMessage(`{"personalization":{"consented":false}}`)); err != nil {
		t.Fatal(err)
	}
	if c.s.FriendsWidgetOrder(1, "first").Friends != nil || len(d.requests()) != 1 {
		t.Fatal("ordering survived revoked consent or made another request")
	}
}

func TestDMAffinityRejectsLateResult(t *testing.T) {
	for _, reason := range []string{"revoke", "reconnect", "logout"} {
		t.Run(reason, func(t *testing.T) {
			c, d, cancel := newInventoryTest(t)
			if err := c.s.st.Apply("UPDATE_CONSENTS", json.RawMessage(`{"personalization":{"consented":true}}`)); err != nil {
				t.Fatal(err)
			}
			d.respond = func(_ candidateRequest, _ int) (*httpx.Response, error) {
				switch reason {
				case "revoke":
					if err := c.s.st.Apply("UPDATE_CONSENTS", json.RawMessage(`{"personalization":{"consented":false}}`)); err != nil {
						t.Fatal(err)
					}
				case "reconnect":
					c.sessionID = "other"
				case "logout":
					cancel()
				}
				return &httpx.Response{Status: 200, Body: []byte(`{"user_affinities":[{"other_user_id":"2","dm_probability":1}]}`)}, nil
			}
			if c.s.HasDMAffinity(1, "first", 2) || len(d.requests()) != 1 {
				t.Fatal("late response crossed the requesting session")
			}
		})
	}
}
