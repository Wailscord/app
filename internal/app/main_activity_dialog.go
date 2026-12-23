package app

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"strings"
	"time"
	"unicode"
	"unicode/utf16"
)

type MainActivityDialog struct {
	Type        string `json:"type"`
	Title       string `json:"title"`
	Body        string `json:"body,omitempty"`
	ConfirmText string `json:"confirm_text"`
	CancelText  string `json:"cancel_text,omitempty"`
}

func validDialogText(s string, limit int, multiline bool) bool {
	if strings.TrimSpace(s) == "" {
		return false
	}
	visible := false
	for _, c := range s {
		limit -= utf16.RuneLen(c)
		if limit < 0 || c == '\ufffd' || unicode.Is(unicode.Bidi_Control, c) {
			return false
		}
		if multiline && (c == '\n' || c == '\r' || c == '\t') {
			continue
		}
		if unicode.IsControl(c) || c == '\u2028' || c == '\u2029' {
			return false
		}
		visible = visible || unicode.IsLetter(c) || unicode.IsNumber(c) || unicode.IsPunct(c) || unicode.IsSymbol(c)
	}
	return visible
}

func parseActivityDialog(cmd mainActivityCommand) (MainActivityDialog, bool) {
	var args map[string]string
	if cmd.Event != "" || json.Unmarshal(cmd.Args, &args) != nil {
		return MainActivityDialog{}, false
	}
	d := MainActivityDialog{Type: args["type"], Title: args["title"], Body: args["body"], ConfirmText: args["confirm_text"], CancelText: args["cancel_text"]}
	_, body := args["body"]
	_, cancel := args["cancel_text"]
	delete(args, "body")
	delete(args, "cancel_text")
	return d, len(args) == 3 && (d.Type == "alert" || d.Type == "confirm") && validDialogText(d.Title, 100, false) &&
		validDialogText(d.ConfirmText, 32, false) && (!body || validDialogText(d.Body, 1000, true)) && (!cancel || validDialogText(d.CancelText, 32, false))
}

func (h *mainActivityHost) showDialog(cmd mainActivityCommand) []activityPacket {
	if !h.location.assignedFrame() {
		return []activityPacket{cmd.reply(mainActivityError{4006, "This frame cannot open a dialog."})}
	}
	dialog, valid := parseActivityDialog(cmd)
	if !valid {
		return []activityPacket{cmd.reply(mainActivityError{4000, "Invalid dialog request."})}
	}
	field := "confirmed"
	if dialog.Type == "alert" {
		field = "acknowledged"
	}
	event := MainActivityEvent{Type: "dialog", RequestID: rand.Text(), Dialog: &dialog}
	ctx, cancel := context.WithTimeout(h.ctx, 2*time.Minute)
	pending := h.beginDecision(ctx, event)
	if pending == nil {
		cancel()
		return []activityPacket{cmd.reply(map[string]bool{field: false})}
	}
	cmd.Args = nil
	go func() {
		defer cancel()
		accepted := h.waitDecision(ctx, pending, event)
		if !h.post(cmd.reply(map[string]bool{field: accepted})) {
			h.lease.revoke()
		}
	}()
	return nil
}
