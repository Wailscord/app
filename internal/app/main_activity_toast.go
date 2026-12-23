package app

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

type MainActivityToast struct {
	Type    string `json:"type"`
	Message string `json:"message"`
}

const toastBurst = 3

type activityToastBudget struct {
	refilledAt time.Time
	tokens     int
}

func (b *activityToastBudget) take(now time.Time) bool {
	const period = 2 * time.Second
	elapsed := now.Sub(b.refilledAt)
	if b.refilledAt.IsZero() || elapsed >= toastBurst*period {
		b.refilledAt, b.tokens = now, toastBurst
	} else if elapsed >= period {
		b.tokens = min(toastBurst, b.tokens+int(elapsed/period))
		b.refilledAt = b.refilledAt.Add(elapsed.Truncate(period))
	}
	if b.tokens == 0 {
		return false
	}
	b.tokens--
	return true
}

func (r *mainActivityRPC) showToast(cmd mainActivityCommand) any {
	h := r.host
	if !h.location.assignedFrame() {
		return mainActivityError{4006, "This frame cannot show a toast."}
	}
	var args map[string]string
	if cmd.Event != "" || json.Unmarshal(cmd.Args, &args) != nil || len(args) != 2 || !validDialogText(args["message"], 200, true) {
		return mainActivityError{4000, "Invalid toast request."}
	}
	toast := MainActivityToast{Type: args["type"], Message: args["message"]}
	switch toast.Type {
	case "message", "success", "failure":
	default:
		return mainActivityError{4000, "Invalid toast type."}
	}
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	shown := false
	if h.bounds.Visible && h.pending == nil && h.lease.valid() && r.toastBudget.take(time.Now()) {
		select {
		case h.toasts <- toast:
			shown = true
		default:
		}
	}
	return map[string]bool{"shown": shown}
}

func (h *mainActivityHost) clearToasts() {
	for {
		select {
		case <-h.toasts:
		default:
			return
		}
	}
}

func (s *AppService) NextMainActivityToast(ctx context.Context, id, document string) (MainActivityToast, error) {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return MainActivityToast{}, err
	}
	if !h.location.assignedFrame() {
		return MainActivityToast{}, errors.New("not an assigned channel app")
	}
	select {
	case toast := <-h.toasts:
		if ctx.Err() != nil || !h.lease.valid() {
			return MainActivityToast{}, context.Canceled
		}
		return toast, nil
	case <-h.ctx.Done():
		return MainActivityToast{}, h.ctx.Err()
	case <-ctx.Done():
		return MainActivityToast{}, ctx.Err()
	}
}
