package app

import (
	"encoding/json"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/session"
)

const (
	entitlementCreate = "ENTITLEMENT_CREATE"
	entitlementDelete = "ENTITLEMENT_DELETE"
)

type activityEntitlementSubscription struct {
	cancel func()
}

type activityEntitlementEvent struct {
	subscription *activityEntitlementSubscription
	name         string
	entitlement  rest.ActivityEntitlement
}

func (r *mainActivityRPC) subscribeEntitlements(cmd mainActivityCommand) any {
	if !cmd.noArgs() {
		return mainActivityError{4000, "Entitlement subscriptions do not accept arguments."}
	}
	name := cmd.Event
	sub := r.subscriptions[name]
	if cmd.Command == "UNSUBSCRIBE" {
		if sub != nil {
			sub.cancel()
			delete(r.subscriptions, name)
			if len(r.subscriptions) == 0 {
				r.entitlements = nil
			}
		}
	} else if sub == nil {
		if r.subscriptions == nil {
			r.subscriptions = make(map[string]*activityEntitlementSubscription, 2)
		}
		if r.entitlements == nil {
			r.entitlements = make(chan activityEntitlementEvent, 32)
		}
		h, events := r.host, r.entitlements
		sub = &activityEntitlementSubscription{}
		sub.cancel = h.bus.Subscribe(session.TopicDispatchPrefix+name, func(e bus.Event) {
			d, ok := e.Payload.(gateway.Dispatch)
			if !ok || d.Type != name || h.ctx.Err() != nil {
				return
			}
			var row rest.ActivityEntitlement
			if json.Unmarshal(d.Data, &row) != nil || !row.Matches(h.app.ID, h.account, name == entitlementDelete) {
				return
			}
			select {
			case events <- activityEntitlementEvent{sub, name, row}:
			default:
				h.cancel()
			}
		})
		r.subscriptions[name] = sub
	}
	return map[string]string{"evt": name}
}

func (r *mainActivityRPC) entitlementUpdate(e activityEntitlementEvent) (activityPacket, bool) {
	if r.subscriptions[e.name] != e.subscription || !r.authorized() {
		return activityPacket{}, false
	}
	return activityDispatch(e.name, map[string]any{"entitlement": e.entitlement}), true
}
