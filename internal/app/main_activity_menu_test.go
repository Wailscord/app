package app

import (
	"fmt"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

const (
	menuPrefix = `[1,{"cmd":"OPEN_CONTEXT_MENU","nonce":"one","args":`
	menuArgs   = `{"type":"custom","x":0.5,"y":65535,"items":[`
	menuLeaf   = `{"id":"start","label":"Start round","icon":"play","subtext":"Play now","color":"brand"}`
	openMenu   = menuPrefix + menuArgs + menuLeaf + `,{"type":"separator"},` +
		`{"id":"sound","type":"checkbox","label":"Sound","checked":true},` +
		`{"id":"level","label":"Level","items":[{"type":"radio","group":"mode","id":"easy","label":"Easy"},{"id":"hard","label":"Hard","disabled":true}]},` +
		`{"id":"private","label":"Private","disabled":true,"items":[{"id":"invite","label":"Invite"}]}]}}]`
)

func TestMainActivityCustomMenuArguments(t *testing.T) {
	active := true
	rpc, frame := reviewGuest(t, "", &active)
	valid := menuArgs + menuLeaf + `]}`
	bad := []string{`null`, `{}`, `{"type":"custom","x":0,"y":0}`, menuArgs + `]}`, valid + `,"evt":"READY"`,
		strings.Replace(valid, "custom", "message", 1), strings.Replace(valid, `"x":0.5,`, "", 1),
		strings.Replace(valid, "0.5", "-1", 1), strings.Replace(valid, "65535", "65536", 1), strings.Replace(valid, "65535", "null", 1)}
	for _, entries := range []string{`null`, `{"type":"separator"}`, `{"id":"x"}`, `{"label":"No ID"}`, menuLeaf + "," + menuLeaf,
		`{"id":"start","label":"A","type":"button"}`, `{"id":"x","label":"A","color":"red"}`, `{"id":"x","label":"A","icon":"constructor"}`,
		`{"id":"x","label":"A","label":"B"}`, `{"id":"x","label":"A","url":"https://example.invalid"}`,
		`{"id":"x","label":"\u202eabc"}`, `{"id":"x","label":"` + strings.Repeat("a", 101) + `"}`,
		`{"id":"` + strings.Repeat("a", 65) + `","label":"A"}`, `{"id":"x","label":"A","items":[{"id":"b","label":"B","items":[` + menuLeaf + `]}]}`,
		`{"id":"x","label":"A","type":"radio","items":[` + menuLeaf + `]}`, `{"type":"separator","id":"spoof"},` + menuLeaf} {
		bad = append(bad, menuArgs+entries+`]}`)
	}
	var entries []string
	for i := range 31 {
		entries = append(entries, fmt.Sprintf(`{"id":"%d","label":"%s"}`, i, strings.Repeat("a", 100)))
	}
	for _, nested := range []bool{false, true} {
		args := func(n int) string {
			rows := strings.Join(entries[:n], ",")
			if nested {
				rows = `{"id":"list","label":"List","items":[` + rows + `]}`
			}
			return menuArgs + rows + `]}`
		}
		if m := (mainActivityCommand{Args: []byte(args(30))}).parseMenu(); m == nil || !m.selectable["29"] {
			t.Fatal("the last allowed choice was unavailable")
		}
		bad = append(bad, args(31))
	}
	for _, args := range bad {
		out, _ := rpc.handle(menuPrefix + args + `}]`)
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4000 || frame.hidden || len(rpc.host.events) != 0 {
			t.Fatalf("unsafe menu reached the UI: %.130s", args)
		}
	}
	for _, location := range []mainActivityLocation{{}, {channelID: 2, guildID: 3}, {surface: appChannelSurface, guildID: 3}} {
		rpc.host.location = location
		out, _ := rpc.handle(openMenu)
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4006 || frame.hidden {
			t.Fatal("an unassigned frame could request a custom menu")
		}
	}
}

func TestMainActivityCustomMenu(t *testing.T) {
	for name, surface := range map[string]int{"app": appChannelSurface, "voice": voiceChannelSurface} {
		for _, action := range []string{"start", "sound", "easy", "dismiss", "grid", "timeout", "closed", "reload", "revoked"} {
			t.Run(name+"/"+action, func(t *testing.T) {
				synctest.Test(t, func(t *testing.T) { checkMenu(t, action, surface) })
			})
		}
	}
}

func checkMenu(t *testing.T, action string, surface int) {
	t.Helper()
	active := true
	rpc, frame := reviewGuest(t, "hidden", &active)
	h := rpc.host
	h.location.surface = surface
	refuseViewer(t, rpc, openMenu)
	h.bounds.Visible = true
	out, _ := rpc.handle(openMenu)
	synctest.Wait()
	if len(out) != 0 || !frame.hidden || frame.hasReply() || len(h.events) != 1 {
		t.Fatal("menu did not wait for trusted UI with the guest hidden")
	}
	e := <-h.events
	if e.Type != "menu" || e.RequestID == "" || e.Menu == nil || *e.Menu.X != .5 || *e.Menu.Y != 65535 ||
		e.Menu.Items[0].Type != "item" || e.Menu.Items[0].Icon != "play" || !e.Menu.Items[2].Checked || e.Menu.Items[3].Items[0].Group != "mode" {
		t.Fatal("menu metadata was lost")
	}
	refuseViewer(t, rpc, openMenu)
	id := e.RequestID
	h.layoutMu.Lock()
	d := h.pending
	if d.mountViewer(id) == nil || d.decide(id, true) == nil || d.chooseMenu("other", "start") == nil {
		t.Fatal("wrong request type or stale request could select a menu action")
	}
	for _, invalid := range []string{"level", "hard", "invite", "not-offered"} {
		if d.chooseMenu(id, invalid) == nil {
			t.Fatalf("selected disabled, parent or absent item %s", invalid)
		}
	}
	h.layoutMu.Unlock()
	want := `{"opened":false}`
	switch action {
	case "closed", "reload", "timeout":
		finishDialog(t, h, id, action, &active)
	case "grid":
		finishDialog(t, h, id, "dismiss", &active)
	default:
		active = action != "revoked"
		selection := action
		if action == "dismiss" {
			selection = ""
			want = `{"opened":true,"selected_id":null}`
		} else {
			want = `{"opened":true,"selected_id":"` + action + `"}`
		}
		if action == "revoked" {
			selection = "easy"
		}
		h.layoutMu.Lock()
		if d.chooseMenu(id, selection) != nil || d.chooseMenu(id, "sound") == nil || d.decide(id, false) == nil {
			t.Fatal("choice lost or replaced")
		}
		h.layoutMu.Unlock()
	}
	synctest.Wait()
	if action == "closed" || action == "reload" || action == "revoked" {
		if h.lease.valid() || frame.hasReply() {
			t.Fatal("choice outlived its document")
		}
		return
	}
	if len(frame.packets) != 1 || frame.packets[0] != `[1,{"cmd":"OPEN_CONTEXT_MENU","data":`+want+`,"evt":null,"nonce":"one"}]` ||
		h.pending != nil || len(h.events) != 1 || (<-h.events).Type != "resume" {
		t.Fatalf("wrong menu response or frame lifecycle: %v", frame.packets)
	}
	h.bounds.Visible = true
	time.Sleep(time.Second - time.Nanosecond)
	refuseViewer(t, rpc, openMenu)
}
