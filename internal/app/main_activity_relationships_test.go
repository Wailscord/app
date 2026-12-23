package app

import (
	"encoding/json"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
)

const (
	watchRelationships = `[1,{"cmd":"SUBSCRIBE","evt":"RELATIONSHIP_UPDATE","nonce":"sub"}]`
	friendRecord       = `{"id":"2","type":1,"nickname":"hidden","note":"hidden","origin_application_id":"123","is_spam_request":true}`
	playingFriend      = `{"user":{"id":"2"},"status":"online","activities":[
		{"application_id":"43","name":"hidden"},
		{"application_id":"42","name":"Puzzles","details":"Round 3","type":0,"created_at":1000,
		 "session_id":"hidden","secrets":{"join":"hidden"},"party":{"id":"hidden","size":[2,4]},
		 "assets":{"large_text":"Star","private":"hidden"},"metadata":{"button_urls":["hidden"]}},
		{"application_id":"42","name":"hidden"}],"hidden_activities":[{"application_id":"42","name":"hidden"}]}`
)

func relationshipRPC(t *testing.T) *mainActivityRPC {
	t.Helper()
	r := identityRPC(t)
	r.host.app.Flags = "512"
	r.scopes = []string{"identify", "relationships.read"}
	applyIdentity(t, r, "RELATIONSHIP_ADD", friendRecord)
	return r
}

func TestMainActivityRelationshipAuthorization(t *testing.T) {
	r := relationshipRPC(t)
	r.logout()
	r.host.rest = rest.New(mainActivityDoer(func(req *httpx.Request) (*httpx.Response, error) {
		if req.Path != "/oauth2/@me" {
			t.Fatalf("unexpected authorization request: %s", req.Path)
		}
		body := `{"application":{"id":"42","name":"Puzzles"},"user":{"id":"1","username":"Player"},"scopes":["identify"],"expires":"2099-01-01T00:00:00Z"}`
		if req.Header.Get("Authorization") == "Bearer approved" {
			body = strings.Replace(body, `"identify"`, `"identify","relationships.read"`, 1)
		}
		return &httpx.Response{Status: 200, Body: []byte(body)}, nil
	}))
	get := mainActivityCommand{Command: "GET_RELATIONSHIPS"}
	sub := mainActivityCommand{Command: "SUBSCRIBE", Event: relationshipEvent}
	deny := func(code int, commands ...mainActivityCommand) {
		t.Helper()
		for _, cmd := range commands {
			if err, ok := r.execute(cmd).(mainActivityError); !ok || err.Code != code || r.relationships != nil {
				t.Fatalf("unexpected access for %+v: %v", cmd, err)
			}
		}
	}
	deny(4009, get, sub)
	r.execute(mainActivityCommand{Command: "AUTHENTICATE", Args: json.RawMessage(`{"access_token":"identity","scopes":["relationships.read"]}`)})
	deny(4006, get, sub)
	r.logout()
	r.execute(mainActivityCommand{Command: "AUTHENTICATE", Args: json.RawMessage(`{"access_token":"approved"}`)})
	for _, mask := range []json.Number{"17179869184", "17179869696", "-1", "not-flags", "18446744073709551616"} {
		r.host.app.FlagsNew = &mask
		deny(4006, get, sub)
	}
	request := json.RawMessage(`{"client_id":"42","scope":["identify","relationships.read"]}`)
	if q, _, err := activityOAuthQuery(request, 42, 0); err != nil || q.Get("scope") != "identify relationships.read" {
		t.Fatal("requested read permission not passed to Discord")
	}
	if _, _, err := activityOAuthQuery(json.RawMessage(`{"client_id":"42","scope":["identify","relationships.write"]}`), 42, 0); err == nil {
		t.Fatal("read consent allowed relationship changes")
	}
	r.host.app.FlagsNew = nil
	r.host.app.Flags = "17179869184"
	deny(4006, get, sub)
	if _, err := r.host.authorize(request); err == nil {
		t.Fatal("disabled app started a relationship grant")
	}
	r.host.app.FlagsNew = new(json.Number("512"))
	if _, ok := r.execute(get).(map[string][]state.ActivityRelationship); !ok {
		t.Fatal("valid delegated scope and current flags did not permit a read")
	}
	invalid := json.RawMessage(`{"user_id":"2"}`)
	deny(4000, mainActivityCommand{Command: get.Command, Args: invalid}, mainActivityCommand{Command: get.Command, Event: relationshipEvent},
		mainActivityCommand{Command: sub.Command, Event: sub.Event, Args: invalid}, mainActivityCommand{Command: "UNSUBSCRIBE", Event: sub.Event, Args: invalid})
}

func TestMainActivityRelationshipProjection(t *testing.T) {
	r := relationshipRPC(t)
	applyIdentity(t, r, "PRESENCE_UPDATE", playingFriend)
	for _, data := range []string{
		`{"id":"1","type":1}`, `{"id":"9","type":1}`, `{"id":"10","type":0,"user":{"id":"10","username":"hidden"}}`,
		`{"id":"12","type":1,"user":{"id":"13","username":"hidden"}}`, `{"id":"13","type":99}`,
		`{"id":"3","type":2,"user":{"id":"3","username":"Blocked"}}`,
		`{"id":"4","type":3,"user":{"id":"4","username":"Incoming"}}`,
		`{"id":"5","type":4,"user":{"id":"5","username":"Outgoing","public_flags":524288,"bot":true}}`,
	} {
		applyIdentity(t, r, "RELATIONSHIP_ADD", data)
	}
	applyIdentity(t, r, "PRESENCE_UPDATE", `{"user_id":"3","status":"online","activities":[{"application_id":"43","name":"hidden"}],"hidden_activities":[{"application_id":"42","name":"hidden"}]}`)
	applyIdentity(t, r, "PRESENCE_UPDATE", `{"user_id":"4","status":"invisible","activities":[{"application_id":"42","name":"hidden"}]}`)
	result := r.execute(mainActivityCommand{Command: "GET_RELATIONSHIPS"})
	wire, err := json.Marshal(result)
	rows := result.(map[string][]state.ActivityRelationship)["relationships"]
	if err != nil || len(rows) != 4 || strings.Contains(string(wire), "hidden") || strings.Contains(string(wire), "is_spam_request") ||
		rows[0].User.Flags != 128 || rows[0].User.PublicFlags != 128 || rows[0].User.PremiumType != 0 || rows[0].User.Decoration.Asset != "spark" {
		t.Fatalf("private or incomplete roster: %s", wire)
	}
	game := rows[0].Presence.Activity
	if game == nil || game.ApplicationID != 42 || *game.Details != "Round 3" || game.Assets.LargeText != "Star" || game.Party.Size[0] != 2 {
		t.Fatalf("missing game projection: %s", wire)
	}
	for i, status := range []string{"online", "online", "offline", "unknown"} {
		if row := rows[i]; row.Type != i+1 || row.Presence.Status != status || i > 0 && row.Presence.Activity != nil {
			t.Fatalf("wrong relationship or status: %s", wire)
		}
	}
	game.Party.Size[0] = 9
	*game.Details = "changed"
	if p, ok := r.host.session.State().Presence(2); !ok || *p.Activities[1].Details != "Round 3" || p.Activities[1].Party.Size[0] != 2 {
		t.Fatal("guest result mutated the presence cache")
	}
}

func nextRelationship(t *testing.T, r *mainActivityRPC) state.ActivityRelationship {
	t.Helper()
	select {
	case <-r.relationships.Changes():
	default:
		t.Fatal("missing relationship notification")
	}
	packet, ok := r.relationshipUpdate()
	if !ok {
		t.Fatal("missing relationship projection")
	}
	row := packet[1].(map[string]any)["data"].(state.ActivityRelationship)
	identityPacket(t, packet, relationshipEvent, row)
	return row
}

func TestMainActivityRelationshipUpdates(t *testing.T) {
	r := relationshipRPC(t)
	for range 2 {
		out, closed := r.handle(watchRelationships)
		if closed || len(out) != 1 || out[0][1].(map[string]any)["data"].(map[string]string)["evt"] != relationshipEvent {
			t.Fatal("subscription should acknowledge without replaying the roster")
		}
	}
	applyIdentity(t, r, "PRESENCE_UPDATE", `{"user":{"id":"11","username":"Stranger"},"status":"idle"}`)
	applyIdentity(t, r, "RELATIONSHIP_REMOVE", `{"id":"11"}`)
	if len(r.relationships.Changes()) != 0 {
		t.Fatal("unrelated cached user reached the subscription")
	}
	applyIdentity(t, r, "PRESENCE_UPDATE", playingFriend)
	applyIdentity(t, r, "USER_UPDATE", `{"id":"2","username":"Renamed","email":"hidden"}`)
	applyIdentity(t, r, "RELATIONSHIP_ADD", `{"id":"3","type":3,"user":{"id":"3","username":"Friend"}}`)
	if row := nextRelationship(t, r); row.Type != 1 || row.User.Username != "Renamed" || row.Presence.Activity == nil {
		t.Fatal("latest authorized presence or name missing")
	}
	if row := nextRelationship(t, r); row.Type != 3 || row.User.ID != 3 || len(r.relationships.Changes()) != 0 {
		t.Fatal("batched add was lost or duplicated")
	}
	applyIdentity(t, r, "RELATIONSHIP_UPDATE", `{"id":"3","type":1}`)
	if row := nextRelationship(t, r); row.Type != 1 || row.User.ID != 3 {
		t.Fatal("pending request was not updated")
	}
	applyIdentity(t, r, "PRESENCES_REPLACE", `[{"user_id":"3","status":"idle"}]`)
	statuses := map[string]string{}
	for range 2 {
		row := nextRelationship(t, r)
		statuses[row.User.ID.String()] = row.Presence.Status
	}
	if statuses["2"] != "offline" || statuses["3"] != "idle" {
		t.Fatalf("replaced presences: %v", statuses)
	}
	applyIdentity(t, r, "PRESENCE_UPDATE", playingFriend)
	applyIdentity(t, r, "RELATIONSHIP_REMOVE", `{"id":"2"}`)
	if row := nextRelationship(t, r); row.Type != 0 || row.User.ID != 2 || row.Presence.Activity != nil {
		t.Fatal("removal exposed stale presence")
	}
	applyIdentity(t, r, "PRESENCE_UPDATE", playingFriend)
	if len(r.relationships.Changes()) != 0 {
		t.Fatal("presence updates continued after removal")
	}
}

func TestMainActivityLargeRoster(t *testing.T) {
	r := relationshipRPC(t)
	frame := &dialogFrame{}
	r.host.view = frame
	for i := 3; i <= 402; i++ {
		id := strconv.Itoa(i)
		applyIdentity(t, r, "RELATIONSHIP_ADD", `{"type":1,"id":"`+id+`","user":{"id":"`+id+`","username":"Friend"}}`)
	}
	if !r.receive(`[1,{"cmd":"GET_RELATIONSHIPS","nonce":"list"}]`, nil) || len(frame.packets) != 1 || len(frame.packets[0]) <= 64<<10 {
		t.Fatal("large roster not delivered as one response")
	}
	var packet [2]json.RawMessage
	var reply struct {
		Nonce string
		Data  struct{ Relationships []state.ActivityRelationship }
	}
	if json.Unmarshal([]byte(frame.packets[0]), &packet) != nil || json.Unmarshal(packet[1], &reply) != nil || reply.Nonce != "list" ||
		len(reply.Data.Relationships) != 401 || reply.Data.Relationships[400].User.ID != 402 {
		t.Fatal("roster truncated or delivered to a different request")
	}
}

func TestMainActivityRelationshipWithdrawal(t *testing.T) {
	for _, action := range []string{"unsubscribe", "logout", "ready", "other-account", "flag", "scope", "lease", "expiry"} {
		t.Run(action, func(t *testing.T) {
			r := relationshipRPC(t)
			r.handle(watchRelationships)
			w := r.relationships
			applyIdentity(t, r, "PRESENCE_UPDATE", playingFriend)
			if len(w.Changes()) != 1 {
				t.Fatal("no pending change before withdrawal")
			}
			switch action {
			case "unsubscribe":
				r.handle(strings.Replace(watchRelationships, "SUBSCRIBE", "UNSUBSCRIBE", 1))
				r.handle(watchRelationships)
				if r.relationships == w || len(r.relationships.Changes()) != 0 {
					t.Fatal("old presence crossed subscriptions")
				}
			case "logout":
				r.logout()
			case "ready":
				applyIdentity(t, r, "READY", `{"user":{"id":"1","username":"Me"},"relationships":[{"id":"2","type":1,"user":{"id":"2","username":"Other"}}]}`)
			case "other-account":
				applyIdentity(t, r, "READY", `{"user":{"id":"8","username":"Other"}}`)
				if got := r.execute(mainActivityCommand{Command: "GET_RELATIONSHIPS"}); got.(mainActivityError).Code != 4009 {
					t.Fatal("old frame read a new account")
				}
			case "flag":
				r.host.app.FlagsNew = new(json.Number("17179869184"))
			case "scope":
				r.scopes = []string{"identify"}
			case "lease":
				r.host.lease.markRevoked()
			case "expiry":
				r.expires = time.Now().Add(-time.Minute)
			}
			if r.relationships == w {
				if _, ok := r.relationshipUpdate(); ok {
					t.Fatal("delivered an obsolete relationship event")
				}
			}
			if _, ok := w.Take(); ok {
				t.Fatal("inactive watch retained a pending presence")
			}
		})
	}
}
