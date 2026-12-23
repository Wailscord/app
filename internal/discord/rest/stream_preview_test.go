package rest

import (
	"bytes"
	"encoding/base64"
	"errors"
	"image"
	"image/jpeg"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
)

func TestStreamPreviewPrivateRoute(t *testing.T) {
	f := &fakeDoer{}
	client := New(f)
	for _, route := range []string{
		"/streams/call:20:1/preview", "/streams/guild:3:4:1/preview/?x=1", "/streams/call:20:1/%70review",
		"/streams//call:20:1/../call:20:1/preview#fragment", "/streams%2fcall:20:1%2fpreview",
	} {
		if _, err := client.Do(t.Context(), "POST", route, nil, nil); err == nil {
			t.Errorf("generic request accepted private upload %s", route)
		}
	}
	if _, err := client.Do(t.Context(), "GET", "/streams/guild:3:4:2/preview", nil, nil); err != nil || len(f.reqs) != 1 {
		t.Fatal("fetching a preview must remain independent of publication")
	}
}

func TestStreamPreviewPrivateFailure(t *testing.T) {
	f := &fakeDoer{resps: []func() (*httpx.Response, error){func() (*httpx.Response, error) {
		return nil, errors.New("private image rejected")
	}}}
	client := New(f)
	b := &bus.Bus{}
	client.SetBus(b)
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("published a private thumbnail trace") })()
	picture := func(w, h int) string {
		var data bytes.Buffer
		if err := jpeg.Encode(&data, image.NewGray(image.Rect(0, 0, w, h)), nil); err != nil {
			t.Fatal(err)
		}
		return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(data.Bytes())
	}
	for _, frame := range []string{"data:image/png;base64,ABCD", "data:image/jpeg;base64,ABCD", picture(513, 288), picture(512, 289)} {
		if err := client.PublishStreamPreview(t.Context(), "call:20:1", frame); err == nil || len(f.reqs) != 0 {
			t.Fatal("invalid or oversized preview reached HTTP")
		}
	}
	err := client.PublishStreamPreview(t.Context(), "call:20:1", picture(512, 288))
	if err == nil || strings.Contains(err.Error(), "private") || len(f.reqs) != 1 || f.reqs[0].path != "/streams/call:20:1/preview" {
		t.Fatal("leaked a private failure, retried stale content or sent to the wrong stream")
	}
}
