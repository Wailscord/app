package app

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"testing"
	"testing/synctest"
)

func resourceMenuPacket(fields string) string {
	return menuPrefix + `{"x":0,"y":19.25,` + fields + `}}]`
}

func TestMainActivityResourceMenuArguments(t *testing.T) {
	active := true
	rpc, frame := reviewGuest(t, "", &active)
	for _, fields := range []string{
		`"type":"channel"`, `"type":"channel","id":"0"`, `"type":"user","id":1`, `"type":"user","id":"01"`,
		`"type":"message","id":"1"`, `"type":"message","id":"1","channel_id":"18446744073709551616"`,
		`"type":"message","channel_id":"1"`, `"type":"image"`, `"type":"image","url":"https://elsewhere.invalid/file"`,
		`"type":"image","url":"https://cdn.discordapp.com/image?access_token=secret"`,
		`"type":"image","url":"https://cdn.discordapp.com/image","id":"1"`,
		`"type":"user","id":"1","items":[` + menuLeaf + `]`, `"type":"channel","id":"1","channel_id":"2"`,
		`"type":"custom","id":"1","items":[` + menuLeaf + `]`, `"type":"user","id":"1","guild_id":"300"`,
	} {
		out, _ := rpc.handle(resourceMenuPacket(fields))
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4000 || frame.hidden || len(rpc.host.events) != 0 {
			t.Fatalf("unsafe resource target reached the UI: %s", fields)
		}
	}
}

func TestMainActivityResourceMenu(t *testing.T) {
	for _, tc := range []struct{ kind, fields, id, channel, url string }{
		{"user", `"id":"123"`, "123", "", ""},
		{"channel", `"id":"18446744073709551615"`, "18446744073709551615", "", ""},
		{"message", `"id":"2","channel_id":"3"`, "2", "3", ""},
		{"image", `"url":"` + momentSource + `"`, "", "", momentSource},
	} {
		for _, surface := range []int{appChannelSurface, voiceChannelSurface} {
			t.Run(tc.kind, func(t *testing.T) {
				synctest.Test(t, func(t *testing.T) {
					active := true
					rpc, frame := reviewGuest(t, "hidden", &active)
					h := rpc.host
					h.location.surface = surface
					packet := resourceMenuPacket(`"type":"` + tc.kind + `",` + tc.fields)
					refuseViewer(t, rpc, packet)
					h.bounds.Visible = true
					out, _ := rpc.handle(packet)
					synctest.Wait()
					if len(out) != 0 || !frame.hidden || frame.hasReply() || len(h.events) != 1 {
						t.Fatal("guest menu bypassed review")
					}
					e := <-h.events
					m := e.Menu
					if e.Type != "resourceMenu" || m == nil || m.Type != tc.kind || m.ID != tc.id || m.ChannelID != tc.channel || m.URL != tc.url ||
						*m.X != 0 || *m.Y != 19.25 || h.pending.chooseMenu(e.RequestID, "") == nil || h.pending.decide(e.RequestID, true) == nil {
						t.Fatal("resource menu mixed custom or approval authority")
					}
					opened := surface == appChannelSurface
					if opened {
						mountAndClose(t, h, frame, e.RequestID, "OPEN_CONTEXT_MENU", "open")
					} else {
						dismissViewer(t, h, e.RequestID)
					}
					synctest.Wait()
					assertDialogReply(t, frame.packets, "OPEN_CONTEXT_MENU", "opened", opened)
					if h.pending != nil || len(h.events) != 1 || (<-h.events).Type != "resume" {
						t.Fatal("guest not restored after release")
					}
				})
			})
		}
	}
}

func TestMainActivityResourceImageSave(t *testing.T) {
	for _, reason := range []string{"save", "cancel", "bad extension", "close", "revoked", "invalid image", "no mount"} {
		t.Run(reason, func(t *testing.T) {
			active := true
			rpc, _ := reviewGuest(t, "", &active)
			h := rpc.host
			u := activityMediaURL(momentSource)
			d := h.beginDecision(t.Context(), MainActivityEvent{Type: "resourceMenu", RequestID: "review", Menu: &MainActivityMenu{Type: "image", image: u}})
			if reason != "no mount" && d.mountViewer("review") != nil {
				t.Fatal("could not mount image menu")
			}
			dst := filepath.Join(t.TempDir(), "chosen.gif")
			if err := os.WriteFile(dst, []byte("old"), 0o600); err != nil {
				t.Fatal(err)
			}
			fetched, prompted := false, false
			fetch := func(_ context.Context, src *url.URL) (*http.Response, error) {
				if src.String() != momentSource || fetched || reason == "no mount" {
					t.Fatal("unexpected or repeated public image request")
				}
				fetched = true
				resp := momentResponse()
				if reason == "invalid image" {
					resp.StatusCode = 302
				}
				return resp, nil
			}
			prompt := func(name string) (string, error) {
				if name != "image.gif" || prompted {
					t.Fatalf("untrusted save name %q or repeated prompt", name)
				}
				prompted = true
				switch reason {
				case "cancel":
					return "", nil
				case "bad extension":
					return dst + ".html", nil
				case "revoked":
					active = false
				case "close":
					dismissViewer(t, h, "review")
				}
				return dst, nil
			}
			if _, err := h.saveMenuImage(t.Context(), "stale", fetch, prompt); err == nil || fetched {
				t.Fatal("stale request reached the CDN")
			}
			saved, err := h.saveMenuImage(t.Context(), "review", fetch, prompt)
			if (err == nil) != (reason == "save" || reason == "cancel") || saved != (reason == "save") || prompted != (reason != "invalid image" && reason != "no mount") {
				t.Fatalf("saved=%t prompted=%t error=%v", saved, prompted, err)
			}
			if _, err := h.saveMenuImage(t.Context(), "review", fetch, prompt); err == nil {
				t.Fatal("replayed save")
			}
			got, err := os.ReadFile(dst)
			if err != nil || saved && base64.StdEncoding.EncodeToString(got) != imageGIF || !saved && string(got) != "old" {
				t.Fatal("wrong image or replaced the original after refusal")
			}
			if _, err := os.Stat(dst + ".html"); !errors.Is(err, os.ErrNotExist) {
				t.Fatal("saved with the wrong extension")
			}
		})
	}
}
