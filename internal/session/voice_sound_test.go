package session

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"testing"
	"testing/synctest"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/discord/voice"
	types "github.com/Wailscord/app/sdk/discord"
)

func voiceSoundSession(t *testing.T, f *fakeDoer, dm bool) *Session {
	t.Helper()
	s, _ := voiceSession(t, f)
	s.conn, s.userID, s.runCtx = gateway.New(gateway.Options{}), "1", t.Context()
	s.call.link = new(voiceQueue)
	s.call.mediaCtx, s.call.stopMedia = context.WithCancel(s.call.ctx)
	t.Cleanup(s.call.stopMedia)
	if dm {
		s.call.guild, s.call.channel = 0, 20
		s.onDispatch(gateway.Dispatch{Type: "CALL_CREATE", Data: json.RawMessage(`{"channel_id":"20","message_id":"21","region":"eu",
			"voice_states":[{"channel_id":"20","user_id":"1","session_id":"here"}]}`)})
	} else {
		const play = types.PermViewChannel | types.PermConnect | types.PermSpeak | types.PermUseSoundboard
		s.onDispatch(gateway.Dispatch{Type: "GUILD_ROLE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","role":{"id":"3","permissions":"` + play.String() + `"}}`)})
		s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","channel_id":"4","user_id":"1","session_id":"here","member":{"user_id":"1"}}`)})
	}
	return s
}

func TestSendVoiceSound(t *testing.T) {
	for _, tc := range []struct {
		name, channel string
		sound         VoiceSound
		want          map[string]string
	}{
		{"default in DM", "20", VoiceSound{SoundID: 1}, map[string]string{"sound_id": "1"}},
		{"guild with emoji", "4", VoiceSound{SoundID: 1234567890123456789, SourceGuildID: 3, EmojiID: 7, EmojiName: "airhorn"},
			map[string]string{"sound_id": "1234567890123456789", "source_guild_id": "3", "emoji_id": "7", "emoji_name": "airhorn"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := &fakeDoer{}
			s := voiceSoundSession(t, f, tc.channel == "20")
			id := s.call.id
			if _, err := s.ExchangeVoice(t.Context(), id, true, false, "off", nil, nil); err != nil {
				t.Fatal(err)
			}
			if err := s.SendVoiceSound(t.Context(), id, tc.sound); err != nil {
				t.Fatal(err)
			}
			if len(f.reqs) != 1 {
				t.Fatalf("sent %d requests, want one", len(f.reqs))
			}
			r := f.reqs[0]
			if r.method != "POST" || r.path != "/channels/"+tc.channel+"/send-soundboard-sound" || r.header.Get("Authorization") != "current" {
				t.Fatal("send did not target the joined channel and login")
			}
			var got map[string]string
			if err := json.Unmarshal(r.body, &got); err != nil || !maps.Equal(got, tc.want) {
				t.Fatalf("sent %s, want %v", r.body, tc.want)
			}
		})
	}
}

func TestSendVoiceSoundRejectsStaleCall(t *testing.T) {
	f := &fakeDoer{}
	s := voiceSoundSession(t, f, true)
	v := s.call
	deny := func(id string, sound VoiceSound) {
		t.Helper()
		if err := s.SendVoiceSound(t.Context(), id, sound); err == nil || len(f.reqs) != 0 || v.ctx.Err() != nil {
			t.Fatalf("denied send: err=%v, requests=%d, call=%v", err, len(f.reqs), v.ctx.Err())
		}
	}
	sound := VoiceSound{SoundID: 1}
	deny("old", sound)
	deny(v.id, VoiceSound{})
	deny(v.id, VoiceSound{SoundID: 2, SourceGuildID: 404})
	v.link = &voice.Link{}
	deny(v.id, sound)
	v.link = new(voiceQueue)
	v.deafened = true
	deny(v.id, sound)
	v.deafened = false
	s.userID = "2"
	deny(v.id, sound)
	s.userID = "1"
	s.st = state.New()
	deny(v.id, sound)
	s.st = v.st
	for _, data := range []string{
		`{"channel_id":"20","message_id":"21","region":"eu","voice_states":[{"channel_id":"20","user_id":"1","session_id":"other"}]}`,
		`{"channel_id":"20","message_id":"22","region":"eu","voice_states":[{"channel_id":"20","user_id":"1","session_id":"here"}]}`,
	} {
		if err := s.st.Apply("CALL_CREATE", json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
		deny(v.id, sound)
	}
}

func TestSendVoiceSoundCanceledOnLeave(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := voiceSoundSession(t, &fakeDoer{}, false)
		id := s.call.id
		s.rest = rest.New(settingsDoer(func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
			if err := s.LeaveVoice(id); err != nil {
				t.Fatal(err)
			}
			synctest.Wait()
			if !errors.Is(ctx.Err(), context.Canceled) {
				t.Fatal("leaving did not cancel the in-flight request")
			}
			return nil, ctx.Err()
		}))
		if err := s.SendVoiceSound(t.Context(), id, VoiceSound{SoundID: 1}); !errors.Is(err, context.Canceled) {
			t.Fatalf("send after leave = %v; want cancellation", err)
		}
	})
}
