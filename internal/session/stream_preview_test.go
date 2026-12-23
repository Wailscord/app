package session

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/jpeg"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

func previewPicture(t *testing.T) string {
	t.Helper()
	var data bytes.Buffer
	if err := jpeg.Encode(&data, image.NewGray(image.Rect(0, 0, 32, 18)), nil); err != nil {
		t.Fatal(err)
	}
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(data.Bytes())
}

func previewBroadcast(t *testing.T, f *fakeDoer, consent bool) (*broadcast, func(ScreenInput) ScreenUpdate) {
	t.Helper()
	b := recordBroadcast(t, echoGateway(t, f))
	b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3147264"}}`)
	id := b.call.id
	poll := func(input ScreenInput) ScreenUpdate {
		t.Helper()
		input.Share = 1
		out, err := b.ExchangeScreen(t.Context(), id, input)
		if err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		return out
	}
	if poll(ScreenInput{Profile: screen720, Previews: consent}).Phase != "connecting" {
		t.Fatal("failed to start share")
	}
	b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:1","rtc_server_id":"90"}`)
	_, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	b.call.publisher.active.link, b.call.publisher.active.cancel = &cameraQueue{}, cancel
	if out := poll(ScreenInput{Previews: consent}); out.Phase != "connecting" || out.RequestPreview {
		t.Fatal("unconfirmed stream exposed a preview")
	}
	b.dispatch("VOICE_STATE_UPDATE", ownStream)
	if out := poll(ScreenInput{Previews: consent}); out.Phase != "connected" || out.RequestPreview {
		t.Fatal("expected the publisher to wait for a fresh picture")
	}
	return b, poll
}

func TestScreenPreviewPublication(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &fakeDoer{}
		b, poll := previewBroadcast(t, f, true)
		picture := previewPicture(t)
		in := ScreenInput{Previews: true, Thumbnail: picture}
		poll(in)
		time.Sleep(500 * time.Millisecond)
		if !poll(in).RequestPreview || len(f.reqs) != 0 {
			t.Fatal("expected a fresh request, not the unsolicited picture")
		}
		poll(in)
		poll(in)
		if len(f.reqs) != 1 {
			t.Fatalf("got %d requests from a single grant", len(f.reqs))
		}
		r := f.reqs[0]
		var body map[string]string
		if r.method != "POST" || r.path != "/streams/guild:3:4:1/preview" || r.header.Get("Authorization") != "current" ||
			json.Unmarshal(r.body, &body) != nil || len(body) != 1 || body["thumbnail"] != picture {
			t.Fatal("thumbnail did not use this call, account and picture")
		}
		for i := 1; i <= 75; i++ {
			time.Sleep(4 * time.Second)
			if _, err := b.ExchangeVoice(t.Context(), b.call.id, true, false, "off", nil, nil); err != nil {
				t.Fatal(err)
			}
			if out := poll(ScreenInput{Previews: true}); out.RequestPreview != (i == 75) || out.Phase != "connected" {
				t.Fatalf("preview cadence after %ds: %+v", i*4, out)
			}
		}
		poll(ScreenInput{Previews: true, Paused: true, Thumbnail: picture})
		poll(in)
		if len(f.reqs) != 1 {
			t.Fatal("pre-pause image escaped its grant")
		}
	})
}

func TestScreenPreviewRevocation(t *testing.T) {
	for _, mode := range []string{"no consent", "withdraw", "pause", "account setting", "login", "permission", "stop", "migration"} {
		t.Run(mode, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				f := &fakeDoer{}
				b, poll := previewBroadcast(t, f, mode != "no consent")
				time.Sleep(500 * time.Millisecond)
				in := ScreenInput{Previews: true}
				if poll(in).RequestPreview != (mode != "no consent") {
					t.Fatal("initial consent was not enforced")
				}
				in.Thumbnail = previewPicture(t)
				switch mode {
				case "withdraw":
					poll(ScreenInput{Thumbnail: in.Thumbnail})
				case "pause":
					in.Paused = true
				case "account setting":
					patch, err := b.st.SettingsPatch(1, json.RawMessage(`{"voiceAndVideo":{"disableStreamPreviews":true}}`))
					if err != nil {
						t.Fatal(err)
					}
					if err := b.st.Apply("USER_SETTINGS_PROTO_UPDATE", json.RawMessage(`{"partial":true,"settings":{"type":1,"proto":"`+patch+`"}}`)); err != nil {
						t.Fatal(err)
					}
				case "login":
					b.loginGeneration++
				case "permission":
					b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3146752"}}`)
				case "stop":
					if err := b.StopSharing(b.call.id, 1); err != nil {
						t.Fatal(err)
					}
				case "migration":
					b.dispatch("STREAM_DELETE", `{"stream_key":"guild:3:4:1","unavailable":true}`)
				}
				if poll(in).RequestPreview || len(f.reqs) != 0 {
					t.Fatal("revoked preview was requested or sent")
				}
			})
		})
	}
}

func TestScreenPreviewCancelsInFlight(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b, poll := previewBroadcast(t, &fakeDoer{}, true)
		var pending context.Context
		b.rest = rest.New(requestDoerFunc(func(ctx context.Context, _ *httpx.Request) (*httpx.Response, error) {
			pending = ctx
			<-ctx.Done()
			return nil, ctx.Err()
		}))
		time.Sleep(500 * time.Millisecond)
		poll(ScreenInput{Previews: true})
		poll(ScreenInput{Previews: true, Thumbnail: previewPicture(t)})
		if pending == nil || pending.Err() != nil {
			t.Fatal("expected in-flight upload")
		}
		if out := poll(ScreenInput{}); out.Phase != "connected" || pending.Err() == nil {
			t.Fatal("withdrawing previews must cancel HTTP without ending video")
		}
	})
}
