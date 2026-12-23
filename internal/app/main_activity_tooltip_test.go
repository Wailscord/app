package app

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

type tooltipFrame struct {
	dialogFrame
	tip *activityTooltip
}

func (f *tooltipFrame) tooltip(_ context.Context, tip *activityTooltip) error {
	f.tip = tip
	return nil
}

func TestMainActivityTooltip(t *testing.T) {
	const show = `[1,{"cmd":"SHOW_TOOLTIP","nonce":"one","args":{"text":"Undo <b>move</b>","shortcut":"mod+Z","x":0.5,"y":65535,"position":"bottom","align":"right"}}]`
	const hide = `[1,{"cmd":"HIDE_TOOLTIP","nonce":"two"}]`
	for name, surface := range map[string]int{"app": appChannelSurface, "voice": voiceChannelSurface} {
		t.Run(name, func(t *testing.T) {
			rpc := toastGuest(t)
			h := rpc.host
			h.location.surface = surface
			view := &tooltipFrame{}
			h.view = view
			send := func(packet, nonce, field string, want bool) {
				t.Helper()
				out, closed := rpc.handle(packet)
				if closed || len(out) != 1 {
					t.Fatal("unexpected tooltip dispatch")
				}
				reply := out[0][1].(map[string]any)
				data, ok := reply["data"].(map[string]bool)
				value, present := data[field]
				if !ok || !present || value != want || len(data) != 1 || reply["evt"] != nil || reply["nonce"] != nonce {
					t.Fatalf("unexpected tooltip reply: %v", reply)
				}
			}
			send(show, "one", "shown", true)
			if view.tip == nil || *view.tip != (activityTooltip{Text: "Undo <b>move</b>", Shortcut: "mod+Z", X: .5, Y: 65535, Position: "bottom", Align: "right"}) {
				t.Fatalf("unexpected parent label: %+v", view.tip)
			}
			send(hide, "two", "hidden", true)
			if view.tip != nil {
				t.Fatal("explicit hide left the label visible")
			}
			h.bounds.Visible = false
			send(show, "one", "shown", false)
			send(hide, "two", "hidden", true)
			h.bounds.Visible = true
			h.pending = &mainActivityDecision{kind: "authorize"}
			send(show, "one", "shown", false)
			h.pending = nil
			h.lease.revoke()
			send(show, "one", "shown", false)
			if view.tip != nil || len(view.packets) != 0 || len(h.toasts) != 0 {
				t.Fatal("a tooltip escaped the visible frame or used a guest or toast queue")
			}
		})
	}
}

func TestMainActivityTooltipBoundary(t *testing.T) {
	rpc := toastGuest(t)
	cmd := mainActivityCommand{Command: "SHOW_TOOLTIP"}
	deny := func(code int) {
		t.Helper()
		err, ok := rpc.execute(cmd).(mainActivityError)
		if !ok || err.Code != code {
			t.Fatalf("unexpected result for %s %s: %v", cmd.Command, cmd.Args, err)
		}
	}
	for _, args := range []string{
		`{}`, `null`, `{"text":"X","x":1}`, `{"text":"X","y":2}`, `{"text":"X","x":null,"y":2}`,
		`{"text":"X","x":0,"y":"2"}`, `{"text":"X","x":-0.1,"y":0}`, `{"text":"X","x":0,"y":65535.1}`,
		`{"text":"\u202eOK","x":1,"y":2}`, `{"text":"X","x":1,"y":2,"shortcut":"A\nB"}`,
		`{"text":"X","x":1,"y":2,"position":"center"}`, `{"text":"X","x":1,"y":2,"align":"inside"}`,
		`{"text":"X","x":1,"y":2,"shortcut":true}`, `{"text":"X","x":1,"y":2,"iframe_id":"other"}`,
	} {
		cmd.Args = json.RawMessage(args)
		deny(4000)
	}
	tip := activityTooltip{Text: strings.Repeat("\U00010400", 100), Shortcut: strings.Repeat("\U00010400", 16), Align: "center"}
	cmd.Args, _ = json.Marshal(tip)
	if got := parseActivityTooltip(cmd.Args); got == nil || *got != tip {
		t.Fatal("rejected a valid 200-unit tooltip and 32-unit shortcut at the origin")
	}
	for _, field := range []*string{&tip.Text, &tip.Shortcut} {
		*field += "x"
		cmd.Args, _ = json.Marshal(tip)
		deny(4000)
		*field = strings.TrimSuffix(*field, "x")
	}
	cmd.Args, _ = json.Marshal(tip)
	cmd.Event = "READY"
	deny(4000)
	cmd.Event, cmd.Command = "", "HIDE_TOOLTIP"
	deny(4000)
	for _, location := range []mainActivityLocation{{}, {channelID: 2, guildID: 3, instanceID: "legacy"},
		{surface: appChannelSurface}, {surface: voiceChannelSurface, channelID: 2}, {surface: 5, channelID: 2, guildID: 3}} {
		rpc.host.location = location
		rpc.host.source.channelID, rpc.host.source.guildID = 2, 3
		cmd = mainActivityCommand{Command: "SHOW_TOOLTIP", Args: json.RawMessage(`{"text":"X","x":1,"y":2}`)}
		deny(4006)
		cmd = mainActivityCommand{Command: "HIDE_TOOLTIP"}
		deny(4006)
	}
}
