package app

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"mime"
	"mime/multipart"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

const (
	imagePacket = `[1,{"cmd":"INITIATE_IMAGE_UPLOAD","nonce":"image","args":{}}]`
	imageGIF    = "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="
	imageResult = `{"attachment":{"id":"7","url":"https://cdn.discordapp.com/attachments/42/image.gif?ex=test","private":"hidden"},"owner":"private"}`
)

func TestMainActivityImageFile(t *testing.T) {
	for _, format := range []string{"jpeg", "png", "gif"} {
		var buf bytes.Buffer
		im := image.NewRGBA(image.Rect(0, 0, 2, 1))
		var err error
		switch format {
		case "jpeg":
			err = jpeg.Encode(&buf, im, nil)
		case "png":
			err = png.Encode(&buf, im)
		case "gif":
			err = gif.Encode(&buf, im, nil)
		}
		if err != nil {
			t.Fatal(err)
		}
		file, err := selectedActivityImage(base64.StdEncoding.EncodeToString(buf.Bytes()))
		if err != nil || file.Filename != "image."+format || file.ContentType != "image/"+format || !bytes.Equal(file.Data, buf.Bytes()) {
			t.Errorf("unexpected %s attachment: %v", format, err)
		}
	}
	for i, bad := range []string{"", "/local/path", "not an image", "R0lGODlh", "PHN2Zy8+", strings.Repeat("A", base64.StdEncoding.EncodedLen(activityImageLimit)+1)} {
		if _, err := selectedActivityImage(bad); err == nil {
			t.Errorf("accepted invalid selection %d", i)
		}
	}
}

func TestMainActivityImageURL(t *testing.T) {
	for _, dest := range []string{"https://cdn.discordapp.com", "http://cdn.discordapp.com/image", "https://cdn.discordapp.com:3000/image",
		"https://other.invalid/image", "https://user:pass@media.discordapp.net/image", "https://media.discordapp.net/x?access_token=secret",
		"https://cdn.discordapp.com/image#private", "https://cdn.discordapp.com/image?discord_proxy_ticket=secret"} {
		if uploadedActivityURL([]byte(`{"attachment":{"url":"`+dest+`"}}`)) != "" {
			t.Errorf("accepted %s", dest)
		}
	}
	const target = "https://media.discordapp.net/attachments/42/image.gif?ex=42&is=9&hm=secret"
	if got := uploadedActivityURL([]byte(`{"attachment":{"url":"` + target + `"}}`)); got != target {
		t.Fatal("signed attachment URL changed")
	}
}

type imageTransport func(context.Context, *httpx.Request) (*httpx.Response, error)

func (f imageTransport) Do(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
	return f(ctx, req)
}

func TestMainActivityImageReview(t *testing.T) {
	for _, reason := range []string{"anonymous", "arguments", "event", "hidden", "cancel", "expired", "reload", "closed", "invalid", "contextless", "channel", "bad response", "revoked", "cancel in flight", "caller canceled"} {
		t.Run(reason, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) { checkImageReview(t, reason) })
		})
	}
}

func checkImageReview(t *testing.T, reason string) {
	t.Helper()
	active := true
	r, view := reviewGuest(t, reason, &active)
	h := r.host
	h.app, h.account = mainActivityApplication{ID: 42, Name: "Orbit", Surfaces: []int{0, 1}}, 1
	r.user.ID, r.scopes, r.expires = 1, []string{"identify"}, time.Now().Add(time.Minute)
	packet, denial := imagePacket, 0
	switch reason {
	case "anonymous":
		r.scopes, denial = nil, 4009
	case "arguments":
		packet, denial = strings.Replace(packet, `{}`, `{"url":"https://external.invalid/"}`, 1), 4000
	case "event":
		packet, denial = strings.Replace(packet, `"args":{}`, `"evt":"READY"`, 1), 4000
	case "hidden":
		denial = 4002
	case "contextless":
		h.location = mainActivityLocation{}
	}
	out, _ := r.handle(packet)
	synctest.Wait()
	if denial != 0 {
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != denial || len(h.events) != 0 {
			t.Fatalf("unexpected response to denied request: %v", out)
		}
		return
	}
	if len(out) != 0 || !view.hidden || len(h.events) != 1 || view.hasReply() {
		t.Fatal("image request didn't wait for trusted review")
	}
	e := <-h.events
	if e.Type != "imageUpload" || e.RequestID == "" || e.URL != "" || h.pending.decide(e.RequestID, true) == nil || h.uploadImage(t.Context(), "wrong", imageGIF) == nil {
		t.Fatal("an unrelated or fileless decision was accepted")
	}
	if next, _ := r.handle(imagePacket); len(next) != 1 || next[0][1].(map[string]any)["data"].(mainActivityError).Code != 4002 {
		t.Fatal("an overlapping upload replaced the reviewed selection")
	}
	completeImageReview(t, h, e.RequestID, reason, &active)
	synctest.Wait()
	if h.pending != nil || h.uploadImage(t.Context(), e.RequestID, imageGIF) == nil {
		t.Fatal("completed request reusable")
	}
	if reason == "reload" || reason == "closed" || reason == "revoked" {
		if view.hasReply() || h.lease.valid() {
			t.Fatal("reply survived document replacement")
		}
		return
	}
	if len(view.packets) != 1 || len(h.events) != 1 || (<-h.events).Type != "resume" {
		t.Fatal("missing reply or frame restore")
	}
	want := `[1,{"cmd":"INITIATE_IMAGE_UPLOAD","data":{"code":1000,"message":"Image upload canceled or unavailable."},"evt":"ERROR","nonce":"image"}]`
	if reason == "contextless" || reason == "channel" {
		want = `[1,{"cmd":"INITIATE_IMAGE_UPLOAD","data":{"image_url":"https://cdn.discordapp.com/attachments/42/image.gif?ex=test"},"evt":null,"nonce":"image"}]`
	}
	if view.packets[0] != want {
		t.Errorf("unexpected SDK reply: %s", view.packets[0])
	}
}

func completeImageReview(t *testing.T, h *mainActivityHost, id, reason string, active *bool) {
	t.Helper()
	switch reason {
	case "expired":
		time.Sleep(time.Minute)
		return
	case "cancel":
		if err := h.pending.decide(id, false); err != nil {
			t.Fatal(err)
		}
		return
	case "closed":
		h.receive(1, `[2,{"code":1000}]`)
		return
	case "reload":
		h.receive(2, "loaded")
		return
	case "invalid":
		if h.uploadImage(t.Context(), id, "invalid") == nil {
			t.Fatal("invalid file accepted")
		}
		return
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	calls := 0
	h.rest = rest.New(imageTransport(func(call context.Context, req *httpx.Request) (*httpx.Response, error) {
		calls++
		path := "/applications/42/attachment?channel_id=20"
		if reason == "contextless" {
			path = "/applications/42/attachment"
		}
		if req.Method != "POST" || req.Path != path {
			t.Fatalf("upload destination %s %s", req.Method, req.Path)
		}
		_, params, err := mime.ParseMediaType(req.ContentType)
		if err != nil {
			t.Fatal(err)
		}
		part, err := multipart.NewReader(req.Body, params["boundary"]).NextPart()
		if err != nil || part.FormName() != "file" || part.FileName() != "image.gif" {
			t.Fatal("unexpected file form")
		}
		data, err := io.ReadAll(part)
		if err != nil || base64.StdEncoding.EncodeToString(data) != imageGIF || h.uploadImage(ctx, id, imageGIF) == nil {
			t.Fatal("selection changed or repeated")
		}
		switch reason {
		case "revoked":
			*active = false
		case "cancel in flight":
			h.layoutMu.Lock()
			err := h.pending.decide(id, false)
			h.layoutMu.Unlock()
			if err != nil {
				t.Fatal(err)
			}
			<-call.Done()
		case "caller canceled":
			cancel()
			<-call.Done()
		case "bad response":
			return &httpx.Response{Status: 200, Body: []byte(`{"attachment":{"url":"https://private.invalid/image.gif"}}`)}, nil
		}
		return &httpx.Response{Status: 200, Body: []byte(imageResult)}, nil
	}))
	b := &bus.Bus{}
	t.Cleanup(b.Subscribe(rest.TraceTopic, func(bus.Event) { t.Error("image request was traced") }))
	h.rest.SetBus(b)
	err := h.uploadImage(ctx, id, imageGIF)
	if calls != 1 || (err == nil) != (reason == "channel" || reason == "contextless") {
		t.Fatalf("unexpected upload outcome: calls=%d err=%v", calls, err)
	}
}
