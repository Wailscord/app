package app

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	momentSource = "https://media.discordapp.net/attachments/42/7/secret.gif?ex=3&is=9&hm=secret"
	momentPacket = `[1,{"cmd":"OPEN_SHARE_MOMENT_DIALOG","nonce":"share","args":{"mediaUrl":"` + momentSource + `"}}]`
	momentReply  = `[1,{"cmd":"OPEN_SHARE_MOMENT_DIALOG","data":null,"evt":null,"nonce":"share"}]`
)

func TestMainActivityMomentURL(t *testing.T) {
	for _, raw := range []string{"http://cdn.discordapp.com/image", "https://cdn.discordapp.com.evil.invalid/image", "https://cdn.discordapp.com:443/image",
		"https://user@media.discordapp.net/image", "https://media.discordapp.net/image#fragment", "https://cdn.discordapp.com/a%2fb",
		"https://media.discordapp.net/a/%2e%2e/image", "https://media.discordapp.net/image?discord_proxy_ticket=secret",
		"https://cdn.discordapp.com/image?%61ccess_token=secret", "https://cdn.discordapp.com/" + strings.Repeat("a", 1024)} {
		if activityMomentURL(mainActivityCommand{Args: fmt.Appendf(nil, `{"mediaUrl":%q}`, raw)}) != nil {
			t.Errorf("unexpected authority for %q", raw)
		}
	}
	for _, extra := range []string{`"channel_id":"123"`, `"message":"ping"`, `"mediaUrl":"` + momentSource + `"`} {
		if activityMomentURL(mainActivityCommand{Args: json.RawMessage(`{"mediaUrl":"` + momentSource + `",` + extra + `}`)}) != nil {
			t.Error("guest supplied a second argument")
		}
	}
	if got := activityMomentCaption("Orbit**[Play](url)"); got != `Shared from **Orbit\*\*\[Play\](url)**` {
		t.Fatalf("app could escape attribution: %s", got)
	}
}

func momentResponse() *http.Response {
	body, _ := base64.StdEncoding.DecodeString(imageGIF)
	return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(body)), ContentLength: int64(len(body)), Header: http.Header{}}
}

func TestMainActivityMomentMedia(t *testing.T) {
	for _, reason := range []string{"redirect", "partial", "wrong size", "oversized", "not an image", "pixel limit"} {
		resp := momentResponse()
		switch reason {
		case "redirect":
			resp.StatusCode = 302
			resp.Header.Set("Location", "https://elsewhere.invalid/")
		case "partial":
			resp.Header.Set("Content-Range", "bytes 0-33/45")
		case "wrong size":
			resp.ContentLength++
		case "oversized":
			resp.ContentLength = activityImageLimit + 1
		case "not an image":
			resp.ContentLength = -1
			resp.Body = io.NopCloser(strings.NewReader("<svg/>"))
		case "pixel limit":
			body, _ := base64.StdEncoding.DecodeString(imageGIF)
			copy(body[6:10], []byte{255, 255, 255, 255})
			resp.Body = io.NopCloser(bytes.NewReader(body))
		}
		if _, err := readActivityMoment(resp); err == nil {
			t.Errorf("accepted %s", reason)
		}
	}
}

func TestMainActivityMoment(t *testing.T) {
	for _, reason := range []string{"anonymous", "not embedded", "hidden", "bad arguments", "cancel", "dismiss downloading", "expired", "closed", "sent", "limit", "mismatch", "permission lost", "roster changed", "revoked"} {
		t.Run(reason, func(t *testing.T) {
			session := channelActivityRPC(t).host.session
			if err := session.State().Apply("READY", json.RawMessage(`{"user":{"id":"1"},"session_id":"here","guilds":[{"id":"10","owner_id":"9",
				"roles":[{"id":"10","permissions":"35840"}],"members":[{"user_id":"1"}],"channels":[{"id":"21","type":0},{"id":"22","type":0},
				{"id":"23","type":0},{"id":"24","type":0},{"id":"25","type":0},{"id":"26","type":0},{"id":"27","type":0},{"id":"28","type":0},
				{"id":"29","type":0},{"id":"30","type":0},{"id":"31","type":0},{"id":"32","type":0,"permission_overwrites":[{"id":"1","type":1,"deny":"32768"}]}]}],
				"private_channels":[{"id":"201","type":3,"recipients":[{"id":"2"},{"id":"3"}]}]}`)); err != nil {
				t.Fatal(err)
			}
			synctest.Test(t, func(t *testing.T) {
				active := true
				r, view := reviewGuest(t, reason, &active)
				r.host.session, r.host.account, r.host.sessionID = session, 1, "here"
				r.host.app = mainActivityApplication{ID: 42, Name: "Orbit", Surfaces: []int{1}}
				r.user.ID, r.scopes, r.expires = 1, []string{"identify"}, time.Now().Add(time.Minute)
				checkMoment(t, r, view, &active, reason)
			})
		})
	}
}

func checkMoment(t *testing.T, r *mainActivityRPC, view *dialogFrame, active *bool, reason string) {
	h := r.host
	packet, denial := momentPacket, 0
	switch reason {
	case "anonymous":
		r.scopes, denial = nil, 4009
	case "not embedded":
		h.app.Surfaces, denial = nil, 4002
	case "hidden":
		denial = 4002
	case "bad arguments":
		packet, denial = strings.Replace(packet, "mediaUrl", "mediaURL", 1), 4000
	}
	out, _ := r.handle(packet)
	synctest.Wait()
	if denial != 0 {
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != denial || len(h.events) != 0 {
			t.Fatal("ineligible frame could review a moment")
		}
		return
	}
	if len(out) != 0 || !view.hidden || len(h.events) != 1 || view.hasReply() {
		t.Fatal("did not wait for trusted review")
	}
	e := <-h.events
	if e.Type != "shareMoment" || e.Message != "Shared from **Orbit**" || e.URL != "" || e.RequestID == "" || h.pending.decide(e.RequestID, true) == nil {
		t.Fatal("unsafe preview or generic approval")
	}
	limited := func() {
		if next, _ := r.handle(momentPacket); len(next) != 1 || next[0][1].(map[string]any)["data"].(mainActivityError).Code != 5011 {
			t.Fatal("overlapping or too frequent moment")
		}
	}
	limited()
	finishMoment(t, h, active, e.RequestID, reason)
	synctest.Wait()
	if h.pending != nil || h.sendShare(t.Context(), e.RequestID, 21, state.GameInviteAudience{GuildID: 10}, "") == nil {
		t.Fatal("moment usable after close")
	}
	if reason == "revoked" || reason == "closed" {
		if view.hasReply() || h.lease.valid() {
			t.Fatal("replacement frame received a reply")
		}
		return
	}
	if len(view.packets) != 1 || view.packets[0] != momentReply || len(h.events) != 1 || (<-h.events).Type != "resume" {
		t.Fatalf("unexpected result or recipient leak: %v", view.packets)
	}
	if reason == "cancel" {
		h.bounds.Visible = true
		time.Sleep(time.Second - time.Millisecond)
		limited()
		time.Sleep(time.Millisecond)
		if next, _ := r.handle(momentPacket); len(next) != 0 {
			t.Fatal("moment still blocked after cooldown")
		}
		h.receive(1, `[2,{"code":1000}]`)
		synctest.Wait()
	}
}

func finishMoment(t *testing.T, h *mainActivityHost, active *bool, id, reason string) {
	dismiss := func() {
		h.layoutMu.Lock()
		defer h.layoutMu.Unlock()
		if err := h.pending.decide(id, false); err != nil {
			t.Fatal(err)
		}
	}
	audience := state.GameInviteAudience{GuildID: 10}
	if h.sendShare(t.Context(), id, 21, audience, "") == nil {
		t.Fatal("sent without preview")
	}
	fetches := 0
	fetch := func(ctx context.Context, u *url.URL) (*http.Response, error) {
		fetches++
		if u.String() != momentSource {
			t.Fatal("signed CDN URL changed")
		}
		if reason == "dismiss downloading" {
			dismiss()
			if ctx.Err() == nil {
				t.Fatal("dismissal did not cancel download")
			}
		}
		return momentResponse(), nil
	}
	if _, err := h.previewMoment(t.Context(), "wrong", fetch); err == nil || fetches != 0 {
		t.Fatal("download without matching review")
	}
	data, err := h.previewMoment(t.Context(), id, fetch)
	if reason == "dismiss downloading" {
		if data != "" || err == nil {
			t.Fatal("late response survived dismissal")
		}
		return
	}
	if err != nil || data != "data:image/gif;base64,"+imageGIF {
		t.Fatalf("incorrect preview: %v", err)
	}
	if _, err := h.previewMoment(t.Context(), id, fetch); err == nil || fetches != 1 {
		t.Fatal("reviewed image was replaceable")
	}
	switch reason {
	case "expired":
		time.Sleep(time.Minute)
		return
	case "closed":
		h.receive(1, `[2,{"code":1000}]`)
		return
	case "cancel":
		time.Sleep(2 * time.Second)
		dismiss()
		return
	}
	deliverMoment(t, h, active, id, reason)
	if reason != "revoked" {
		dismiss()
	}
}

type momentTransport struct {
	imageTransport
	put func(context.Context, string, []byte) error
}

func (m momentTransport) PutActivityMoment(ctx context.Context, raw string, data []byte) error {
	return m.put(ctx, raw, data)
}

func deliverMoment(t *testing.T, h *mainActivityHost, active *bool, id, reason string) {
	var slots, uploads, posts int
	channel := snowflake.ID(21)
	audience := state.GameInviteAudience{GuildID: 10}
	if reason == "roster changed" {
		channel, audience = 201, state.GameInviteAudience{Type: 3, RecipientIDs: []snowflake.ID{2, 3}}
	}
	transport := momentTransport{}
	transport.imageTransport = func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		if req.Method != "POST" || !strings.HasPrefix(req.Path, "/channels/"+channel.String()+"/") {
			t.Fatal("wrong destination")
		}
		if strings.HasSuffix(req.Path, "/attachments") {
			slots++
			var body struct{ Files []rest.UploadFile }
			if json.NewDecoder(req.Body).Decode(&body) != nil || len(body.Files) != 1 || body.Files[0].Filename != "image.gif" || body.Files[0].OriginalContentType != "image/gif" {
				t.Fatal("wrong upload slot request")
			}
			if reason == "permission lost" {
				if err := h.session.State().Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"21","guild_id":"10","type":0,"permission_overwrites":[{"type":1,"id":"1","deny":"32768"}]}`)); err != nil {
					t.Fatal(err)
				}
			}
			return &httpx.Response{Status: 200, Body: []byte(`{"attachments":[{"id":0,"upload_url":"https://uploads.discordapp.net/signed","upload_filename":"key/image.gif"}]}`)}, nil
		}
		posts++
		return confirmMoment(t, req, channel, reason), nil
	}
	transport.put = func(_ context.Context, raw string, data []byte) error {
		uploads++
		if raw != "https://uploads.discordapp.net/signed" || base64.StdEncoding.EncodeToString(data) != imageGIF {
			t.Fatal("sent different bytes or used wrong slot")
		}
		if reason == "revoked" {
			*active = false
		}
		if reason == "roster changed" {
			if err := h.session.State().Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"201","type":3,"recipients":[{"id":"2"},{"id":"4"}]}`)); err != nil {
				t.Fatal(err)
			}
		}
		return nil
	}
	h.rest = rest.New(transport)
	b := &bus.Bus{}
	t.Cleanup(b.Subscribe(rest.TraceTopic, func(bus.Event) { t.Error("private moment leaked to tracing") }))
	h.rest.SetBus(b)
	if h.sendShare(t.Context(), id, 32, state.GameInviteAudience{GuildID: 10}, "") == nil || slots != 0 {
		t.Fatal("opened slot without attach permission")
	}
	send := func() error { return h.sendShare(t.Context(), id, channel, audience, "") }
	if reason == "limit" {
		for ; channel <= 31; channel++ {
			if err := send(); (err != nil) != (channel == 31) {
				t.Fatalf("wrong limit for %s: %v", channel, err)
			}
		}
	} else {
		if err := send(); (err == nil) != (reason == "sent") {
			t.Fatalf("unexpected delivery: %v", err)
		}
		if reason != "revoked" && send() == nil {
			t.Fatal("duplicate recipient accepted")
		}
	}
	want := map[string][3]int{"limit": {10, 10, 10}, "sent": {1, 1, 1}, "mismatch": {1, 1, 1}, "permission lost": {1, 0, 0}, "roster changed": {1, 1, 0}, "revoked": {1, 1, 0}}
	if got := [3]int{slots, uploads, posts}; got != want[reason] {
		t.Fatalf("slots, uploads, messages = %v", got)
	}
}

func confirmMoment(t *testing.T, req *httpx.Request, channel snowflake.ID, reason string) *httpx.Response {
	var body struct {
		Content     string
		Nonce       string
		Attachments []rest.Attachment
		Allowed     *rest.AllowedMentions `json:"allowed_mentions"`
	}
	if !strings.HasSuffix(req.Path, "/messages") || json.NewDecoder(req.Body).Decode(&body) != nil || body.Content != "Shared from **Orbit**" ||
		body.Nonce == "" || body.Allowed == nil || body.Allowed.Parse == nil || len(body.Allowed.Parse) != 0 || len(body.Attachments) != 1 ||
		body.Attachments[0].UploadedFilename != "key/image.gif" || body.Attachments[0].Filename != "image.gif" {
		t.Fatal("incorrect caption, mention policy or attachment")
	}
	attachment := `{"id":"66","filename":"image.gif"}`
	if reason == "mismatch" {
		attachment = `{"id":"67","filename":"wrong.gif"}`
	}
	return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"id":"55","channel_id":"%d","author":{"id":"1"},"nonce":%q,"attachments":[%s]}`, channel, body.Nonce, attachment)}
}
