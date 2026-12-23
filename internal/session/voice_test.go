package session

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"testing"
	"testing/synctest"
	"time"

	"github.com/klauspost/compress/zstd"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/etf"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/discord/voice"
)

func voiceSession(t *testing.T, f *fakeDoer) (*Session, *[]gateway.VoiceState) {
	t.Helper()
	s := testSession(t, f)
	s.bus, s.st, s.token = &bus.Bus{}, state.New(), "current"
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"users":[{"id":"2"}],
		"private_channels":[{"id":"20","type":1,"recipient_ids":["2"]}],
		"guilds":[{"id":"3","properties":{"id":"3","owner_id":"2"},"roles":[{"id":"3","permissions":"3146752"}],
			"channels":[{"id":"4","type":2}]}]}`)); err != nil {
		t.Fatal(err)
	}
	s.ready.Store(true)
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	var sent []gateway.VoiceState
	s.call = &voiceCall{
		account: 1, channel: 4, guild: 3, id: "current", session: "here", started: time.Now(), last: time.Now(),
		st: s.st, ctx: ctx, cancel: cancel, update: func(_ context.Context, v gateway.VoiceState) error {
			sent = append(sent, v)
			return nil
		},
	}
	return s, &sent
}

func TestVoiceServerScopeAndRelease(t *testing.T) {
	s, sent := voiceSession(t, &fakeDoer{})
	v := s.call
	for _, data := range []string{
		`{"guild_id":"5","token":"private","endpoint":"test.discord.media"}`,
		`{"channel_id":"4","token":"private","endpoint":"test.discord.media"}`,
		`{"guild_id":"3","channel_id":"6","token":"private","endpoint":"test.discord.media"}`,
	} {
		s.onDispatch(gateway.Dispatch{Type: "VOICE_SERVER_UPDATE", Data: json.RawMessage(data)})
		if v.server != nil {
			t.Fatal("accepted voice credentials for a different room")
		}
	}
	s.onDispatch(gateway.Dispatch{Type: "VOICE_SERVER_UPDATE", Data: json.RawMessage(`{"guild_id":"3","token":"private","endpoint":"test.discord.media"}`)})
	if v.server == nil || v.server.Token != "private" || v.server.Endpoint != "test.discord.media" || v.link != nil {
		t.Fatal("expected scoped credentials pending our own voice state")
	}
	s.onDispatch(gateway.Dispatch{Type: "VOICE_SERVER_UPDATE", Data: json.RawMessage(`{"guild_id":"3","token":"next","endpoint":null}`)})
	if v.server != nil {
		t.Fatal("server migration retained outdated credentials")
	}
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"here","mute":true}`)})
	update, err := s.ExchangeVoice(t.Context(), "current", false, true, "ptt", nil, nil)
	if err != nil || update.CanSpeak || !update.CanHear || update.Phase != "connecting" {
		t.Fatalf("server mute while connecting = %+v, %v", update, err)
	}
	if len(*sent) != 1 || !(*sent)[0].SelfMute || !(*sent)[0].SelfDeaf || (*sent)[0].ChannelID != 4 {
		t.Fatalf("deafen sent %+v", *sent)
	}
	if err := s.LeaveVoice("old"); err != nil || v.ctx.Err() != nil {
		t.Fatal("stale renderer disconnected the current call")
	}
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"other"}`)})
	if v.ctx.Err() == nil || len(*sent) != 1 {
		t.Fatal("device switch must stop local media without disconnecting the other device")
	}
	if _, err := s.ExchangeVoice(t.Context(), v.id, false, false, "off", nil, nil); !errors.Is(err, errVoiceEnded) {
		t.Fatalf("exchange after device switch = %v", err)
	}
}

type voiceQueue struct {
	packets        [][]byte
	priority       bool
	mediaSessionID string
	drawings       voice.DrawingRelay
}

func (*voiceQueue) Connected() bool { return true }

func (q *voiceQueue) SetPriority(bool)              {}
func (q *voiceQueue) Drawings() *voice.DrawingRelay { return &q.drawings }

func (q *voiceQueue) Restrict(gate voice.AudioGate) {
	q.priority = gate.Send && q.priority && gate.Priority
	if !gate.Send {
		q.packets = nil
	}
}

func (q *voiceQueue) Exchange(gate voice.AudioGate, packets [][]byte) (voice.Batch, error) {
	q.priority = gate.Priority
	if gate.Send {
		q.packets = append(q.packets, packets...)
	}
	return voice.Batch{Phase: "connected", MediaSessionID: q.mediaSessionID}, nil
}

func (*voiceQueue) ExchangeVideo(voice.VideoInput) voice.VideoBatch {
	return voice.VideoBatch{Available: true, Quality: 100}
}

func (*voiceQueue) PrivacyCode(id string) string {
	if id != "active" {
		return ""
	}
	return "123451234512345123451234512345"
}

func (*voiceQueue) EpochCode() string { return "" }

func (*voiceQueue) Roster() voice.Roster { return nil }

func TestVoiceMediaSession(t *testing.T) {
	s, _ := voiceSession(t, &fakeDoer{})
	v := s.call
	v.link = &voiceQueue{mediaSessionID: "first"}
	_, v.stopMedia = context.WithCancel(v.ctx)
	check := func(want string) {
		t.Helper()
		update, err := s.ExchangeVoice(t.Context(), v.id, false, false, "off", nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		data, err := json.Marshal(update)
		if err != nil {
			t.Fatal(err)
		}
		var fields map[string]any
		if err := json.Unmarshal(data, &fields); err != nil {
			t.Fatal(err)
		}
		if got, ok := fields["mediaSessionId"]; ok != (want != "") || ok && got != want {
			t.Fatalf("mediaSessionId = %v (present %t), want %q", got, ok, want)
		}
	}
	check("")
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"here"}`)})
	check("first")
	if u, err := s.ExchangeVoice(t.Context(), "old", false, false, "off", nil, nil); !errors.Is(err, errVoiceEnded) || u.MediaSessionID != "" {
		t.Fatalf("stale call got media session %q, %v", u.MediaSessionID, err)
	}
	s.onDispatch(gateway.Dispatch{Type: "VOICE_SERVER_UPDATE", Data: json.RawMessage(`{"guild_id":"3","endpoint":null}`)})
	check("")
	next := &voiceQueue{}
	v.link = next
	check("")
	next.mediaSessionID = "next"
	check("next")

	if err := s.st.Apply("VOICE_STATE_UPDATE", json.RawMessage(`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"other"}`)); err != nil {
		t.Fatal(err)
	}
	if u, err := s.ExchangeVoice(t.Context(), v.id, false, false, "off", nil, nil); !errors.Is(err, errVoiceEnded) || u.MediaSessionID != "" {
		t.Fatalf("switched device got media session %q, %v", u.MediaSessionID, err)
	}
}

type clippingPeer struct{ voiceQueue }

func (*clippingPeer) Exchange(voice.AudioGate, [][]byte) (voice.Batch, error) {
	return voice.Batch{Phase: "connected", ClipsEnabled: true}, nil
}

func TestVoiceClipsConsent(t *testing.T) {
	s, sent := voiceSession(t, &fakeDoer{})
	v := s.call
	v.link = new(clippingPeer)
	set := func(value string) {
		t.Helper()
		encoded, err := s.st.SettingsPatch(1, json.RawMessage(`{"clips":{"allowVoiceRecording":`+value+`}}`))
		if err != nil {
			t.Fatal(err)
		}
		if err := s.st.Apply("USER_SETTINGS_PROTO_UPDATE", json.RawMessage(`{"partial":true,"settings":{"type":1,"proto":"`+encoded+`"}}`)); err != nil {
			t.Fatal(err)
		}
	}
	check := func(mute, consent bool, signals int) {
		t.Helper()
		update, err := s.ExchangeVoice(t.Context(), v.id, mute, false, "off", nil, nil)
		if err != nil || !update.ClipsEnabled || update.ClipsMayRecord != consent {
			t.Fatalf("consent = %v, update = %+v, err = %v", consent, update, err)
		}
		if len(*sent) != signals {
			t.Fatalf("got %d voice updates, want %d", len(*sent), signals)
		}
		want := 0
		if consent {
			want = 2
		}
		if last := (*sent)[signals-1]; last.Flags != want || last.SelfMute != mute {
			t.Fatalf("voice update = %+v, want flags %d, mute %t", last, want, mute)
		}
	}
	check(true, false, 1)
	set("true")
	check(true, true, 2)
	check(true, true, 2)
	check(false, true, 3)
	set("false")
	check(false, false, 4)
}

func TestVoicePrivacyCode(t *testing.T) {
	s, _ := voiceSession(t, &fakeDoer{})
	v := s.call
	v.link = new(voiceQueue)
	reject := func(call, verification string) {
		t.Helper()
		if code, err := s.VoicePrivacyCode(call, verification); err == nil || code != "" {
			t.Fatal("returned digits outside the active call and epoch")
		}
	}
	reject(v.id, "active")
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"here"}`)})
	if code, err := s.VoicePrivacyCode(v.id, "active"); err != nil || len(code) != 30 {
		t.Fatalf("current voice code length = %d, err = %v", len(code), err)
	}
	reject("old", "active")
	reject(v.id, "old")
	v.stageID = 12
	reject(v.id, "active")
	v.stageID = 0
	if err := s.st.Apply("VOICE_STATE_UPDATE", json.RawMessage(`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"other"}`)); err != nil {
		t.Fatal(err)
	}
	reject(v.id, "active")
	if s.call != nil {
		t.Fatal("old device retained the call")
	}
}

func TestVoiceInputTransitions(t *testing.T) {
	s, sent := voiceSession(t, &fakeDoer{})
	var queue voiceQueue
	s.call.link = &queue
	s.onDispatch(gateway.Dispatch{Type: "GUILD_ROLE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","role":{"id":"3","permissions":"36701184"}}`)})
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"here"}`)})
	var frame byte
	exchange := func(input string, requiresPTT, transmit bool) {
		t.Helper()
		frame++
		u, err := s.ExchangeVoice(t.Context(), "current", false, false, input, [][]byte{{frame}}, nil)
		if err != nil || !u.CanSpeak || !u.CanHear || u.RequiresPTT != requiresPTT {
			t.Fatalf("exchange(%q) = %+v, %v; want requiresPTT=%t", input, u, err, requiresPTT)
		}
		if transmit {
			if len(queue.packets) != 1 || queue.packets[0][0] != frame {
				t.Fatalf("exchange(%q) queued %v; want only frame %d", input, &queue, frame)
			}
		} else if len(queue.packets) != 0 {
			t.Fatalf("exchange(%q) left %v queued", input, &queue)
		}
	}
	exchange("activity", false, true)
	exchange("ptt", false, true)
	exchange("activity", false, true)
	s.onDispatch(gateway.Dispatch{Type: "CHANNEL_UPDATE", Data: json.RawMessage(
		`{"id":"4","guild_id":"3","permission_overwrites":[{"id":"1","type":1,"deny":"33554432"}]}`)})
	if len(queue.packets) != 0 {
		t.Fatalf("revoking USE_VAD left %v queued before the next exchange", &queue)
	}
	exchange("activity", true, false)
	exchange("ptt", true, true)
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"here"}`)})
	if _, err := s.ExchangeVoice(t.Context(), "current", false, false, "ptt", nil, nil); err != nil || len(queue.packets) != 1 {
		t.Fatalf("held PTT lost queued speech: %v, %v", &queue, err)
	}
	exchange("off", true, false)
	if err := s.st.Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"4","permission_overwrites":[]}`)); err != nil {
		t.Fatal(err)
	}
	for _, closed := range []string{"", "unknown"} {
		exchange("activity", false, true)
		exchange(closed, false, false)
	}
	if len(*sent) != 0 {
		t.Fatalf("input changes signaled gateway mute: %+v", *sent)
	}
}

func TestVoicePriorityInput(t *testing.T) {
	s, sent := voiceSession(t, &fakeDoer{})
	var queue voiceQueue
	s.call.link = &queue
	dispatch := func(kind, data string) {
		t.Helper()
		s.onDispatch(gateway.Dispatch{Type: kind, Data: json.RawMessage(data)})
	}
	const granted = `{"guild_id":"3","role":{"id":"3","permissions":"36701440"}}`
	dispatch("GUILD_ROLE_UPDATE", granted)
	dispatch("VOICE_STATE_UPDATE", `{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"here"}`)
	check := func(input string, allowed, priority bool, frames int) {
		t.Helper()
		u, err := s.ExchangeVoice(t.Context(), "current", false, false, input, [][]byte{{1}}, nil)
		if err != nil || u.CanPriority != allowed || queue.priority != priority || len(queue.packets) != frames {
			t.Fatalf("%q: update %+v, err %v, queue %+v; want allowed %t, priority %t, frames %d", input, u, err, &queue, allowed, priority, frames)
		}
	}
	check("activity", true, false, 1)
	check("activityPriority", true, true, 2)
	check("activity", true, false, 3)
	check("pttPriority", true, true, 1)
	dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"36701184"}}`)
	if queue.priority || len(queue.packets) != 1 {
		t.Fatalf("role change must downgrade queued speech immediately: %+v", &queue)
	}
	check("pttPriority", false, false, 2)
	check("activityPriority", false, false, 1)
	dispatch("GUILD_ROLE_UPDATE", granted)
	if queue.priority {
		t.Fatal("restoring permission promoted speech without a fresh exchange")
	}
	check("activityPriority", true, true, 2)
	dispatch("CHANNEL_UPDATE", `{"id":"4","permission_overwrites":[{"id":"1","type":1,"deny":"33554432"}]}`)
	if queue.priority || len(queue.packets) != 0 {
		t.Fatalf("priority bypassed VAD revocation: %+v", &queue)
	}
	check("activityPriority", true, false, 0)
	check("pttPriority", true, true, 1)
	dispatch("CHANNEL_UPDATE", `{"id":"4","permission_overwrites":[{"id":"1","type":1,"deny":"256"}]}`)
	if queue.priority || len(queue.packets) != 1 {
		t.Fatalf("channel overwrite did not downgrade priority: %+v", &queue)
	}
	check("pttPriority", false, false, 2)
	check("pttPriorityPriority", false, false, 0)
	if len(*sent) != 0 {
		t.Fatalf("priority signaled gateway mute: %+v", *sent)
	}
}

func TestVoiceInputMute(t *testing.T) {
	for _, input := range []string{"ptt", "pttPriority"} {
		s, _ := voiceSession(t, &fakeDoer{})
		var queue voiceQueue
		s.call.link = &queue
		s.onDispatch(gateway.Dispatch{Type: "GUILD_ROLE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","role":{"id":"3","permissions":"3147008"}}`)})
		s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"here"}`)})
		for _, tc := range []struct {
			muted, deafened bool
			wantFrames      int
		}{
			{false, false, 1},
			{true, false, 0},
			{false, false, 1},
			{false, true, 0},
			{false, false, 1},
		} {
			u, err := s.ExchangeVoice(t.Context(), "current", tc.muted, tc.deafened, input, [][]byte{{1}}, nil)
			wantPriority := input == "pttPriority" && tc.wantFrames > 0
			if err != nil || !u.CanSpeak || len(queue.packets) != tc.wantFrames || queue.priority != wantPriority {
				t.Fatalf("%s with %+v = %+v, %v; queued %+v", input, tc, u, err, &queue)
			}
		}
		s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(
			`{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"here","mute":true}`)})
		if queue.priority || len(queue.packets) != 0 {
			t.Fatalf("server mute left %s queued: %+v", input, &queue)
		}
		u, err := s.ExchangeVoice(t.Context(), "current", false, false, input, [][]byte{{2}}, nil)
		if err != nil || u.CanSpeak || u.CanPriority || queue.priority || len(queue.packets) != 0 {
			t.Fatalf("%s bypassed server mute: %+v, %v; queued %+v", input, u, err, &queue)
		}
	}
}

func TestVoiceActivityPrivateCall(t *testing.T) {
	s, _ := voiceSession(t, &fakeDoer{})
	var queue voiceQueue
	s.call.channel, s.call.guild, s.call.link = 20, 0, &queue
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"channel_id":"20","user_id":"1","session_id":"here"}`)})
	for _, tc := range []struct {
		input  string
		frames int
	}{
		{"activity", 1},
		{"activityPriority", 2},
		{"pttPriority", 1},
	} {
		u, err := s.ExchangeVoice(t.Context(), "current", false, false, tc.input, [][]byte{{1}}, nil)
		if err != nil || u.CanPriority || queue.priority || u.RequiresPTT || len(queue.packets) != tc.frames {
			t.Fatalf("DM %s = %+v, %v; queued %v", tc.input, u, err, &queue)
		}
	}
}

func stageSession(t *testing.T) (*Session, *[]gateway.VoiceState) {
	t.Helper()
	s, sent := voiceSession(t, &fakeDoer{})
	s.onDispatch(gateway.Dispatch{Type: "CHANNEL_CREATE", Data: json.RawMessage(`{"id":"5","guild_id":"3","type":13}`)})
	s.onDispatch(gateway.Dispatch{Type: "STAGE_INSTANCE_CREATE", Data: json.RawMessage(`{"id":"6","guild_id":"3","channel_id":"5"}`)})
	v := s.call
	v.channel, v.stageID, v.muted = 5, 6, true
	return s, sent
}

func TestStageVoiceConsent(t *testing.T) {
	s, sent := stageSession(t)
	v := s.call
	a, ok := s.st.VoiceJoinAccess(1, 5)
	if !ok || !validIntent(a, "stage", 6) || validIntent(a, "join", 6) || validIntent(a, "stage", 7) {
		t.Fatal("Stage join must match the instance shown to the user")
	}
	state := func(flags string) {
		s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(
			`{"user_id":"1","guild_id":"3","channel_id":"5","session_id":"here",` + flags + `}`)})
	}
	exchange := func(muted, canSpeak bool) {
		t.Helper()
		update, err := s.ExchangeVoice(t.Context(), v.id, muted, false, "activity", nil, nil)
		if err != nil || update.CanSpeak != canSpeak || !update.CanHear || update.RequiresPTT {
			t.Fatalf("exchange(muted=%t) = %+v, %v; want canSpeak=%t", muted, update, err, canSpeak)
		}
	}
	state(`"suppress":true`)
	exchange(false, false)
	state(`"suppress":false,"request_to_speak_timestamp":"2026-05-01T00:00:00Z"`)
	exchange(true, false)
	state(`"suppress":false`)
	exchange(false, false)
	exchange(true, true)
	if len(*sent) != 0 {
		t.Fatalf("invitation or promotion changed mute: %+v", *sent)
	}
	exchange(false, true)
	state(`"suppress":true`)
	state(`"suppress":false`)
	exchange(false, false)
	if len(*sent) != 2 || (*sent)[0].SelfMute || !(*sent)[1].SelfMute {
		t.Fatalf("rapid demotion and promotion did not revoke consent: %+v", *sent)
	}
	exchange(true, true)
	v.stageID = v.channel
	exchange(true, true)
	if v.stageID != 6 {
		t.Fatalf("idle room follows Stage %d, want 6", v.stageID)
	}
	s.onDispatch(gateway.Dispatch{Type: "STAGE_INSTANCE_CREATE", Data: json.RawMessage(`{"id":"7","guild_id":"3","channel_id":"5"}`)})
	if v.ctx.Err() == nil || len(*sent) != 3 || (*sent)[2].ChannelID != 0 {
		t.Fatalf("continued into a new Stage: %+v", *sent)
	}
}

func TestStageBatchRevokesMicrophone(t *testing.T) {
	s, sent := stageSession(t)
	v := s.call
	const speaker = `{"user_id":"1","guild_id":"3","channel_id":"5","session_id":"here","suppress":false}`
	const listener = `{"user_id":"1","guild_id":"3","channel_id":"5","session_id":"here","suppress":true}`
	s.onDispatch(gateway.Dispatch{Type: "GUILD_ROLE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","role":{"id":"3","permissions":"3147008"}}`)})
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(speaker)})
	var queue voiceQueue
	v.link = &queue
	for _, muted := range []bool{true, false} {
		if u, err := s.ExchangeVoice(t.Context(), v.id, muted, false, "activityPriority", [][]byte{{1}}, nil); err != nil || !u.CanSpeak || !u.CanPriority || u.RequiresPTT || queue.priority == muted {
			t.Fatalf("speaker exchange = %+v, %v", u, err)
		}
	}
	if len(queue.packets) != 1 {
		t.Fatalf("Stage speaker queued %v; want one unmuted frame", &queue)
	}
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE_BATCH", Data: json.RawMessage(
		`{"voice_states":[` + listener + `,` + speaker + `]}`)})
	if queue.priority {
		t.Fatal("Stage demotion retained priority")
	}
	update, err := s.ExchangeVoice(t.Context(), v.id, false, false, "pttPriority", [][]byte{{2}}, nil)
	if update.CanPriority || queue.priority {
		t.Fatal("unarmed Stage speaker regained priority")
	}
	if err != nil || update.CanSpeak || !update.CanHear || len(queue.packets) != 0 || len(*sent) != 2 || !(*sent)[1].SelfMute {
		t.Fatalf("batch carried over an open microphone: %+v, %v, sent %+v", update, err, *sent)
	}
}

func TestVoiceGameThreadNoMic(t *testing.T) {
	s, sent := voiceSession(t, &fakeDoer{})
	s.onDispatch(gateway.Dispatch{Type: "GUILD_MEMBER_ADD", Data: json.RawMessage(`{"guild_id":"3","user":{"id":"1"},"roles":[]}`)})
	s.onDispatch(gateway.Dispatch{Type: "CHANNEL_CREATE", Data: json.RawMessage(
		`{"id":"5","guild_id":"3","type":15,"flags":4194304,"available_tags":[{"id":"7","name":"No Mic"}]}`)})
	s.onDispatch(gateway.Dispatch{Type: "THREAD_CREATE", Data: json.RawMessage(
		`{"id":"6","guild_id":"3","type":11,"parent_id":"5","thread_metadata":{"archived":false}}`)})
	a, ok := s.st.VoiceJoinAccess(1, 6)
	if !ok || !validIntent(a, "join", 0) || validIntent(a, "start", 0) || validIntent(a, "accept", 0) || validIntent(a, "stage", 0) {
		t.Fatalf("expected a guild voice join only, got %+v, %t", a, ok)
	}
	v := s.call
	queue := voiceQueue{mediaSessionID: "thread"}
	v.channel, v.link = 6, &queue
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(
		`{"guild_id":"3","user_id":"1","channel_id":"6","session_id":"here"}`)})
	if u, err := s.ExchangeVoice(t.Context(), v.id, false, false, "ptt", [][]byte{{1}}, nil); err != nil || len(queue.packets) != 1 || u.MediaSessionID != "" {
		t.Fatalf("thread exchange queued %v, media session %q, err %v", queue.packets, u.MediaSessionID, err)
	}
	s.onDispatch(gateway.Dispatch{Type: "THREAD_UPDATE", Data: json.RawMessage(`{"id":"6","guild_id":"3","applied_tags":["7"]}`)})
	if s.call != nil || v.ctx.Err() == nil || len(queue.packets) != 0 || len(*sent) != 1 || (*sent)[0].GuildID != 3 || (*sent)[0].ChannelID != 0 {
		t.Fatalf("No Mic did not purge media and leave immediately: queued %v, sent %+v", queue.packets, *sent)
	}
}

func TestVoiceDropOnAccessLoss(t *testing.T) {
	s, sent := voiceSession(t, &fakeDoer{})
	v := s.call
	s.onDispatch(gateway.Dispatch{Type: "CHANNEL_DELETE", Data: json.RawMessage(`{"id":"4","guild_id":"3","type":2}`)})
	if err := s.LeaveVoice(v.id); err != nil || v.ctx.Err() == nil || len(*sent) != 1 || (*sent)[0].ChannelID != 0 {
		t.Fatalf("channel deletion must release voice exactly once: %+v, %v", *sent, err)
	}
}

type voiceJoinSocket struct {
	ctx    context.Context
	cancel context.CancelFunc
	ready  []byte
	last   []byte
}

func (s *voiceJoinSocket) ReadMessage() ([]byte, bool, error) {
	if s.ready != nil {
		frame := s.ready
		s.ready = nil
		return frame, true, nil
	}
	<-s.ctx.Done()
	return nil, false, s.ctx.Err()
}

func (s *voiceJoinSocket) WriteMessage(data []byte, _ bool) error {
	frame, err := etf.Transcode(nil, data)
	s.last = frame
	return err
}

func (s *voiceJoinSocket) Close(int, string) error {
	s.cancel()
	return nil
}

func connectVoiceGateway(t *testing.T, s *Session) *voiceJoinSocket {
	t.Helper()
	s.resetVoice()
	frame, err := etf.Marshal(etf.Object{
		{Key: "op", Value: gateway.OpDispatch}, {Key: "s", Value: 1}, {Key: "t", Value: "READY"},
		{Key: "d", Value: etf.Object{{Key: "session_id", Value: "here"}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	enc, err := zstd.NewWriter(&buf, zstd.WithEncoderConcurrency(1))
	if err != nil {
		t.Fatal(err)
	}
	defer enc.Close()
	if _, err := enc.Write(frame); err != nil {
		t.Fatal(err)
	}
	if err := enc.Flush(); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	sock := &voiceJoinSocket{ctx: ctx, cancel: cancel, ready: buf.Bytes()}
	s.runCtx = ctx
	s.conn = gateway.New(gateway.Options{
		Token:      s.token,
		Properties: json.RawMessage(`{}`),
		Dial:       func(context.Context, string) (gateway.Socket, error) { return sock, nil },
	})
	go s.conn.Run(ctx)
	synctest.Wait()
	if s.conn.SessionID() != "here" {
		t.Fatal("voice gateway did not reach READY")
	}
	return sock
}

func TestVoiceRingAfterOwnJoin(t *testing.T) {
	for _, tc := range []struct {
		name, intent string
		revoke, ring bool
	}{
		{"friend", "start", false, true},
		{"quiet", "startSilent", false, false},
		{"no longer friends", "start", true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				f := &fakeDoer{}
				s, _ := voiceSession(t, f)
				sock := connectVoiceGateway(t, s)
				s.onDispatch(gateway.Dispatch{Type: "RELATIONSHIP_ADD", Data: json.RawMessage(`{"id":"2","user_id":"2","type":1}`)})
				if _, err := s.JoinVoice(t.Context(), 1, 4, tc.intent, 0, false, false); err == nil {
					t.Fatal("started a private call in a server")
				}
				if _, err := s.JoinVoice(t.Context(), 1, 20, tc.intent, 21, false, false); err == nil {
					t.Fatal("started a call with a stale message reference")
				}
				if _, err := s.JoinVoice(t.Context(), 1, 20, tc.intent, 0, false, false); err != nil {
					t.Fatal(err)
				}
				var join struct {
					Op int
					D  struct {
						Channel string `json:"channel_id"`
					}
				}
				if json.Unmarshal(sock.last, &join) != nil || join.Op != 4 || join.D.Channel != "20" {
					t.Fatalf("unexpected join %s", sock.last)
				}
				v := s.call
				s.onDispatch(gateway.Dispatch{Type: "CALL_CREATE", Data: json.RawMessage(`{"channel_id":"20","message_id":"21","region":"eu"}`)})
				if tc.revoke {
					s.onDispatch(gateway.Dispatch{Type: "RELATIONSHIP_REMOVE", Data: json.RawMessage(`{"id":"2","type":1}`)})
				}
				synctest.Wait()
				if len(f.reqs) != 0 {
					t.Fatal("rang before the local session joined")
				}
				for range 2 {
					s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"channel_id":"20","user_id":"1","session_id":"here"}`)})
				}
				synctest.Wait()
				if tc.ring {
					if len(f.reqs) != 1 || f.reqs[0].path != "/channels/20/call/ring" || f.reqs[0].header.Get("Authorization") != "current" {
						t.Fatal("expected one ring from the joining account")
					}
				} else if len(f.reqs) != 0 {
					t.Fatal("unexpected ring")
				}
				if v.ctx.Err() != nil {
					t.Fatal("call ended after joining")
				}
				s.onDispatch(gateway.Dispatch{Type: "CALL_CREATE", Data: json.RawMessage(`{"channel_id":"20","message_id":"22","region":"eu"}`)})
				if v.ctx.Err() == nil {
					t.Fatal("voice connection survived a replaced call")
				}
			})
		})
	}
}

func TestVoiceLostRenderer(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, sent := voiceSession(t, &fakeDoer{})
		v := s.call
		go s.watchVoice(v)
		time.Sleep(4 * time.Second)
		if _, err := s.ExchangeVoice(t.Context(), "old", true, true, "off", nil, nil); !errors.Is(err, errVoiceEnded) {
			t.Fatalf("stale exchange = %v", err)
		}
		time.Sleep(3 * time.Second)
		synctest.Wait()
		if v.ctx.Err() == nil || len(*sent) != 1 || (*sent)[0].ChannelID != 0 {
			t.Fatalf("missing renderer left voice active: %+v", *sent)
		}
	})
}
