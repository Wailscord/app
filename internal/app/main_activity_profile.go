package app

import (
	"context"
	"crypto/rand"
	jsonv2 "encoding/json/v2"
	"errors"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

type MainActivityPoint struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

func validActivityPoint(x, y float64) bool {
	return x >= 0 && x <= 65535 && y >= 0 && y <= 65535
}

func validActivityTargetID(raw string) bool {
	id, err := snowflake.Parse(raw)
	return err == nil && id != 0 && id.String() == raw
}

func (cmd mainActivityCommand) profileEvent() MainActivityEvent {
	if cmd.Command == "OPEN_USER_POPOUT" {
		var args struct {
			UserID string   `json:"user_id"`
			X      *float64 `json:"x"`
			Y      *float64 `json:"y"`
		}
		if cmd.Event != "" || jsonv2.Unmarshal(cmd.Args, &args, jsonv2.RejectUnknownMembers(true)) != nil ||
			args.X == nil || args.Y == nil || !validActivityPoint(*args.X, *args.Y) {
			return MainActivityEvent{}
		}
		if !validActivityTargetID(args.UserID) {
			return MainActivityEvent{}
		}
		return MainActivityEvent{Type: "profile", UserID: args.UserID, Popout: &MainActivityPoint{X: *args.X, Y: *args.Y}}
	}
	key, id := cmd.singleID()
	switch {
	case cmd.Command == "OPEN_USER_PROFILE" && key == "user_id":
		return MainActivityEvent{Type: "profile", UserID: id.String()}
	case cmd.Command == "OPEN_GAME_PROFILE" && key == "game_id":
		return MainActivityEvent{Type: "gameProfile", GameID: id.String()}
	case cmd.Command == "OPEN_GAME_PROFILE" && key == "application_id":
		return MainActivityEvent{Type: "gameProfile", ApplicationID: id.String()}
	}
	return MainActivityEvent{}
}

func (h *mainActivityHost) showViewer(cmd mainActivityCommand) []activityPacket {
	if !h.location.assignedFrame() {
		return []activityPacket{cmd.reply(mainActivityError{4006, "This frame cannot open a viewer."})}
	}
	var event MainActivityEvent
	if cmd.Command == "OPEN_MEDIA_VIEWER" {
		event = cmd.mediaEvent()
	} else {
		event = cmd.profileEvent()
	}
	if event.Type == "" {
		return []activityPacket{cmd.reply(mainActivityError{4000, "Invalid viewer request."})}
	}
	return h.presentViewer(cmd, event)
}

func (h *mainActivityHost) presentViewer(cmd mainActivityCommand, event MainActivityEvent) []activityPacket {
	event.RequestID = rand.Text()
	ctx, cancel := context.WithTimeout(h.ctx, 2*time.Minute)
	pending := h.beginDecision(ctx, event)
	if pending == nil {
		cancel()
		return []activityPacket{cmd.reply(map[string]bool{"opened": false})}
	}
	cmd.Args = nil
	go func() {
		defer h.finishDecision()
		opened := h.present(ctx, pending, event)
		cancel()
		if !h.post(cmd.reply(map[string]bool{"opened": opened})) {
			h.lease.revoke()
			return
		}
		if opened {
			select {
			case <-pending.answer:
			case <-h.ctx.Done():
			}
		}
	}()
	return nil
}

func (d *mainActivityDecision) isViewer() bool {
	return d.kind == "profile" || d.kind == "gameProfile" || d.kind == "media" || d.kind == "resourceMenu"
}

func (d *mainActivityDecision) mountViewer(id string) error {
	if d == nil || !d.isViewer() || d.id != id || d.answered || !d.mounted.IsZero() {
		return errors.New("activity viewer request expired")
	}
	d.mounted = time.Now()
	d.answer <- true
	return nil
}

func (s *AppService) MainActivityViewerMounted(ctx context.Context, id, requestID, document string) error {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return err
	}
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	return h.pending.mountViewer(requestID)
}
