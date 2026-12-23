package session

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"testing/synctest"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/discord/voice"
)

func entranceSession(t *testing.T, f *fakeDoer, dm bool) *Session {
	t.Helper()
	s := voiceSoundSession(t, f, dm)
	if err := s.st.Apply("USER_UPDATE", json.RawMessage(`{"id":"1","premium_type":2}`)); err != nil {
		t.Fatal(err)
	}
	encoded, err := s.st.SettingsPatch(1, json.RawMessage(`{"guilds":{"guilds":{"0":{"joinSound":{"soundId":"7","guildId":"0"}}}}}`))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.st.Apply("USER_SETTINGS_PROTO_UPDATE", json.RawMessage(`{"settings":{"type":1,"proto":"`+encoded+`"}}`)); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestPlayEntranceSound(t *testing.T) {
	f := &fakeDoer{}
	s := entranceSession(t, f, false)
	id := s.call.id
	if err := s.PlayEntranceSound(t.Context(), id, "0", "7"); err != nil {
		t.Fatal(err)
	}
	if err := s.PlayEntranceSound(t.Context(), id, "0", "7"); err == nil || len(f.reqs) != 1 {
		t.Fatalf("repeat err=%v, requests=%d", err, len(f.reqs))
	}
	r := f.reqs[0]
	if r.method != "POST" || r.path != "/channels/4/custom-call-sounds" || r.header.Get("Authorization") != "current" {
		t.Fatal("wrong entrance route or login")
	}
	var payload map[string]int
	if err := json.Unmarshal(r.body, &payload); err != nil || len(payload) != 2 || payload["animation_id"] < 10 || payload["animation_id"] > 15 {
		t.Fatalf("unexpected animation: %s", r.body)
	}
	if typ, ok := payload["animation_type"]; !ok || typ != 0 {
		t.Fatalf("not a premium animation: %s", r.body)
	}
}

func TestPlayEntranceSoundUnavailable(t *testing.T) {
	f := &fakeDoer{}
	s := entranceSession(t, f, false)
	v := s.call
	deny := func(id, source, sound string) {
		t.Helper()
		if err := s.PlayEntranceSound(t.Context(), id, source, sound); err == nil || len(f.reqs) != 0 {
			t.Fatalf("unsupported entrance: err=%v, requests=%d", err, len(f.reqs))
		}
	}
	deny("old", "0", "7")
	for _, source := range []string{"", "00", "3", "-1"} {
		deny(v.id, source, "7")
	}
	for _, sound := range []string{"0", "07", "8", ""} {
		deny(v.id, "0", sound)
	}
	v.deafened = true
	deny(v.id, "0", "7")
	v.deafened = false
	v.joined = false
	deny(v.id, "0", "7")
	v.joined = true
	v.link = &voice.Link{}
	deny(v.id, "0", "7")
	v.link = new(voiceQueue)
	v.stageID = 1
	deny(v.id, "0", "7")
	v.stageID = 0
	s.userID = "2"
	deny(v.id, "0", "7")
	s.userID = "1"
	s.st = state.New()
	deny(v.id, "0", "7")
	s.st = v.st
	if err := s.st.Apply("VOICE_STATE_UPDATE", json.RawMessage(`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"remote"}`)); err != nil {
		t.Fatal(err)
	}
	deny(v.id, "0", "7")
	s = entranceSession(t, f, true)
	deny(s.call.id, "0", "7")
}

func TestPlayEntranceSoundOneAttempt(t *testing.T) {
	for _, stop := range []string{"failure", "leave", "migration"} {
		t.Run(stop, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s := entranceSession(t, &fakeDoer{}, false)
				id := s.call.id
				attempts := 0
				play := func() error { return s.PlayEntranceSound(t.Context(), id, "0", "7") }
				s.rest = rest.New(settingsDoer(func(ctx context.Context, _ *httpx.Request) (*httpx.Response, error) {
					attempts++
					if attempts > 1 || play() == nil {
						t.Fatal("duplicate in-flight entrance")
					}
					switch stop {
					case "failure":
						return nil, errors.New("offline")
					case "leave":
						if err := s.LeaveVoice(id); err != nil {
							t.Fatal(err)
						}
					case "migration":
						s.onDispatch(gateway.Dispatch{Type: "VOICE_SERVER_UPDATE", Data: json.RawMessage(`{"guild_id":"3","endpoint":null}`)})
					}
					synctest.Wait()
					if !errors.Is(ctx.Err(), context.Canceled) {
						t.Fatal("stale request was not canceled")
					}
					return nil, ctx.Err()
				}))
				if err := play(); err == nil || stop != "failure" && !errors.Is(err, context.Canceled) {
					t.Fatalf("entrance result = %v", err)
				}
				if play() == nil || attempts != 1 {
					t.Fatalf("attempts=%d, want one", attempts)
				}
			})
		})
	}
}
