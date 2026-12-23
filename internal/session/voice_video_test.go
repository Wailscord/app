package session

import (
	"encoding/json"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/voice"
)

type cameraQueue struct {
	voiceQueue
	video voice.VideoInput
}

func (q *cameraQueue) ExchangeVideo(input voice.VideoInput) voice.VideoBatch {
	q.video = input
	return voice.VideoBatch{Available: true, Quality: 100}
}

func TestStageCameraConsent(t *testing.T) {
	s, sent := stageSession(t)
	q := &cameraQueue{}
	apply := func(kind, data string) {
		s.onDispatch(gateway.Dispatch{Type: kind, Data: json.RawMessage(data)})
	}
	const listener = `{"guild_id":"3","user_id":"1","channel_id":"5","session_id":"here","suppress":true}`
	const speaker = `{"guild_id":"3","user_id":"1","channel_id":"5","session_id":"here","self_mute":true}`
	const sharing = `{"guild_id":"3","user_id":"1","channel_id":"5","session_id":"here","self_mute":true,"self_video":true}`
	apply("GUILD_UPDATE", `{"id":"3","max_stage_video_channel_users":50}`)
	apply("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"1050112"}}`)
	apply("VOICE_STATE_UPDATE", `{"guild_id":"3","user_id":"2","channel_id":"5","self_video":true}`)
	apply("VOICE_STATE_UPDATE", `{"guild_id":"3","user_id":"7","channel_id":"5","suppress":true,"self_video":true}`)
	apply("VOICE_STATE_UPDATE", listener)
	s.call.link = q
	exchange := func(camera, available, sentFrame bool) {
		t.Helper()
		input := &voice.VideoInput{
			Camera: camera, Frame: &voice.CameraFrame{Data: []byte{1}, Key: true},
			Sinks: map[string]voice.VideoSink{"2": {ID: 8}, "7": {ID: 9}, "1": {ID: 10}},
		}
		update, err := s.ExchangeVoice(t.Context(), "current", true, false, "off", nil, input)
		if err != nil || update.Video == nil || update.Video.Available != available || (q.video.Frame != nil) != sentFrame {
			t.Fatalf("camera=%t: video=%+v queue=%+v err=%v", camera, update.Video, q.video, err)
		}
		if len(q.video.Sinks) != 1 || q.video.Sinks["2"].ID != 8 {
			t.Fatalf("expected only the other speaker, got %+v", q.video.Sinks)
		}
	}
	exchange(true, false, false)
	apply("VOICE_STATE_UPDATE", speaker)
	exchange(true, false, false)
	exchange(false, true, false)
	exchange(true, true, false)
	if len(*sent) != 1 || !(*sent)[0].SelfVideo || !(*sent)[0].SelfMute || len((*sent)[0].Tracks) != 1 ||
		(*sent)[0].Tracks[0] != (gateway.VideoTrack{Type: "video", RID: "100", Quality: 100}) {
		t.Fatalf("muted camera announcement = %+v", *sent)
	}
	apply("VOICE_STATE_UPDATE", sharing)
	exchange(true, true, true)
	apply("VOICE_STATE_UPDATE_BATCH", `{"voice_states":[`+listener+`,`+sharing+`]}`)
	if q.video.Camera || q.video.Frame != nil {
		t.Fatal("demotion left video queued")
	}
	exchange(true, false, false)
	if len(*sent) != 2 || (*sent)[1].SelfVideo || (*sent)[1].Tracks != nil {
		t.Fatalf("camera off announcement = %+v", *sent)
	}
	apply("VOICE_STATE_UPDATE", speaker)
	exchange(false, true, false)
	exchange(true, true, false)
	apply("VOICE_STATE_UPDATE", sharing)
	exchange(true, true, true)
	apply("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"1049600"}}`)
	apply("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"1050112"}}`)
	exchange(true, false, false)
}

func TestVoiceCameraConsent(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, sent := voiceSession(t, &fakeDoer{})
		q := &cameraQueue{}
		s.call.link = q
		apply := func(kind, data string) {
			s.onDispatch(gateway.Dispatch{Type: kind, Data: json.RawMessage(data)})
		}
		const off = `{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"here","self_video":false}`
		const on = `{"guild_id":"3","user_id":"1","channel_id":"4","session_id":"here","self_video":true}`
		const grant = `{"guild_id":"3","role":{"id":"3","permissions":"3147264"}}`
		apply("VOICE_STATE_UPDATE", off)
		exchange := func(camera, available, sentFrame bool) {
			t.Helper()
			input := &voice.VideoInput{Camera: camera, Frame: &voice.CameraFrame{Data: []byte{1}, Key: true}}
			update, err := s.ExchangeVoice(t.Context(), "current", true, false, "off", nil, input)
			if err != nil || update.Video == nil || update.Video.Available != available || (q.video.Frame != nil) != sentFrame {
				t.Fatalf("camera=%t: video=%+v queue=%+v err=%v", camera, update.Video, q.video, err)
			}
		}
		exchange(true, false, false)
		apply("GUILD_ROLE_UPDATE", grant)
		exchange(true, true, false)
		if len(*sent) != 2 || !(*sent)[1].SelfVideo || !(*sent)[1].SelfMute || (*sent)[1].Tracks != nil {
			t.Fatalf("expected muted camera announcement, got %+v", *sent)
		}
		exchange(true, true, false)
		apply("VOICE_STATE_UPDATE", on)
		exchange(true, true, true)
		apply("GUILD_ROLE_UPDATE", `{"guild_id":"3","role":{"id":"3","permissions":"3146752"}}`)
		if q.video.Camera || q.video.Frame != nil {
			t.Fatal("permission loss left video queued")
		}
		apply("GUILD_ROLE_UPDATE", grant)
		exchange(true, false, false)
		if (*sent)[len(*sent)-1].SelfVideo {
			t.Fatal("permission restoration restarted the camera")
		}
		apply("VOICE_STATE_UPDATE", off)
		exchange(false, true, false)
		exchange(true, true, false)
		time.Sleep(5 * time.Second)
		exchange(true, false, false)
		exchange(false, true, false)
		exchange(true, true, false)
		apply("VOICE_STATE_UPDATE", on)
		exchange(true, true, true)
		apply("VOICE_STATE_UPDATE", off)
		apply("VOICE_STATE_UPDATE", on)
		exchange(true, false, false)
		apply("VOICE_STATE_UPDATE", off)
		exchange(false, true, false)
		exchange(true, true, false)
		apply("VOICE_STATE_UPDATE", on)
		exchange(true, true, true)
		apply("VOICE_STATE_UPDATE_BATCH", `{"voice_states":[`+off+`,`+on+`]}`)
		if q.video.Camera || q.video.Frame != nil {
			t.Fatal("camera stayed active after a batched revocation")
		}
		exchange(true, false, false)
	})
}
