package session

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/voice"
	"github.com/Wailscord/app/sdk/snowflake"
)

const sharing = `{"guild_id":"3","channel_id":"4","user_id":"2","session_id":"peer","self_stream":true}`

type viewer struct {
	*Session
	input StreamInput
	ops   []int
}

func joinedViewer(t *testing.T, private bool) *viewer {
	t.Helper()
	s, _ := voiceSession(t, &fakeDoer{})
	v := &viewer{Session: s, input: StreamInput{Watch: 1, OwnerID: 2, SessionID: "peer", Audio: true}}
	key := `{"stream_key":"guild:3:4:2"}`
	if private {
		key = `{"stream_key":"call:20:2"}`
		s.call.channel, s.call.guild = 20, 0
		s.onDispatch(gateway.Dispatch{Type: "CALL_CREATE", Data: json.RawMessage(`{"channel_id":"20","message_id":"21","region":"eu","voice_states":[
			{"channel_id":"20","user_id":"1","session_id":"here"},
			{"channel_id":"20","user_id":"2","session_id":"peer","self_stream":true}
		]}`)})
	} else {
		s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"3","channel_id":"4","user_id":"1","session_id":"here"}`)})
		s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(sharing)})
	}
	s.call.link = &voiceQueue{}
	s.call.send = func(_ context.Context, op int, payload any) error {
		data, err := json.Marshal(payload)
		if err != nil || string(data) != key {
			t.Errorf("op %d = %s, %v, want %s", op, data, err, key)
		}
		v.ops = append(v.ops, op)
		return err
	}
	return v
}

func (v *viewer) poll(t *testing.T, phase string) StreamUpdate {
	t.Helper()
	got, err := v.ExchangeStream(t.Context(), "current", v.input)
	if err != nil || got.Phase != phase {
		t.Fatalf("watch %d = %+v, %v, want %s", v.input.Watch, got, err, phase)
	}
	return got
}

func TestStreamWatchOrder(t *testing.T) {
	v := joinedViewer(t, false)
	if err := v.StopWatching("current", 1); err != nil {
		t.Fatal(err)
	}
	v.poll(t, "ended")
	v.input.Watch, v.input.SessionID = 2, "previous"
	v.poll(t, "ended")
	v.input.Watch, v.input.SessionID = 3, "peer"
	v.poll(t, "connecting")
	if err := v.StopWatching("current", 2); err != nil {
		t.Fatal(err)
	}
	v.input.Watch = 2
	v.poll(t, "ended")
	v.input.Watch = 3
	v.onDispatch(gateway.Dispatch{Type: "STREAM_DELETE", Data: json.RawMessage(`{"stream_key":"call:4:2"}`)})
	v.poll(t, "connecting")
	v.onDispatch(gateway.Dispatch{Type: "STREAM_SERVER_UPDATE", Data: json.RawMessage(`{"stream_key":"guild:3:4:2","endpoint":"media.invalid","token":"private"}`)})
	v.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE_BATCH", Data: json.RawMessage(`{"voice_states":[
		{"guild_id":"3","channel_id":"4","user_id":"2","session_id":"peer"},` + sharing + `]}`)})
	v.poll(t, "ended")
	v.input.Watch++
	v.poll(t, "connecting")
	v.onDispatch(gateway.Dispatch{Type: "STREAM_CREATE", Data: json.RawMessage(`{"stream_key":"guild:3:4:2","rtc_server_id":"43","paused":true}`)})
	if !v.poll(t, "connecting").Paused || v.call.viewers.open[v.input.Watch].active.room != 42 || v.call.viewers.open[v.input.Watch].active.link != nil {
		t.Fatal("new watch lost its RTC channel or reused credentials from the stopped stream")
	}
	v.onDispatch(gateway.Dispatch{Type: "STREAM_DELETE", Data: json.RawMessage(`{"stream_key":"guild:3:4:2"}`)})
	v.poll(t, "ended")
	if !slices.Equal(v.ops, []int{20, 19, 20}) || v.call == nil {
		t.Fatalf("stream ops = %v, want one local stop and no echo of the remote stop", v.ops)
	}
}

type viewerMedia struct {
	cameraQueue
	audio bool
}

func (m *viewerMedia) Restrict(gate voice.AudioGate) {
	m.audio = m.audio && gate.Receive
}

func (m *viewerMedia) Exchange(gate voice.AudioGate, packets [][]byte) (voice.Batch, error) {
	if gate.Send || gate.Priority || len(packets) != 0 {
		return voice.Batch{}, errors.New("viewer tried to transmit")
	}
	m.audio = gate.Receive
	out := voice.Batch{Phase: "connected"}
	if gate.Receive {
		out.Frames = []voice.Audio{{UserID: "2", Opus: []byte{1}}}
	}
	return out, nil
}

func TestStreamConcurrentWatches(t *testing.T) {
	v := joinedViewer(t, false)
	b := recordBroadcast(t, v.Session)
	b.dispatch("VOICE_STATE_UPDATE", `{"guild_id":"3","channel_id":"4","user_id":"5","session_id":"other","self_stream":true}`)
	first := v.input
	second := StreamInput{Watch: 2, OwnerID: 5, SessionID: "other", Audio: true}
	v.input = second
	v.poll(t, "connecting")
	v.input = first
	v.poll(t, "connecting")
	if !slices.Equal(b.ops, []int{20, 20}) || !slices.Equal(b.data, []string{`{"stream_key":"guild:3:4:5"}`, `{"stream_key":"guild:3:4:2"}`}) {
		t.Fatalf("initial watches = %v %v", b.ops, b.data)
	}
	b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:5","rtc_server_id":"80","viewer_ids":["1","2"]}`)
	b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:2","rtc_server_id":"90","viewer_ids":["5"]}`)
	connect := func(watch uint32) *viewerMedia {
		media := &viewerMedia{}
		_, cancel := context.WithCancel(t.Context())
		t.Cleanup(cancel)
		w := b.call.viewers.open[watch].active
		w.link, w.cancel = media, cancel
		return media
	}
	a, c := connect(1), connect(2)
	if !slices.Equal(v.poll(t, "connected").ViewerIDs, []snowflake.ID{5}) {
		t.Fatal("first stream received the wrong audience")
	}
	v.input = second
	if !slices.Equal(v.poll(t, "connected").ViewerIDs, []snowflake.ID{1, 2}) || !a.audio || !c.audio {
		t.Fatal("second stream lost audio or received the wrong audience")
	}
	b.dispatch("STREAM_UPDATE", `{"stream_key":"guild:3:4:2","paused":true}`)
	if a.audio || !c.audio || v.poll(t, "connected").Paused {
		t.Fatal("one stream's pause affected the other")
	}
	b.dispatch("STREAM_DELETE", `{"stream_key":"guild:3:4:2","unavailable":true}`)
	v.input = first
	if !v.poll(t, "connecting").Reconnecting || !c.audio {
		t.Fatal("one stream's recovery interrupted the other")
	}
	b.dispatch("VOICE_STATE_UPDATE_BATCH", `{"voice_states":[{"guild_id":"3","user_id":"2","channel_id":null},`+sharing+`]}`)
	v.poll(t, "ended")
	v.input = second
	v.poll(t, "connected")
	if !slices.Equal(b.ops, []int{20, 20, 19}) || b.data[2] != b.data[1] || !c.audio {
		t.Fatalf("broadcaster revocation = %v %v", b.ops, b.data)
	}
	if err := b.LeaveVoice("current"); err != nil || c.audio || !slices.Equal(b.ops, []int{20, 20, 19, 19}) || b.data[3] != b.data[0] {
		t.Fatalf("remaining subscription leaked after disconnect: %v %v %v", err, b.ops, b.data)
	}
}

func TestStreamDelayedWatches(t *testing.T) {
	v := joinedViewer(t, false)
	v.poll(t, "connecting")
	if err := v.StopWatching("current", 65); err != nil {
		t.Fatal(err)
	}
	v.poll(t, "connecting")
	v.input.Watch = 65
	v.poll(t, "ended")
	v.input.Watch = 66
	v.poll(t, "connecting")
	if err := v.StopWatching("current", 1); err != nil {
		t.Fatal(err)
	}
	v.poll(t, "connecting")
	if err := v.StopWatching("current", 66); err != nil {
		t.Fatal(err)
	}
	for _, id := range []uint32{1, 2, 64, 65, 66} {
		v.input.Watch = id
		v.poll(t, "ended")
	}
	if !slices.Equal(v.ops, []int{20, 19, 20, 19}) {
		t.Fatalf("late requests revived a retired stream: %v", v.ops)
	}
}

func TestStreamSpectatorUpdates(t *testing.T) {
	v := joinedViewer(t, true)
	v.poll(t, "connecting")
	dispatch := func(event, body string) {
		v.onDispatch(gateway.Dispatch{Type: event, Data: json.RawMessage(body)})
	}
	connect := func() {
		w := v.call.viewers.open[v.input.Watch].active
		_, cancel := context.WithCancel(t.Context())
		t.Cleanup(cancel)
		w.link, w.cancel = &viewerMedia{}, cancel
	}
	dispatch("STREAM_UPDATE", `{"stream_key":"call:20:2","viewer_ids":["1"]}`)
	dispatch("STREAM_CREATE", `{"stream_key":"call:20:2","rtc_server_id":"43"}`)
	connect()
	if got := v.poll(t, "connected").ViewerIDs; got != nil {
		t.Fatalf("audience from before the RTC room existed = %v", got)
	}
	dispatch("STREAM_UPDATE", `{"stream_key":"call:20:2","viewer_ids":["1","2","1","999"],"paused":true}`)
	dispatch("STREAM_UPDATE", `{"stream_key":"guild:3:20:2","viewer_ids":[]}`)
	out := v.poll(t, "connected")
	if !out.Paused || !slices.Equal(out.ViewerIDs, []snowflake.ID{1}) {
		t.Fatalf("private spectators = %+v", out)
	}
	dispatch("STREAM_UPDATE", `{"stream_key":"call:20:2","paused":false}`)
	if data, err := json.Marshal(v.poll(t, "connected")); err != nil || strings.Contains(string(data), "viewerIds") {
		t.Fatalf("unchanged viewers = %s, %v", data, err)
	}
	assertClear := func() {
		t.Helper()
		if data, err := json.Marshal(v.poll(t, "connected")); err != nil || !strings.Contains(string(data), `"viewerIds":[]`) {
			t.Fatalf("missing clear = %s, %v", data, err)
		}
	}
	for _, audience := range []string{`[]`, `null`, `["1","invalid"]`} {
		dispatch("STREAM_UPDATE", `{"stream_key":"call:20:2","viewer_ids":`+audience+`}`)
		assertClear()
	}
	dispatch("STREAM_UPDATE", `{"stream_key":"call:20:2","viewer_ids":["1"]}`)
	dispatch("STREAM_CREATE", `{"stream_key":"call:20:2","rtc_server_id":"44"}`)
	connect()
	assertClear()
	dispatch("STREAM_UPDATE", `{"stream_key":"call:20:2","viewer_ids":["1"]}`)
	dispatch("STREAM_DELETE", `{"stream_key":"call:20:2"}`)
	if got := v.poll(t, "ended").ViewerIDs; got != nil {
		t.Fatalf("ended audience = %v", got)
	}
}

func TestStreamPrivatePlayback(t *testing.T) {
	v := joinedViewer(t, true)
	v.poll(t, "connecting")
	v.onDispatch(gateway.Dispatch{Type: "STREAM_CREATE", Data: json.RawMessage(`{"stream_key":"call:20:2","rtc_server_id":"43","rtc_channel_id":"27"}`)})
	w := v.call.viewers.open[v.input.Watch].active
	if w.room != 27 {
		t.Fatalf("RTC room = %d, want explicit 27", w.room)
	}
	media := &viewerMedia{}
	ctx, cancel := context.WithCancel(v.call.ctx)
	defer cancel()
	w.link, w.cancel = media, cancel
	v.input.Sink = voice.VideoSink{ID: 1, Pixels: 256000}
	if len(v.poll(t, "connected").Frames) != 1 || media.video.Sinks["2"] != v.input.Sink || media.video.Camera {
		t.Fatal("expected owner audio and a receive-only screen tile")
	}
	v.onDispatch(gateway.Dispatch{Type: "STREAM_UPDATE", Data: json.RawMessage(`{"stream_key":"call:20:2","paused":true}`)})
	if media.audio || len(media.video.Sinks) != 0 || !v.poll(t, "connected").Paused {
		t.Fatal("pause did not discard audio and video")
	}
	v.onDispatch(gateway.Dispatch{Type: "STREAM_UPDATE", Data: json.RawMessage(`{"stream_key":"call:20:2","paused":false}`)})
	v.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"channel_id":"20","user_id":"1","session_id":"here","deaf":true}`)})
	if len(v.poll(t, "connected").Frames) != 0 || media.video.Sinks["2"] != v.input.Sink {
		t.Fatal("deafen must silence the share but leave the screen visible")
	}
	v.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"channel_id":"20","user_id":"1","session_id":"here"}`)})
	v.input.Audio = false
	if len(v.poll(t, "connected").Frames) != 0 {
		t.Fatal("stream mute allowed audio through")
	}
	v.input.Audio = true
	v.poll(t, "connected")
	v.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"channel_id":"20","user_id":"2","session_id":"other","self_stream":true}`)})
	v.poll(t, "ended")
	if ctx.Err() == nil || media.audio || len(media.video.Sinks) != 0 || v.call == nil || !slices.Equal(v.ops, []int{20, 19}) {
		t.Fatal("a replacement owner session must end just the share")
	}
}

func TestStreamUnsupportedCodec(t *testing.T) {
	v := joinedViewer(t, false)
	v.poll(t, "connecting")
	v.finishStreamLocked(v.call, v.call.viewers.open[v.input.Watch], true, voice.ErrStreamCodec)
	v.poll(t, "unsupported")
	v.input.Watch++
	v.poll(t, "connecting")
	if !slices.Equal(v.ops, []int{20, 19, 20}) {
		t.Fatalf("stream ops = %v, want a fresh subscription after codec failure", v.ops)
	}
}

func TestStreamDeleteReasons(t *testing.T) {
	for _, tc := range []struct{ code, want string }{
		{"stream_full", "full"}, {"unauthorized", "failed"}, {"safety_guild_rate_limited", "limited"},
		{"user_requested", "closed"}, {"private details", "closed"},
	} {
		t.Run(tc.code, func(t *testing.T) {
			v := joinedViewer(t, false)
			v.poll(t, "connecting")
			v.onDispatch(gateway.Dispatch{Type: "STREAM_DELETE", Data: json.RawMessage(
				`{"stream_key":"guild:3:4:2","unavailable":true,"reason":"` + tc.code + `"}`)})
			v.onDispatch(gateway.Dispatch{Type: "STREAM_CREATE", Data: json.RawMessage(`{"stream_key":"guild:3:4:2","rtc_server_id":"80"}`)})
			if got := v.poll(t, "ended"); got.Reason != tc.want || got.Reconnecting || v.call.viewers.open[v.input.Watch] != nil || !slices.Equal(v.ops, []int{20}) {
				t.Fatalf("delete = %+v, ops %v", got, v.ops)
			}
			v.input.Watch++
			if got := v.poll(t, "connecting"); got.Reason != "" || !slices.Equal(v.ops, []int{20, 20}) {
				t.Fatalf("explicit retry = %+v, ops %v", got, v.ops)
			}
		})
	}
}

func TestStreamUnavailable(t *testing.T) {
	v := joinedViewer(t, false)
	b := recordBroadcast(t, v.Session)
	v.poll(t, "connecting")
	b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:2","rtc_server_id":"80","viewer_ids":["1"]}`)
	w := v.call.viewers.open[v.input.Watch].active
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	media := &viewerMedia{}
	w.link, w.cancel, w.server = media, cancel, &voiceServer{Token: "old"}
	v.input.Sink = voice.VideoSink{ID: 1, Pixels: 256000}
	v.poll(t, "connected")
	const unavailable = `{"stream_key":"guild:3:4:2","unavailable":true}`
	b.dispatch("STREAM_DELETE", unavailable)
	if got := v.poll(t, "connecting"); !got.Reconnecting || got.ViewerIDs != nil || ctx.Err() == nil || media.audio || len(media.video.Sinks) != 0 ||
		w.server != nil || w.room != 0 || w.serverID != 0 || w.link != nil {
		t.Fatal("an outage retained a stream or old credentials")
	}
	b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:2","rtc_server_id":"82"}`)
	if !v.poll(t, "connecting").Reconnecting || w.link != nil || w.room != 81 {
		t.Fatal("the new room did not wait for fresh credentials")
	}
	_, fresh := context.WithCancel(t.Context())
	defer fresh()
	w.link, w.cancel = &viewerMedia{}, fresh
	if got := v.poll(t, "connected"); got.Reconnecting || got.ViewerIDs == nil || len(got.ViewerIDs) != 0 {
		t.Fatalf("resumed = %+v", got)
	}
	b.dispatch("STREAM_DELETE", unavailable)
	b.dispatch("VOICE_STATE_UPDATE_BATCH", `{"voice_states":[{"guild_id":"3","user_id":"2","channel_id":null},`+sharing+`]}`)
	b.dispatch("STREAM_SERVER_UPDATE", `{"stream_key":"guild:3:4:2","endpoint":"media.invalid","token":"new"}`)
	if got := v.poll(t, "ended"); got.Reconnecting || got.Reason != "" || !slices.Equal(b.ops, []int{20, 19}) {
		t.Fatalf("revoked watch = %+v, ops %v", got, b.ops)
	}
}

func TestStreamAckDeadline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		v := joinedViewer(t, false)
		b := recordBroadcast(t, v.Session)
		v.poll(t, "connecting")
		time.Sleep(5*time.Second - time.Millisecond)
		b.dispatch("STREAM_SERVER_UPDATE", `{"stream_key":"guild:3:4:2","endpoint":"media.invalid","token":"early"}`)
		v.poll(t, "connecting")
		time.Sleep(time.Millisecond)
		b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:2","rtc_server_id":"80"}`)
		if got := v.poll(t, "ended"); got.Reason != "failed" || !slices.Equal(b.ops, []int{20, 19}) {
			t.Fatalf("late ack = %+v, ops %v", got, b.ops)
		}
		for _, event := range []string{"STREAM_CREATE", "STREAM_UPDATE"} {
			v.input.Watch++
			v.poll(t, "connecting")
			b.dispatch(event, `{"stream_key":"guild:3:4:2","rtc_server_id":"80"}`)
			time.Sleep(6 * time.Second)
			v.poll(t, "connecting")
		}
	})
}

func TestStreamLostRenderer(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		v := joinedViewer(t, false)
		v.poll(t, "connecting")
		go v.watchVoice(v.call)
		time.Sleep(4 * time.Second)
		if _, err := v.ExchangeVoice(t.Context(), "current", true, false, "off", nil, nil); err != nil {
			t.Fatal(err)
		}
		time.Sleep(3 * time.Second)
		synctest.Wait()
		if _, err := v.ExchangeStream(t.Context(), "current", v.input); !errors.Is(err, errStreamFailed) {
			t.Fatalf("lost stream poll = %v, want stream failure", err)
		}
		if v.call == nil || !slices.Equal(v.ops, []int{20, 19}) {
			t.Fatal("lost stream poll did not release just the watch")
		}
		v.input.Watch++
		v.poll(t, "connecting")
		if err := v.LeaveVoice("current"); err != nil || !slices.Equal(v.ops, []int{20, 19, 20, 19}) {
			t.Fatalf("leaving voice did not also unsubscribe: %v, %v", v.ops, err)
		}
	})
}
