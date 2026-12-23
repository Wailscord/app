package session

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/voice"
	"github.com/Wailscord/app/sdk/snowflake"
)

const ownStream = `{"guild_id":"3","channel_id":"4","user_id":"1","session_id":"here","self_stream":true}`

var screen720 = voice.ScreenProfile{Resolution: 720, FPS: 30, Width: 1280, Height: 720}

type broadcast struct {
	*Session
	ops  []int
	data []string
}

func recordBroadcast(t *testing.T, s *Session) *broadcast {
	t.Helper()
	b := &broadcast{Session: s}
	s.call.send = func(_ context.Context, op int, payload any) error {
		data, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		b.ops = append(b.ops, op)
		b.data = append(b.data, string(data))
		return nil
	}
	return b
}

func (b *broadcast) dispatch(kind, data string) {
	b.onDispatch(gateway.Dispatch{Type: kind, Data: json.RawMessage(data)})
}

func (b *broadcast) publish(t *testing.T, share uint32, paused bool, phase string, quality int) {
	t.Helper()
	input := ScreenInput{Share: share, Profile: screen720, Paused: paused, Frame: &voice.CameraFrame{Data: []byte{1}, Key: true}}
	out, err := b.ExchangeScreen(t.Context(), "current", input)
	if err != nil || out.Phase != phase || out.Quality != quality {
		t.Fatalf("screen %d = %+v, %v, want %s at %d", share, out, err, phase, quality)
	}
}

func TestScreenSpectatorsSeparateFromWatch(t *testing.T) {
	v := joinedViewer(t, false)
	b := recordBroadcast(t, v.Session)
	b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3147264"}}`)
	v.poll(t, "connecting")
	b.publish(t, 1, false, "connecting", 0)
	b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:1","rtc_server_id":"90","viewer_ids":["2","2","1","6"]}`)
	b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:2","rtc_server_id":"80","viewer_ids":["1"]}`)
	_, cancel := context.WithCancel(t.Context())
	defer cancel()
	b.call.publisher.active.link, b.call.publisher.active.cancel = &cameraQueue{}, cancel
	b.call.viewers.open[v.input.Watch].active.link, b.call.viewers.open[v.input.Watch].active.cancel = &viewerMedia{}, cancel
	poll := func(phase string) []snowflake.ID {
		t.Helper()
		out, err := b.ExchangeScreen(t.Context(), "current", ScreenInput{Share: 1})
		if err != nil || out.Phase != phase {
			t.Fatalf("publish = %+v, %v", out, err)
		}
		return out.ViewerIDs
	}
	if poll("connecting") != nil {
		t.Fatal("spectators exposed before self_stream")
	}
	b.dispatch("VOICE_STATE_UPDATE", ownStream)
	if got := poll("connected"); !slices.Equal(got, []snowflake.ID{2}) {
		t.Fatalf("publisher audience = %v", got)
	}
	if got := v.poll(t, "connected").ViewerIDs; !slices.Equal(got, []snowflake.ID{1}) {
		t.Fatalf("watch audience = %v", got)
	}
	b.dispatch("STREAM_UPDATE", `{"stream_key":"guild:3:4:1","viewer_ids":["2"]}`)
	b.dispatch("VOICE_STATE_UPDATE", `{"guild_id":"3","channel_id":null,"user_id":"2","session_id":"peer"}`)
	if got := poll("connected"); got == nil || len(got) != 0 {
		t.Fatalf("departed viewer = %v", got)
	}
	b.dispatch("STREAM_UPDATE", `{"stream_key":"guild:3:4:1","viewer_ids":["2"]}`)
	b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3146752"}}`)
	if poll("ended") != nil {
		t.Fatal("revoked publisher received spectators")
	}
}

func TestScreenAlongsideViewer(t *testing.T) {
	v := joinedViewer(t, false)
	b := recordBroadcast(t, v.Session)
	v.poll(t, "connecting")
	b.publish(t, 1, false, "ended", 0)
	b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3147264"}}`)
	b.publish(t, 1, false, "ended", 0)
	b.publish(t, 2, false, "connecting", 0)
	if !slices.Equal(b.ops, []int{20, 18}) || b.data[1] != `{"type":"guild","guild_id":"3","channel_id":"4","preferred_region":null}` {
		t.Fatalf("watch and publish = %v %v", b.ops, b.data)
	}
	b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:2","rtc_server_id":"80"}`)
	b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:1","rtc_server_id":"90"}`)
	w := b.call.publisher.active
	if w.room != 89 || b.call.viewers.open[v.input.Watch].active.room != 79 {
		t.Fatal("publisher and viewer shared an RTC room")
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	q := &cameraQueue{}
	w.link, w.cancel = q, cancel
	b.publish(t, 2, false, "connecting", 0)
	if q.video.Camera || q.video.Frame != nil {
		t.Fatal("frame sent before a local self_stream confirmation")
	}
	b.dispatch("VOICE_STATE_UPDATE", ownStream)
	b.publish(t, 2, false, "connected", 100)
	if !q.video.Camera || q.video.Frame == nil || q.video.Sinks != nil {
		t.Fatal("expected only the selected source on the publisher")
	}
	b.publish(t, 2, true, "connected", 0)
	b.dispatch("STREAM_UPDATE", `{"stream_key":"guild:3:4:1","paused":false}`)
	b.publish(t, 2, true, "connected", 0)
	if q.video.Camera || q.video.Frame != nil || b.data[2] != `{"stream_key":"guild:3:4:1","paused":true}` {
		t.Fatal("pause did not discard queued pictures")
	}
	b.publish(t, 2, false, "connected", 100)
	if q.video.Frame != nil || b.data[3] != `{"stream_key":"guild:3:4:1","paused":false}` {
		t.Fatal("resume reused a pre-pause frame")
	}
	b.publish(t, 2, false, "connected", 100)
	b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3146752"}}`)
	b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3147264"}}`)
	b.publish(t, 2, false, "ended", 0)
	v.poll(t, "connecting")
	if ctx.Err() == nil || q.video.Frame != nil || !slices.Equal(b.ops, []int{20, 18, 22, 22, 19}) || b.data[4] != `{"stream_key":"guild:3:4:1"}` {
		t.Fatalf("revocation must release only the local share: %v %v", b.ops, b.data)
	}
}

func TestScreenProfileRevocation(t *testing.T) {
	b := recordBroadcast(t, joinedViewer(t, false).Session)
	b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3147264"}}`)
	poll := func(share uint32, profile voice.ScreenProfile, want string) {
		t.Helper()
		input := ScreenInput{Share: share, Profile: profile}
		out, err := b.ExchangeScreen(t.Context(), "current", input)
		if err != nil || out.Phase != want {
			t.Fatalf("share %d = %+v, %v, want %s", share, out, err, want)
		}
	}
	hd := voice.ScreenProfile{Resolution: 1440, FPS: 60, Width: 2560, Height: 1440}
	poll(1, hd, "ended")
	b.dispatch("GUILD_UPDATE", `{"id":"3","premium_tier":2}`)
	poll(1, hd, "ended")
	poll(2, hd, "connecting")
	b.dispatch("GUILD_UPDATE", `{"id":"3","premium_tier":1}`)
	b.dispatch("GUILD_UPDATE", `{"id":"3","premium_tier":2}`)
	poll(2, hd, "ended")
	poll(3, screen720, "connecting")
	poll(3, hd, "connecting")
	poll(3, voice.ScreenProfile{}, "connecting")
	b.dispatch("GUILD_UPDATE", `{"id":"3","premium_tier":1}`)
	poll(3, screen720, "ended")
	if !slices.Equal(b.ops, []int{18, 19, 18, 19}) {
		t.Fatalf("unexpected stream signals %v", b.ops)
	}
}

func TestScreenPrivateSource(t *testing.T) {
	b := recordBroadcast(t, joinedViewer(t, true).Session)
	input := ScreenInput{Share: 1, Profile: voice.ScreenProfile{Resolution: 0, FPS: 60, Width: 900, Height: 1440}}
	poll := func(want string) {
		t.Helper()
		out, err := b.ExchangeScreen(t.Context(), "current", input)
		if err != nil || out.Phase != want {
			t.Fatalf("source = %+v, %v, want %s", out, err, want)
		}
	}
	poll("ended")
	b.dispatch("USER_UPDATE", `{"id":"1","premium_type":2}`)
	input.Share++
	poll("connecting")
	b.dispatch("USER_UPDATE", `{"id":"1","premium_type":3}`)
	poll("ended")
	input.Share++
	input.Profile.FPS = 5
	poll("connecting")
}

func TestClientOptionUnlocksStreamQuality(t *testing.T) {
	b := recordBroadcast(t, joinedViewer(t, true).Session)
	source := voice.ScreenProfile{Resolution: 0, FPS: 60, Width: 2560, Height: 1440}
	for share, step := range []struct {
		unlocked bool
		want     string
	}{{false, "ended"}, {true, "connecting"}, {false, "ended"}} {
		if err := b.SetClientOptions(ClientOptions{AccountLimit: 5, StreamUnlocked: step.unlocked}); err != nil {
			t.Fatal(err)
		}
		out, err := b.ExchangeScreen(t.Context(), "current", ScreenInput{Share: uint32(share + 1), Profile: source})
		if err != nil || out.Phase != step.want {
			t.Fatalf("unlocked %v = %+v, %v, want %s", step.unlocked, out, err, step.want)
		}
	}
}

func TestScreenSoundConsent(t *testing.T) {
	b := recordBroadcast(t, joinedViewer(t, false).Session)
	q := &voiceQueue{}
	poll := func(share uint32, sound, pause bool, phase string) {
		t.Helper()
		in := ScreenInput{Share: share, Profile: screen720, Audio: sound, Paused: pause, Packets: [][]byte{{1, 2}}}
		out, err := b.ExchangeScreen(t.Context(), "current", in)
		if err != nil || out.Phase != phase {
			t.Fatalf("exchange %+v = %+v, %v, want %s", in, out, err, phase)
		}
	}
	const videoOnly = `{"guild_id":"3","role":{"id":"3","permissions":"1050112"}}`
	const speaker = `{"guild_id":"3","role":{"id":"3","permissions":"3147264"}}`
	b.dispatch("GUILD_ROLE_UPDATE", videoOnly)
	poll(1, true, false, "ended")
	poll(2, false, false, "connecting")
	b.dispatch("GUILD_ROLE_UPDATE", speaker)
	poll(2, true, false, "ended")
	poll(3, true, false, "connecting")
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	w := b.call.publisher.active
	w.link, w.cancel = q, cancel
	poll(3, true, false, "connecting")
	if len(q.packets) != 0 {
		t.Fatal("sent sound without gateway confirmation")
	}
	b.dispatch("VOICE_STATE_UPDATE", ownStream)
	poll(3, true, false, "connected")
	poll(3, false, false, "connected")
	poll(3, true, true, "connected")
	poll(3, true, false, "connected")
	if q.priority || len(q.packets) != 1 || !slices.Equal(q.packets[0], []byte{1, 2}) {
		t.Fatalf("mute, pause or resume forwarded stale packets: %v", q)
	}
	b.dispatch("GUILD_ROLE_UPDATE", videoOnly)
	b.dispatch("GUILD_ROLE_UPDATE", speaker)
	poll(3, true, false, "ended")
	if ctx.Err() == nil || len(q.packets) != 0 || b.call == nil {
		t.Fatal("losing SPEAK must release the sound share but not the call")
	}
}

func TestScreenPrivateStop(t *testing.T) {
	v := joinedViewer(t, true)
	b := recordBroadcast(t, v.Session)
	if err := b.StopSharing("current", 3); err != nil {
		t.Fatal(err)
	}
	b.publish(t, 3, false, "ended", 0)
	b.publish(t, 4, false, "connecting", 0)
	if err := b.StopSharing("current", 2); err != nil {
		t.Fatal(err)
	}
	b.publish(t, 4, false, "connecting", 0)
	if !slices.Equal(b.ops, []int{18}) || b.data[0] != `{"type":"call","guild_id":null,"channel_id":"20","preferred_region":"eu"}` {
		t.Fatalf("private stream request = %v %v", b.ops, b.data)
	}
	b.dispatch("STREAM_SERVER_UPDATE", `{"stream_key":"call:20:1","endpoint":"media.invalid","token":"private"}`)
	if err := b.StopSharing("current", 4); err != nil {
		t.Fatal(err)
	}
	b.publish(t, 4, false, "ended", 0)
	b.publish(t, 5, false, "connecting", 0)
	b.dispatch("STREAM_CREATE", `{"stream_key":"call:20:1","rtc_server_id":"80"}`)
	if b.call.publisher.active.link != nil || b.data[1] != `{"stream_key":"call:20:1"}` {
		t.Fatal("a stopped share passed its credentials to a new one")
	}
	b.dispatch("STREAM_DELETE", `{"stream_key":"call:20:1"}`)
	b.publish(t, 5, false, "ended", 0)
	b.publish(t, 6, false, "connecting", 0)
	b.finishStreamLocked(b.call, &b.call.publisher, true, voice.ErrStreamCodec)
	b.publish(t, 6, false, "unsupported", 0)
	if !slices.Equal(b.ops, []int{18, 19, 18, 18, 19}) || b.call == nil {
		t.Fatal("unexpected stop echo or codec failure ended the call")
	}
}

func TestScreenStageConsent(t *testing.T) {
	s, _ := stageSession(t)
	b := recordBroadcast(t, s)
	b.dispatch("GUILD_UPDATE", `{"id":"3","max_stage_video_channel_users":50}`)
	b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"1050112"}}`)
	const listener = `{"guild_id":"3","user_id":"1","channel_id":"5","session_id":"here","suppress":true}`
	const speaker = `{"guild_id":"3","user_id":"1","channel_id":"5","session_id":"here","self_mute":true}`
	b.dispatch("VOICE_STATE_UPDATE", listener)
	b.call.link = &voiceQueue{}
	b.publish(t, 1, false, "ended", 0)
	b.dispatch("VOICE_STATE_UPDATE", speaker)
	b.publish(t, 2, false, "connecting", 0)
	b.dispatch("VOICE_STATE_UPDATE_BATCH", `{"voice_states":[`+listener+`,`+speaker+`]}`)
	b.publish(t, 2, false, "ended", 0)
	b.publish(t, 3, false, "connecting", 0)
	b.dispatch("VOICE_STATE_UPDATE", `{"guild_id":"3","channel_id":"5","user_id":"2","self_stream":true}`)
	b.publish(t, 3, false, "ended", 0)
	if b.call == nil || !slices.Equal(b.ops, []int{18, 19, 18, 19}) {
		t.Fatalf("Stage ownership changes = %v", b.ops)
	}
}

func TestScreenStageAckDeadline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, _ := stageSession(t)
		b := recordBroadcast(t, s)
		b.dispatch("GUILD_UPDATE", `{"id":"3","max_stage_video_channel_users":50}`)
		b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"1050112"}}`)
		b.dispatch("VOICE_STATE_UPDATE", `{"guild_id":"3","user_id":"1","channel_id":"5","session_id":"here","self_mute":true}`)
		b.call.link = &voiceQueue{}
		b.publish(t, 1, false, "connecting", 0)
		time.Sleep(12*time.Second - time.Millisecond)
		b.publish(t, 1, false, "connecting", 0)
		time.Sleep(time.Millisecond)
		out, err := s.ExchangeScreen(t.Context(), "current", ScreenInput{Share: 1})
		if err != nil || out.Phase != "ended" || out.Reason != "failed" || !slices.Equal(b.ops, []int{18, 19}) {
			t.Fatalf("missing Stage ack = %+v, %v, ops %v", out, err, b.ops)
		}
	})
}

func TestScreenUnavailableAndLimited(t *testing.T) {
	v := joinedViewer(t, false)
	b := recordBroadcast(t, v.Session)
	b.dispatch("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3147264"}}`)
	v.poll(t, "connecting")
	b.publish(t, 1, false, "connecting", 0)
	b.dispatch("VOICE_STATE_UPDATE", ownStream)
	b.dispatch("STREAM_CREATE", `{"stream_key":"guild:3:4:1","rtc_server_id":"80"}`)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	w := b.call.publisher.active
	w.link, w.cancel = &cameraQueue{}, cancel
	b.dispatch("STREAM_DELETE", `{"stream_key":"guild:3:4:1","unavailable":true}`)
	out, err := b.ExchangeScreen(t.Context(), "current", ScreenInput{Share: 1})
	if err != nil || !out.Reconnecting || out.Quality != 0 || w.link != nil || ctx.Err() == nil {
		t.Fatalf("unavailable screen = %+v, %v", out, err)
	}
	b.dispatch("STREAM_DELETE", `{"stream_key":"guild:3:4:1","reason":"safety_guild_rate_limited"}`)
	out, err = b.ExchangeScreen(t.Context(), "current", ScreenInput{Share: 1})
	if err != nil || out.Phase != "ended" || out.Reason != "limited" || out.Reconnecting || !slices.Equal(b.ops, []int{20, 18}) {
		t.Fatalf("limited screen = %+v, %v, ops %v", out, err, b.ops)
	}
	v.poll(t, "connecting")
}

func TestScreenLostRenderer(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := recordBroadcast(t, joinedViewer(t, true).Session)
		b.publish(t, 1, false, "connecting", 0)
		go b.watchVoice(b.call)
		time.Sleep(4 * time.Second)
		if _, err := b.ExchangeVoice(t.Context(), "current", true, false, "off", nil, nil); err != nil {
			t.Fatal(err)
		}
		time.Sleep(3 * time.Second)
		synctest.Wait()
		if _, err := b.ExchangeScreen(t.Context(), "current", ScreenInput{Share: 1}); !errors.Is(err, errStreamFailed) {
			t.Fatalf("lost renderer = %v", err)
		}
		b.publish(t, 2, false, "connecting", 0)
		if err := b.LeaveVoice("current"); err != nil || !slices.Equal(b.ops, []int{18, 19, 18, 19}) {
			t.Fatalf("release on timeout and leave = %v, %v", b.ops, err)
		}
	})
}
