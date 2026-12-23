package app

import (
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

func TestCommandShareRequest(t *testing.T) {
	const packet = `[1,{"cmd":"SHARE_INTERACTION","nonce":"n","args":{"command":"wordle","options":[{"name":"score","value":"4"}],` +
		`"preview_image":{"url":"https://cdn.discordapp.com/a.png","width":4,"height":3},"components":[{"type":1,"components":[{"type":2,"style":1,"label":"Play"}]}]}}]`
	for _, tt := range []struct {
		name, packet string
		app, code    int
	}{
		{"unlisted app", packet, 42, 4002},
		{"script URL", strings.Replace(packet, "https:", "javascript:", 1), 1247266306231898122, 4000},
		{"no command", strings.Replace(packet, "wordle", "", 1), 1247266306231898122, 4000},
		{"listed app", packet, 1247266306231898122, 0},
	} {
		t.Run(tt.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				active := true
				r, view := reviewGuest(t, "", &active)
				h := r.host
				h.app, h.account = mainActivityApplication{ID: snowflake.ID(tt.app), Name: "Orbit", Surfaces: []int{0}}, 1
				r.user.ID, r.scopes, r.expires = 1, []string{"identify"}, time.Now().Add(time.Minute)
				out, _ := r.handle(tt.packet)
				synctest.Wait()
				if tt.code != 0 {
					if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != tt.code || len(h.events) != 0 {
						t.Fatalf("reply = %v", out)
					}
					return
				}
				e := <-h.events
				if e.Type != "shareCommand" || e.Command.Name != "wordle" || e.Command.Options[0].Value != "4" || e.Command.Buttons[0] != "Play" {
					t.Fatalf("event = %+v", e)
				}
				if err := h.pending.decide(e.RequestID, true); err != nil {
					t.Fatal(err)
				}
				synctest.Wait()
				if len(view.packets) != 1 || !strings.Contains(view.packets[0], `"success":true`) {
					t.Fatalf("packets = %v", view.packets)
				}
			})
		})
	}
}
