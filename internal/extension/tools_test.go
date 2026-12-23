package extension

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/Wailscord/app/sdk"
)

func TestFrontendTool(t *testing.T) {
	ui, agent := ext("ui", "1.0.0"), ext("agent", "1.0.0")
	ui.m.Frontend = "index.js"
	ui.m.Tools = []sdk.Tool{{Name: "pick", Title: "Pick", Description: "Picks.", Class: sdk.ToolRead, Frontend: true}}
	var host *Host
	agent.startFn = func(h *Host) error { host = h; return nil }
	r := newTestRegistry(t, ui, agent)
	answer := func(id string) { r.FinishTool(id, json.RawMessage(`"red"`), "") }
	r.opts.Emit = func(_, event string, payload any) {
		if call, ok := payload.(windowCall); ok && event == "tool" && call.Ext == "ui" && call.Call.Name == "pick" {
			answer(call.ID)
		}
	}
	r.StartAll(t.Context())
	call := func(ctx context.Context) (any, error) { return host.CallTool(ctx, "ui", sdk.ToolCall{Name: "pick"}) }
	if out, err := call(t.Context()); err != nil || string(out.(json.RawMessage)) != `"red"` {
		t.Fatalf("result = %s, %v", out, err)
	}
	answer = func(id string) { r.FinishTool(id, nil, "no color") }
	if _, err := call(t.Context()); err == nil || err.Error() != "no color" {
		t.Fatalf("failure = %v", err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	answer = func(string) { cancel() }
	if _, err := call(ctx); err == nil || !strings.Contains(err.Error(), "did not answer") {
		t.Fatalf("closed window = %v", err)
	}
	if len(r.window.waiting) != 0 {
		t.Fatalf("%d calls are still waiting", len(r.window.waiting))
	}
}
