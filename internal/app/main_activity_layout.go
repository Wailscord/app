package app

import (
	"context"
	"encoding/json"
	"errors"
)

const (
	activityLayoutEvent = "ACTIVITY_LAYOUT_MODE_UPDATE"
	activityPIPEvent    = "ACTIVITY_PIP_MODE_UPDATE"
	frameLayoutEvent    = "FRAME_LAYOUT_MODE_UPDATE"
)

func (l mainActivityLocation) joined() bool {
	return l.channelID != 0 && l.instanceID != "" && l.surface == 0
}

func (h *mainActivityHost) applyLayout(ctx context.Context, bounds MainActivityBounds) error {
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	if !bounds.valid() || bounds.PiP && !h.canFloat || bounds.PopOut && (bounds.PiP || !h.location.assignedFrame() && !h.location.joined()) {
		return errors.New("invalid activity bounds")
	}
	if h.pending != nil {
		bounds.Visible = false
	}
	bounds.passive = bounds.PiP && !h.interactivePIP
	if err := h.view.layout(ctx, bounds); err != nil {
		return err
	}
	changed := bounds.PiP != h.bounds.PiP
	h.bounds = bounds
	if changed {
		select {
		case h.layoutChanged <- struct{}{}:
		default:
		}
	}
	if !bounds.Visible {
		h.clearToasts()
		return nil
	}
	select {
	case <-h.claimed:
	default:
		close(h.claimed)
	}
	return nil
}

func (h *mainActivityHost) pipMode() bool {
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	return h.bounds.PiP
}

func (h *mainActivityHost) setInteractivePIP(enabled bool) error {
	changed, err := h.applyInteractivePIP(enabled)
	if err != nil || !changed {
		return err
	}
	kind := "passivePip"
	if enabled {
		kind = "interactivePip"
	}
	h.notify(kind)
	return nil
}

func (h *mainActivityHost) applyInteractivePIP(enabled bool) (changed bool, err error) {
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	if h.interactivePIP == enabled {
		return false, nil
	}
	if h.bounds.PiP {
		bounds := h.bounds
		bounds.passive = !enabled
		if err := h.view.layout(h.ctx, bounds); err != nil {
			return false, err
		}
		h.bounds = bounds
	}
	h.interactivePIP = enabled
	return true, nil
}

func (r *mainActivityRPC) configurePIP(cmd mainActivityCommand) any {
	var args map[string]*bool
	if cmd.Event != "" || json.Unmarshal(cmd.Args, &args) != nil || len(args) != 1 || args["use_interactive_pip"] == nil {
		return mainActivityError{4000, "Expected use_interactive_pip."}
	}
	if !r.host.location.joined() {
		return mainActivityError{4002, "No joined activity."}
	}
	enabled := *args["use_interactive_pip"]
	if err := r.host.setInteractivePIP(enabled); err != nil {
		r.host.lease.revoke()
		return mainActivityError{1000, "Activity input could not be changed."}
	}
	return map[string]bool{"use_interactive_pip": enabled}
}

func (r *mainActivityRPC) subscribeLayout(cmd mainActivityCommand) any {
	if !cmd.noArgs() {
		return mainActivityError{4000, "Layout subscriptions do not accept arguments."}
	}
	if cmd.Command == "UNSUBSCRIBE" {
		delete(r.layoutSubscriptions, cmd.Event)
	} else {
		if r.layoutSubscriptions == nil {
			r.layoutSubscriptions = make(map[string]bool, 3)
		}
		r.layoutSubscriptions[cmd.Event] = r.host.pipMode()
	}
	return map[string]string{"evt": cmd.Event}
}

func layoutPacket(event string, pip bool) activityPacket {
	if event == activityPIPEvent {
		return activityDispatch(event, map[string]bool{"is_pip_mode": pip})
	}
	mode := 0
	if pip {
		mode = 1
	}
	return activityDispatch(event, map[string]int{"layout_mode": mode})
}

func (r *mainActivityRPC) sendLayoutUpdates() bool {
	pip := r.host.pipMode()
	for _, name := range [...]string{activityPIPEvent, activityLayoutEvent, frameLayoutEvent} {
		if last, subscribed := r.layoutSubscriptions[name]; subscribed && last != pip {
			if !r.host.post(layoutPacket(name, pip)) {
				return false
			}
			r.layoutSubscriptions[name] = pip
		}
	}
	return true
}
