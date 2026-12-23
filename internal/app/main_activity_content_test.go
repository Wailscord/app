package app

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
)

const (
	contentHead = `[1,{"cmd":"SHARE_CONTENT","nonce":"share","args":{`
	contentFile = `{"filename":"../clip.exe","content_type":"image/gif"}`
	contentLink = `"link":"https://example.org/share?room=7&team=2"`
	contentBase = `"content":"Next round? @everyone","preview_title":"Round 3","preview_subtitle":"Final"`
	contentEnd  = `}}]`
)

func TestMainActivityContentFiles(t *testing.T) {
	var files []rest.MultipartFile
	for _, tc := range []struct{ name, raw, expected string }{
		{"../clip.exe", imageGIF, "clip.gif"}, {"clip-2", "data:image/gif;base64," + imageGIF, "clip-2.gif"},
		{"clip.png", " \n" + strings.TrimRight(imageGIF, "="), "clip-3.gif"}, {"...", imageGIF, "attachment.gif"},
		{strings.Repeat("q", 64), imageGIF, strings.Repeat("q", 48) + ".gif"},
	} {
		file, ok := decodeActivityFile(tc.name, "image/gif", tc.raw, files)
		if !ok || file.Filename != tc.expected || file.ContentType != "image/gif" || base64.StdEncoding.EncodeToString(file.Data) != imageGIF {
			t.Fatalf("changed bytes or unsafe name %q for %q", file.Filename, tc.name)
		}
		files = append(files, file)
	}
	for _, tc := range []struct{ name, mime, raw string }{
		{"x", "image/png", imageGIF}, {"x", "video/mp4", imageGIF}, {"x", "text/html", imageGIF},
		{"x", "image/gif", "data:image/gif," + imageGIF}, {"x", "image/gif", "not-base64"}, {"x", "image/gif", "R0lGODlh"},
		{"x", "image/gif", ""}, {"x", "image/gif", strings.Repeat("A", 14_000_001)}, {"x\n", "image/gif", imageGIF},
		{strings.Repeat("𐐀", 33), "image/gif", imageGIF},
	} {
		if _, ok := decodeActivityFile(tc.name, tc.mime, tc.raw, nil); ok {
			t.Errorf("accepted malformed %s file %q", tc.mime, tc.name)
		}
	}
	for mime, header := range map[string]string{"video/mp4": "\x00\x00\x00\x18ftypisom\x00\x00\x00\x00mp41mp42", "video/webm": "\x1a\x45\xdf\xa3\x9f\x42\x82\x84webm"} {
		file, ok := decodeActivityFile("movie.txt", mime, base64.StdEncoding.EncodeToString([]byte(header)), nil)
		if !ok || file.Filename != "movie."+mime[6:] || string(file.Data) != header {
			t.Errorf("wrong %s signature or extension", mime)
		}
	}
}

func TestMainActivityContentManifest(t *testing.T) {
	active := true
	r, _ := reviewGuest(t, "", &active)
	h := r.host
	h.app = mainActivityApplication{ID: 42, Name: "Orbit", Surfaces: []int{1}}
	h.session, h.account = channelActivityRPC(t).host.session, 1
	if err := h.session.State().Apply("READY", json.RawMessage(`{"user":{"id":"1"},"session_id":"here"}`)); err != nil {
		t.Fatal(err)
	}
	for _, fields := range []string{
		`"message":"not content"`, `"content":""`, `"content":"` + strings.Repeat("𐐀", 501) + `"`,
		contentBase + `,"channel_id":"1"`, contentBase + `,"preview_title":"duplicate"`, contentBase + `,"content":"changed"`,
		contentBase + `,"attachments":[` + contentFile + `]`, contentBase + `,"image_url":"https://untrusted.invalid/bad.gif"`,
		contentBase + `,"link":"file:///path"`, contentBase + `,"link":"https://user@other.example/x"`,
		contentBase + `,"link":"https://example.org/?discord_proxy_ticket=secret"`, contentBase + `,"link_id":"1-123&referrer_id=99"`,
	} {
		out, _ := r.handle(contentHead + fields + contentEnd)
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != 4000 || h.pending != nil {
			t.Fatal("unsafe manifest reached share picker")
		}
	}
	for _, count := range []int{1, 10, 11} {
		media := strings.TrimSuffix(strings.Repeat(contentFile+",", count), ",")
		for _, image := range []string{"", `,"image_url":"` + momentSource + `"`} {
			files := make([]string, count)
			for i := range files {
				files[i] = imageGIF
			}
			args := `{` + contentBase + `,"attachments":[` + media + `]` + image + `}`
			_, out, ok := h.contentPreview(mainActivityCommand{Args: json.RawMessage(args), files: files})
			if ok != (count <= 10 && image == "") || ok && len(out) != count {
				t.Fatalf("wrong attachment policy for count %d, image %t", count, image != "")
			}
		}
	}
	e, files, ok := h.contentPreview(mainActivityCommand{Args: json.RawMessage(`{` + contentBase + `,"image_url":"` + momentSource + `","custom_id":"room/17 &x+~*","link_id":"1-123"}`)})
	if !ok || len(files) != 0 || e.URL != shareURL || e.Content.CustomLink || e.Content.ImageURL != momentSource || e.Message != momentSource+"\nNext round? @everyone" {
		t.Fatal("combined the clipboard link with the outgoing message or lost the CDN reference")
	}
}

func TestMainActivityContentShare(t *testing.T) {
	for _, reason := range []string{"hidden", "legacy", "voice", "copy", "cancel", "untrusted", "timeout", "serve", "revoke", "mismatch", "replaced"} {
		t.Run(reason, func(t *testing.T) {
			session := channelActivityRPC(t).host.session
			if err := session.State().Apply("READY", json.RawMessage(`{"user":{"id":"1"},"session_id":"here","guilds":[{"id":"10","owner_id":"1","channels":[{"id":"21","type":0},{"id":"22","type":0}]}]}`)); err != nil {
				t.Fatal(err)
			}
			synctest.Test(t, func(t *testing.T) {
				active := true
				r, view := reviewGuest(t, reason, &active)
				h := r.host
				h.session, h.account, h.sessionID = session, 1, "here"
				h.app = mainActivityApplication{ID: 42, Name: "Orbit", Surfaces: []int{1, 2}}
				if reason == "voice" {
					h.location.surface = voiceChannelSurface
				}
				requests := installContentTransport(t, h, &active, reason)
				packet := contentHead + contentBase + "," + contentLink + `,"attachments":[` + contentFile + "," + contentFile + "]" + contentEnd
				h.staged.Store(&activityContentInput{packet: packet, files: []string{imageGIF, imageGIF}})
				out, _ := r.handle("share")
				synctest.Wait()
				if h.staged.Load() != nil {
					t.Fatal("retained staged guest data")
				}
				if reason == "hidden" || reason == "legacy" || reason == "untrusted" {
					if len(out) != 1 || view.hidden || len(h.events) != 0 || (*requests != 0) != (reason == "untrusted") {
						t.Fatal("unexpected lookup or review")
					}
					data := out[0][1].(map[string]any)["data"]
					if reason == "hidden" && data.(map[string]bool)["success"] || reason == "legacy" && data.(mainActivityError).Code != 4006 || reason == "untrusted" && data.(mainActivityError).Code != 4000 {
						t.Fatal("incorrect denial")
					}
					return
				}
				if len(out) != 0 || !view.hidden || view.hasReply() || len(h.events) != 1 || *requests != 1 {
					t.Fatal("unexpected send or acknowledgment before review")
				}
				e := <-h.events
				if e.Type != "shareContent" || e.Message != "Next round? @everyone" || e.Content.Title != "Round 3" || e.Content.Subtitle != "Final" ||
					!e.Content.CustomLink || e.URL != "https://example.org/share?room=7&team=2" || len(e.Content.Attachments) != 2 || e.Content.Attachments[1].Name != "clip-2.gif" {
					t.Fatal("wrong trusted preview")
				}
				if again, _ := r.handle(packet); len(again) != 1 || again[0][1].(map[string]any)["data"].(map[string]bool)["success"] || *requests != 1 {
					t.Fatal("overlapping share accepted")
				}
				finishActivityContent(t, h, e.RequestID, reason)
				synctest.Wait()
				if h.pending != nil {
					t.Fatal("review not released")
				}
				if _, err := h.previewAttachment(t.Context(), e.RequestID, 0); err == nil {
					t.Fatal("stale attachment visible")
				}
				if reason == "replaced" || reason == "revoke" {
					if view.hasReply() || reason == "revoke" && *requests != 2 {
						t.Fatal("delivery continued or reached a replacement frame")
					}
					return
				}
				sent, copied := reason == "serve", reason == "copy"
				want := fmt.Sprintf(`[1,{"cmd":"SHARE_CONTENT","data":{"didCopyLink":%t,"didSendMessage":%t,"success":%t},"evt":null,"nonce":"share"}]`, copied, sent, copied || sent)
				if len(view.packets) != 1 || view.packets[0] != want || (sent || reason == "mismatch") != (*requests == 4) {
					t.Fatal("recipient, note or unconfirmed outcome reported to the app")
				}
			})
		})
	}
}

func finishActivityContent(t *testing.T, h *mainActivityHost, id, reason string) {
	t.Helper()
	if _, err := h.previewAttachment(t.Context(), "stale", 0); err == nil {
		t.Fatal("preview escaped its request")
	}
	for _, i := range []int{-1, 0, 1, 2} {
		raw, err := h.previewAttachment(t.Context(), id, i)
		if (err == nil) != (i == 0 || i == 1) || err == nil && raw != "data:image/gif;base64,"+imageGIF {
			t.Fatalf("preview index %d did not match pinned bytes", i)
		}
	}
	audience := state.GameInviteAudience{GuildID: 10}
	switch reason {
	case "replaced":
		h.receive(2, "loaded")
		return
	case "timeout":
		time.Sleep(5 * time.Minute)
		return
	case "serve", "mismatch", "revoke":
		if h.sendShare(t.Context(), id, 21, audience, strings.Repeat("x", 2000)) == nil || h.sendShare(t.Context(), id, 21, audience, "a\u202eb") == nil {
			t.Fatal("unreviewable note accepted")
		}
		if err := h.sendShare(t.Context(), id, 21, audience, "My note"); (err == nil) != (reason == "serve") {
			t.Fatalf("unexpected result %v", err)
		}
		if reason == "revoke" {
			h.lease.revoke()
			return
		}
		if h.sendShare(t.Context(), id, 21, audience, "My note") == nil || h.sendShare(t.Context(), id, 22, audience, "Different note") == nil {
			t.Fatal("replay or replacement note")
		}
	}
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	if err := h.pending.decide(id, reason == "copy"); err != nil {
		t.Fatal(err)
	}
}

func installContentTransport(t *testing.T, h *mainActivityHost, active *bool, reason string) *int {
	t.Helper()
	requests, uploads := 0, 0
	transport := momentTransport{}
	transport.imageTransport = func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		requests++
		if requests == 1 {
			if req.Method != "GET" || req.Path != "/applications/42/trusted-links/check?url=https%3A%2F%2Fexample.org%2Fshare%3Froom%3D7%26team%3D2" {
				t.Fatal("did not check the exact app URL")
			}
			return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"trusted":%t}`, reason != "untrusted")}, nil
		}
		if req.Method != "POST" || !strings.HasPrefix(req.Path, "/channels/21/") {
			t.Fatal("wrong delivery target")
		}
		if strings.HasSuffix(req.Path, "/attachments") {
			var body struct{ Files []rest.UploadFile }
			if json.NewDecoder(req.Body).Decode(&body) != nil || len(body.Files) != 1 || uploads != requests-2 || uploads >= 2 ||
				body.Files[0].Filename != []string{"clip.gif", "clip-2.gif"}[uploads] {
				t.Fatal("wrong upload order or name")
			}
			return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"attachments":[{"upload_url":"https://uploads.discordapp.net/%d","upload_filename":"key/%s"}]}`, uploads, body.Files[0].Filename)}, nil
		}
		var body struct {
			Content     string
			Nonce       string
			Attachments []rest.Attachment
			Allowed     *rest.AllowedMentions `json:"allowed_mentions"`
		}
		if requests != 4 || uploads != 2 || req.Path != "/channels/21/messages" || json.NewDecoder(req.Body).Decode(&body) != nil ||
			body.Content != "Next round? @everyone\nMy note" || body.Allowed == nil || body.Allowed.Parse == nil || len(body.Allowed.Parse) != 0 ||
			len(body.Attachments) != 2 || body.Attachments[0].ID != "0" || body.Attachments[1].ID != "1" || body.Attachments[1].UploadedFilename != "key/clip-2.gif" {
			t.Fatal("changed message, missing upload or unsafe mentions")
		}
		filename := "clip-2.gif"
		if reason == "mismatch" {
			filename = "wrong.gif"
		}
		return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"id":"55","channel_id":"21","author":{"id":"1"},"nonce":%q,"attachments":[{"id":"56","filename":"clip.gif"},{"id":"57","filename":%q}]}`, body.Nonce, filename)}, nil
	}
	transport.put = func(_ context.Context, raw string, data []byte) error {
		if raw != fmt.Sprintf("https://uploads.discordapp.net/%d", uploads) || base64.StdEncoding.EncodeToString(data) != imageGIF {
			t.Fatal("attachment changed after review")
		}
		uploads++
		if reason == "revoke" {
			*active = false
		}
		return nil
	}
	h.rest = rest.New(transport)
	b := &bus.Bus{}
	t.Cleanup(b.Subscribe(rest.TraceTopic, func(bus.Event) { t.Error("private share leaked to tracing") }))
	h.rest.SetBus(b)
	return &requests
}
