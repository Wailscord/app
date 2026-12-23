package app

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/session"
)

const activityGrant = `{"id":"7","application_id":"42","sku_id":"9","user_id":"1","type":1,"gift_code_flags":0,"gift_code":"private","payment_id":"private","user":{"email":"private"}}`

func entitlementRPC(t *testing.T, active func() bool) *mainActivityRPC {
	t.Helper()
	r := activityStoreRPC(t, active, func(req *httpx.Request) (*httpx.Response, error) {
		t.Fatalf("unexpected network access: %s", req.Path)
		return nil, nil
	})
	r.host.bus = &bus.Bus{}
	r.host.ctx, r.host.cancel = context.WithCancel(t.Context())
	t.Cleanup(r.host.cancel)
	t.Cleanup(r.logout)
	return r
}

func publishActivityGrant(r *mainActivityRPC, name, data string) {
	r.host.bus.Publish(session.TopicDispatchPrefix+name, gateway.Dispatch{Type: name, Data: json.RawMessage(data)})
}

func nextActivityGrant(t *testing.T, r *mainActivityRPC) activityEntitlementEvent {
	t.Helper()
	select {
	case e := <-r.entitlements:
		return e
	default:
		t.Fatal("missing SDK entitlement event")
		return activityEntitlementEvent{}
	}
}

func TestMainActivityEntitlementEvents(t *testing.T) {
	r := entitlementRPC(t, func() bool { return true })
	const subscribe = `[1,{"cmd":"SUBSCRIBE","evt":"ENTITLEMENT_CREATE","nonce":"sub"}]`
	for _, name := range []string{entitlementCreate, entitlementCreate, entitlementDelete} {
		out, closeFrame := r.handle(strings.Replace(subscribe, entitlementCreate, name, 1))
		if closeFrame || len(out) != 1 || out[0][1].(map[string]any)["data"].(map[string]string)["evt"] != name {
			t.Fatalf("failed to subscribe to %s", name)
		}
	}
	for _, invalid := range []string{`null`, `{`, `{}`, strings.Replace(activityGrant, `"42"`, `"43"`, 1),
		strings.Replace(activityGrant, `"1"`, `"2"`, 1), strings.Replace(activityGrant, `"type":1`, `"type":1,"consumed":true`, 1),
		strings.Replace(activityGrant, `"gift_code_flags":0,`, ``, 1)} {
		publishActivityGrant(r, entitlementCreate, invalid)
	}
	publishActivityGrant(r, "ENTITLEMENT_UPDATE", activityGrant)
	publishActivityGrant(r, entitlementCreate, activityGrant)
	publishActivityGrant(r, entitlementDelete, strings.Replace(activityGrant, `"type":1`, `"type":1,"deleted":true`, 1))
	for _, want := range []string{entitlementCreate, entitlementDelete} {
		packet, ok := r.entitlementUpdate(nextActivityGrant(t, r))
		wire, err := json.Marshal(packet)
		if !ok || err != nil || packet[0] != 1 || packet[1].(map[string]any)["evt"] != want ||
			!strings.Contains(string(wire), `"data":{"entitlement":{"id":"7","sku_id":"9","application_id":"42","user_id":"1"`) ||
			strings.Contains(string(wire), "private") || strings.Contains(string(wire), `"deleted":true`) != (want == entitlementDelete) {
			t.Fatalf("incorrect %s projection: %s", want, wire)
		}
	}
	if len(r.entitlements) != 0 {
		t.Fatal("duplicate, foreign or malformed entitlement notification")
	}
}

func TestMainActivityEntitlementUnsubscribe(t *testing.T) {
	r := entitlementRPC(t, func() bool { return true })
	cmd := mainActivityCommand{Command: "SUBSCRIBE", Event: entitlementCreate}
	r.execute(cmd)
	r.execute(mainActivityCommand{Command: "SUBSCRIBE", Event: entitlementDelete})
	publishActivityGrant(r, entitlementCreate, activityGrant)
	r.execute(mainActivityCommand{Command: "UNSUBSCRIBE", Event: entitlementCreate})
	publishActivityGrant(r, entitlementCreate, activityGrant)
	publishActivityGrant(r, entitlementDelete, activityGrant)
	r.execute(cmd)
	if _, ok := r.entitlementUpdate(nextActivityGrant(t, r)); ok {
		t.Fatal("old notification crossed subscription boundaries")
	}
	if event := nextActivityGrant(t, r); event.name != entitlementDelete || len(r.entitlements) != 0 {
		t.Fatal("unsubscribing from creation affected deletion or retained the old subscription")
	}
	publishActivityGrant(r, entitlementCreate, activityGrant)
	queued := nextActivityGrant(t, r)
	old := r.entitlements
	r.logout()
	publishActivityGrant(r, entitlementCreate, activityGrant)
	publishActivityGrant(r, entitlementDelete, activityGrant)
	if _, ok := r.entitlementUpdate(queued); ok || len(old) != 0 {
		t.Fatal("logout retained a queued event or active listener")
	}
}

func TestMainActivityEntitlementAuthorization(t *testing.T) {
	active := true
	r := entitlementRPC(t, func() bool { return active })
	for _, denied := range []mainActivityCommand{
		{Command: "SUBSCRIBE", Event: "ENTITLEMENT_UPDATE"},
		{Command: "SUBSCRIBE", Event: entitlementCreate, Args: json.RawMessage(`{"application_id":"43"}`)},
		{Command: "GET_SKUS", Event: entitlementCreate},
	} {
		if _, failed := r.execute(denied).(mainActivityError); !failed {
			t.Fatal("accepted an invalid event or application filter")
		}
	}
	cmd := mainActivityCommand{Command: "SUBSCRIBE", Event: entitlementCreate}
	r.scopes = nil
	if _, failed := r.execute(cmd).(mainActivityError); !failed {
		t.Fatal("entitlement subscription without identify")
	}
	r.scopes = []string{"identify"}
	r.execute(cmd)
	publishActivityGrant(r, entitlementCreate, activityGrant)
	event := nextActivityGrant(t, r)
	r.expires = time.Now().Add(-time.Hour)
	if _, ok := r.entitlementUpdate(event); ok {
		t.Fatal("OAuth expiry did not invalidate a queued event")
	}
	r.expires = time.Now().Add(time.Hour)
	active = false
	if _, ok := r.entitlementUpdate(event); ok {
		t.Fatal("document revocation did not invalidate a queued event")
	}
}

func TestMainActivityEntitlementBackpressure(t *testing.T) {
	r := entitlementRPC(t, func() bool { return true })
	r.execute(mainActivityCommand{Command: "SUBSCRIBE", Event: entitlementCreate})
	for i := 0; i <= cap(r.entitlements); i++ {
		publishActivityGrant(r, entitlementCreate, activityGrant)
	}
	if r.host.ctx.Err() == nil {
		t.Fatal("frame continued with inconsistent ownership after missing a notification")
	}
}
