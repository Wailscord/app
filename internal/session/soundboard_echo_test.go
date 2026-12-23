package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/discord/voice"
	types "github.com/Wailscord/app/sdk/discord"
)

const echoEvent = `{"guild_id":"3","channel_id":"4","user_id":"2","name":"Chirp","sound_id":7}`

func echoGateway(t *testing.T, f *fakeDoer) *Session {
	t.Helper()
	s := &Session{bus: &bus.Bus{}, st: state.New(), rest: rest.New(f), userID: "1", token: "current", loginGeneration: 1}
	connectVoiceGateway(t, s)
	s.ready.Store(true)
	const grants = types.PermViewChannel | types.PermConnect | types.PermSpeak | types.PermUseSoundboard
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"session_id":"here",
		"apex_experiments":{"assignments":{"1":{"1":{"assignments":[[1564205367,0,8]]}}}},
		"guilds":[{"id":"3","owner_id":"2","experiments":{"assignments":[[1564205367,1]]},
		"roles":[{"id":"3","permissions":"`+grants.String()+`"}],"members":[{"user_id":"1"}],
		"channels":[{"id":"4","type":2}],"voice_states":[{"user_id":"2","channel_id":"4","session_id":"peer"}]}]}`)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.JoinVoice(t.Context(), 1, 4, "join", 0, true, false); err != nil {
		t.Fatal(err)
	}
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(
		`{"guild_id":"3","channel_id":"4","user_id":"1","session_id":"here","self_mute":true}`)})
	s.call.link = new(voiceQueue)
	s.call.mediaCtx, s.call.stopMedia = context.WithCancel(s.call.ctx)
	return s
}

func echoPlay(s *Session, seq int64, data string) {
	s.onDispatch(gateway.Dispatch{Type: "VOICE_CHANNEL_EFFECT_SEND", Seq: seq, Data: json.RawMessage(data)})
}

func TestSendSoundboardEcho(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &fakeDoer{}
		s := echoGateway(t, f)
		id := s.call.id
		post := func(source, sound string) {
			t.Helper()
			n := len(f.reqs)
			if err := s.SendSoundboardEcho(t.Context(), id, source, sound); err != nil || len(f.reqs) != n+1 {
				t.Fatalf("echo %s/%s: %v, sent %d requests", source, sound, err, len(f.reqs)-n)
			}
			r := f.reqs[n]
			if r.method != "POST" || r.path != "/channels/4/send-soundboard-echo" || r.header.Get("Authorization") != "current" {
				t.Fatal("echo did not use this call and login")
			}
			var got map[string]string
			want := map[string]string{"sound_id": sound, "source_guild_id": source}
			if json.Unmarshal(r.body, &got) != nil || !maps.Equal(got, want) {
				t.Fatalf("echo body = %s, want %v", r.body, want)
			}
		}
		echoPlay(s, 2, echoEvent)
		post("0", "7")
		time.Sleep(4 * time.Second)
		if _, err := s.ExchangeVoice(t.Context(), id, true, false, "off", nil, nil); err != nil {
			t.Fatal(err)
		}
		echoPlay(s, 2, echoEvent)
		time.Sleep(3500*time.Millisecond - time.Nanosecond)
		post("0", "7")
		time.Sleep(time.Nanosecond)
		if s.SendSoundboardEcho(t.Context(), id, "0", "7") == nil || len(f.reqs) != 2 {
			t.Fatal("echo accepted at 7500ms")
		}
		echoPlay(s, 3, echoEvent)
		post("0", "7")
		echoPlay(s, 4, `{"guild_id":"3","channel_id":"4","user_id":"1","author_id":"2","name":"Private",
			"is_echo":true,"sound_id":"1234567890123456789","source_guild_id":"999","sound_volume":0.3,"emoji":{"name":"bird"}}`)
		post("999", "1234567890123456789")
		if s.SendVoiceSound(t.Context(), id, VoiceSound{SoundID: 1234567890123456789, SourceGuildID: 999}) == nil || len(f.reqs) != 4 {
			t.Fatal("echo granted access to an external catalog sound")
		}
	})
}

func TestSoundboardEchoRequiresNamedGatewayPlay(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &fakeDoer{}
		s := echoGateway(t, f)
		id := s.call.id
		deny := func(call, source, sound string) {
			t.Helper()
			if err := s.SendSoundboardEcho(t.Context(), call, source, sound); err == nil || len(f.reqs) != 0 {
				t.Fatalf("unwitnessed echo %q/%q: %v, sent %d requests", source, sound, err, len(f.reqs))
			}
		}
		deny(id, "0", "7")
		for _, route := range []string{"/channels/4/send-soundboard-echo", "/channels/4//send-%73oundboard-echo/?x=1", `/channels/4\send-soundboard-echo`} {
			body := json.RawMessage(`{"sound_id":"7","source_guild_id":"0"}`)
			if _, _, err := s.Request(t.Context(), "POST", route, nil, body, RequestOptions{}); err == nil {
				t.Fatal("renderer relay sent an echo")
			}
			if _, err := s.ExtensionAccess().Request(t.Context(), "POST", route, nil, body); err == nil {
				t.Fatal("extension relay sent an echo")
			}
		}
		s.bus.Publish(TopicDispatchPrefix+"VOICE_CHANNEL_EFFECT_SEND", gateway.Dispatch{Type: "VOICE_CHANNEL_EFFECT_SEND", Data: json.RawMessage(echoEvent)})
		deny(id, "0", "7")
		for i, change := range [][2]string{
			{`"guild_id":"3",`, ""}, {`"3"`, `"6"`}, {`"4"`, `"5"`}, {`"2"`, `"20"`},
			{`"name"`, `"sound_name"`}, {`"Chirp"`, `"  "`}, {`Chirp`, strings.Repeat("a", 129)},
			{`"name"`, `"author_id":"0","name"`}, {`"name"`, `"source_guild_id":"00","name"`},
			{`"name"`, `"sound_volume":null,"name"`}, {`"name"`, `"sound_volume":2,"name"`},
			{`7}`, `"07"}`}, {`7}`, `7,"sound_id":7}`}, {`7}`, `7.5}`}, {`7}`, `0}`},
			{`7}`, `9007199254740992}`}, {`7}`, `"18446744073709551616"}`},
		} {
			echoPlay(s, int64(i+2), strings.Replace(echoEvent, change[0], change[1], 1))
			deny(id, "0", "7")
		}
		deny(id, "0", "9007199254740992")
		echoPlay(s, 100, echoEvent)
		deny("other", "0", "7")
		for _, bad := range []string{"", "00", "-1", "3", "07", "8", "18446744073709551616"} {
			deny(id, bad, "7")
			deny(id, "0", bad)
		}
		deny(id, "0", "0")
	})
}

func TestSoundboardEchoRevocation(t *testing.T) {
	for _, tc := range []struct{ name, event, data string }{
		{"player blocked", "RELATIONSHIP_ADD", `{"id":"2","type":2}`},
		{"author ignored", "RELATIONSHIP_UPDATE", `{"id":"8","type":1,"user_ignored":true}`},
		{"player left", "VOICE_STATE_UPDATE", `{"guild_id":"3","user_id":"2","channel_id":null}`},
		{"player rejoined", "VOICE_STATE_UPDATE", `{"guild_id":"3","user_id":"2","channel_id":"4","session_id":"new"}`},
		{"rollout", "GUILD_CREATE", `{"id":"3","data_mode":"partial","experiments":{"assignments":[]}}`},
		{"soundboard permission", "GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3146752"}}`},
		{"account authorization", "AUTH_SESSION_CHANGE", `{"auth_session_id_hash":"new"}`},
		{"migration", "VOICE_SERVER_UPDATE", `{"guild_id":"3","endpoint":null}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				f := &fakeDoer{}
				s := echoGateway(t, f)
				v := s.call
				play := strings.Replace(echoEvent, `"name"`, `"author_id":"8","name"`, 1)
				echoPlay(s, 2, play)
				s.onDispatch(gateway.Dispatch{Type: tc.event, Data: json.RawMessage(tc.data)})
				if tc.event == "VOICE_SERVER_UPDATE" {
					v.link = new(voiceQueue)
					v.mediaCtx, v.stopMedia = context.WithCancel(v.ctx)
				}
				if s.SendSoundboardEcho(t.Context(), v.id, "0", "7") == nil || len(f.reqs) != 0 {
					t.Fatal("sent after revocation")
				}
				if strings.HasPrefix(tc.event, "RELATIONSHIP_") {
					echoPlay(s, 3, play)
					for _, user := range []string{"2", "8"} {
						s.onDispatch(gateway.Dispatch{Type: "RELATIONSHIP_REMOVE", Data: json.RawMessage(`{"id":"` + user + `"}`)})
					}
					if s.SendSoundboardEcho(t.Context(), v.id, "0", "7") == nil || len(f.reqs) != 0 {
						t.Fatal("unblocking restored an old or ignored play")
					}
				}
			})
		})
	}
}

func TestSoundboardEchoCallGuards(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &fakeDoer{}
		s := echoGateway(t, f)
		v := s.call
		echoPlay(s, 2, echoEvent)
		deny := func() {
			t.Helper()
			if s.SendSoundboardEcho(t.Context(), v.id, "0", "7") == nil || len(f.reqs) != 0 {
				t.Fatal("accepted a stale call")
			}
		}
		v.deafened = true
		deny()
		v.deafened = false
		v.last = time.Now().Add(-6 * time.Second)
		deny()
		v.last = time.Now()
		v.guild = 0
		deny()
		v.guild = 3
		v.link = &voice.Link{}
		deny()
		v.link = new(voiceQueue)
		s.userID = "20"
		deny()
		s.userID = "1"
		s.ready.Store(false)
		deny()
		s.ready.Store(true)
		conn := s.conn
		s.conn = gateway.New(gateway.Options{})
		deny()
		s.conn = conn
		s.st = state.New()
		deny()
		s.st = v.st
		v.stopMedia()
		deny()
	})
}

func TestSoundboardEchoBound(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &fakeDoer{}
		s := echoGateway(t, f)
		id := s.call.id
		for i := 1; i <= 65; i++ {
			echoPlay(s, int64(i+1), strings.Replace(echoEvent, "7}", fmt.Sprintf("%d}", i), 1))
		}
		if s.SendSoundboardEcho(t.Context(), id, "0", "1") == nil || len(f.reqs) != 0 {
			t.Fatal("oldest echo survived eviction")
		}
		for _, sound := range []string{"2", "65"} {
			if err := s.SendSoundboardEcho(t.Context(), id, "0", sound); err != nil {
				t.Fatalf("active sound %s lost: %v", sound, err)
			}
		}
	})
}

func TestSoundboardEchoPost(t *testing.T) {
	for _, mode := range []string{"failure", "migration", "leave"} {
		t.Run(mode, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s := echoGateway(t, &fakeDoer{})
				id := s.call.id
				echoPlay(s, 2, echoEvent)
				posts := 0
				s.rest = rest.New(settingsDoer(func(ctx context.Context, _ *httpx.Request) (*httpx.Response, error) {
					posts++
					switch mode {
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
						t.Fatal("in-flight echo survived media change")
					}
					return nil, ctx.Err()
				}))
				err := s.SendSoundboardEcho(t.Context(), id, "0", "7")
				if posts != 1 || err == nil || mode != "failure" && !errors.Is(err, context.Canceled) {
					t.Fatalf("posts=%d, err=%v", posts, err)
				}
			})
		})
	}
}
