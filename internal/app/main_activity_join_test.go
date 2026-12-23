package app

import (
	"strings"
	"testing"
	"time"
)

func TestActivityJoinReachesOnlyItsFrame(t *testing.T) {
	r := identityRPC(t)
	h := r.host
	joins := &activityJoins{}
	h.joins = joins
	join := activityJoin{application: h.app.ID, account: h.account, sessionID: h.sessionID, secret: "party", expires: time.Now().Add(time.Minute)}
	ready, stop := joins.watch(h)
	defer stop()

	joins.put(join)
	if len(ready) != 1 {
		t.Fatal("a running frame was not told about its join")
	}
	if _, ok := r.consumeJoin(); ok {
		t.Fatal("delivered a join without a subscription")
	}
	r.logout()
	subscribe := `[1,{"cmd":"SUBSCRIBE","evt":"ACTIVITY_JOIN","nonce":"n","args":{}}]`
	out, _ := r.handle(subscribe)
	if len(out) != 2 {
		t.Fatalf("handle(SUBSCRIBE) = %v; want a reply and the pending join", out)
	}
	message := out[1][1].(map[string]any)
	if data := message["data"].(map[string]any); message["evt"] != activityJoinEvent || data["secret"] != "party" || data["application_id"] != h.app.ID {
		t.Fatalf("join dispatch = %v", message)
	}
	if _, ok := r.consumeJoin(); ok {
		t.Fatal("delivered a join twice")
	}

	for name, change := range map[string]func(*activityJoin){
		"application": func(j *activityJoin) { j.application++ },
		"account":     func(j *activityJoin) { j.account++ },
		"session":     func(j *activityJoin) { j.sessionID += "x" },
		"expired":     func(j *activityJoin) { j.expires = time.Now().Add(-time.Second) },
	} {
		other := join
		change(&other)
		joins.put(other)
		if packet, ok := r.consumeJoin(); ok {
			t.Errorf("%s: delivered %v", name, packet)
		}
	}
	r.handle(strings.Replace(subscribe, "SUBSCRIBE", "UNSUBSCRIBE", 1))
	joins.put(join)
	if _, ok := r.consumeJoin(); ok {
		t.Fatal("delivered a join after the frame unsubscribed")
	}
}
