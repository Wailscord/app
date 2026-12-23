package voice

import (
	"bytes"
	"encoding/json"
	"testing"
	"testing/synctest"

	"github.com/thomas-vilte/dave-go/frame"
)

func TestCameraTileBudget(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := startPeer(t, Credentials{ServerID: 112233, ChannelID: 456789, UserID: 123456, Stage: true})
		g.control(4, map[string]any{"mode": modeAES, "video_codec": "VP9", "secret_key": [32]byte{1}, "dave_protocol_version": 0})
		g.expectOp(t, 12)
		for user, ssrc := range map[string]uint32{"100": 88, "200": 90, "300": 92} {
			g.control(12, map[string]any{"user_id": user, "audio_ssrc": ssrc + 100, "streams": []videoStream{
				{Type: "video", SSRC: ssrc, Active: true},
			}})
		}
		check := func(sinks map[string]VideoSink, level int) {
			t.Helper()
			g.link.ExchangeVideo(VideoInput{Sinks: sinks})
			mediaTick()
			var request struct {
				Op int `json:"op"`
				D  struct {
					First  int  `json:"88"`
					Second *int `json:"90"`
					Hidden *int `json:"92"`
				} `json:"d"`
			}
			if err := json.Unmarshal(g.next(t, "JSON"), &request); err != nil || request.Op != 15 || request.D.First != level ||
				request.D.Hidden != nil || (request.D.Second != nil) != (len(sinks) == 2) || request.D.Second != nil && *request.D.Second != level {
				t.Fatalf("expected %d visible cameras at %d, got %+v: %v", len(sinks), level, request, err)
			}
		}
		check(map[string]VideoSink{"100": {ID: 1, Pixels: 230400}, "200": {ID: 2, Pixels: 230400}}, 90)
		check(map[string]VideoSink{"100": {ID: 1, Pixels: 230400}}, 100)
	})
}

func TestLinkStageVideo(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := startPeer(t, Credentials{ServerID: 112233, ChannelID: 456789, UserID: 123456, Stage: true})
		secret := [32]byte{1, 2, 3, 4}
		g.control(4, map[string]any{"mode": modeAES, "video_codec": "VP9", "secret_key": secret, "dave_protocol_version": 0})
		if d := g.expectOp(t, 12); d.VideoSSRC != 0 || len(d.Streams) != 0 {
			t.Fatal("joined Stage with an active camera")
		}
		rtp, err := newTransport(modeAES, secret[:], remoteSSRC)
		if err != nil {
			t.Fatal(err)
		}
		rtp.counter = 1 << 31
		picture := bytes.Repeat([]byte{0x82, 0x49, 0x83, 0x42}, 500)
		input := VideoInput{Camera: true, Frame: &CameraFrame{Data: picture, Key: true, Timestamp: 90000}}
		if !g.link.ExchangeVideo(input).Available {
			t.Fatal("negotiated Stage camera unavailable")
		}
		mediaTick()
		expectVideoAnnouncement(t, g, "video", true, ScreenProfile{Width: 1280, Height: 720, FPS: 30}, 2_500_000)
		var receiver videoReceiver
		for i := range 2 {
			ssrc, seq, ts, payload, err := rtp.openVideo(g.next(t, "UDP"))
			if err != nil || ssrc != 43 || ts != 90000 {
				t.Fatalf("Stage camera SSRC %d timestamp %d: %v", ssrc, ts, err)
			}
			wire, key := receiver.push(seq, ts, payload)
			if i == 1 && (!key || !bytes.Equal(wire, picture)) {
				t.Fatal("transport decryption did not yield the original Stage picture")
			}
		}
		g.link.ExchangeVideo(input)
		g.control(15, map[string]int{"43": 0})
		mediaTick()
		if d := g.expectOp(t, 12); len(d.Streams) != 1 || d.Streams[0].Active || len(g.writes) != 0 {
			t.Fatal("Stage camera ignored sink pause")
		}
		g.control(14, map[string]string{"video_codec": "H264"})
		mediaTick()
		if d := g.expectOp(t, 12); d.VideoSSRC != 0 || len(d.Streams) != 0 {
			t.Fatal("Stage camera still announced after codec loss")
		}

		const user = "987654"
		g.control(12, map[string]any{"user_id": user, "audio_ssrc": remoteSSRC, "streams": []videoStream{
			{Type: "video", SSRC: 88, Active: true},
		}})
		view := VideoInput{Sinks: map[string]VideoSink{user: {ID: 7, Pixels: 230400}}}
		if g.link.ExchangeVideo(view).Available {
			t.Fatal("unsupported outbound codec reported as available")
		}
		mediaTick()
		g.expectOp(t, 15)
		var sender videoSender
		send := func(ts uint32, key, corrupt bool, data []byte) {
			t.Helper()
			if err := sender.send(rtp, 88, ts, key, data, func(packet []byte) error {
				if corrupt {
					packet[len(packet)-5] ^= 1
				}
				g.datagram(packet)
				return nil
			}); err != nil {
				t.Fatal(err)
			}
		}
		small := []byte{0x82, 0x49, 0x83, 0x42}
		send(100, true, false, small)
		send(200, false, true, small)
		send(300, false, false, small)
		send(400, true, false, picture)
		send(500, false, false, bytes.Repeat([]byte{0x33}, len(picture)))
		frames := g.link.ExchangeVideo(view).Frames
		if len(frames) != 3 || frames[0].Timestamp != 100 || !bytes.Equal(frames[0].Data, small) ||
			frames[1].Timestamp != 400 || !frames[1].Key || !bytes.Equal(frames[1].Data, picture) ||
			frames[2].Timestamp != 500 || frames[2].Key || frames[2].SinkID != 7 || frames[2].UserID != user {
			t.Fatalf("expected intact frames at 100, 400 and 500 after loss, got %d pictures", len(frames))
		}
		send(600, true, false, small)
		g.control(13, map[string]string{"user_id": user})
		send(700, true, false, small)
		if len(g.link.ExchangeVideo(view).Frames) != 0 {
			t.Fatal("Stage disconnect retained queued pictures or SSRC bindings")
		}
	})
}

func testPeerVideo(t *testing.T, g *peerGateway, user string, rtp *transport, localKey, remoteKey []byte, lastNonce uint32) {
	t.Helper()
	picture := bytes.Repeat([]byte{0x82, 0x49, 0x83, 0x42}, 730)
	input := VideoInput{Camera: true, Frame: &CameraFrame{Data: picture, Key: true, Timestamp: 90000}}
	if !g.link.ExchangeVideo(input).Available {
		t.Fatal("negotiated VP9 unavailable")
	}
	mediaTick()
	g.expectOp(t, 12)
	var receiver videoReceiver
	for i := range 3 {
		ssrc, seq, ts, payload, err := rtp.openVideo(g.next(t, "UDP"))
		if err != nil || ssrc != 43 || ts != 90000 {
			t.Fatalf("outbound camera SSRC %d timestamp %d: %v", ssrc, ts, err)
		}
		wire, key := receiver.push(seq, ts, payload)
		if i < 2 {
			if len(wire) != 0 {
				t.Fatal("decoder received a partial frame")
			}
			continue
		}
		got, nonce, err := frame.Decrypt(frame.DecryptParams{Ciphertext: wire, Key: localKey})
		if err != nil || !key || nonce <= lastNonce || !bytes.Equal(got, picture) {
			t.Fatalf("DAVE video after audio: keyframe=%v nonce=%d size=%d err=%v", key, nonce, len(got), err)
		}
	}
	g.control(15, map[string]int{"any": 100, "43": 0})
	if got := g.link.ExchangeVideo(input); got.Quality != 0 || !got.Available {
		t.Fatalf("paused camera = %+v", got)
	}
	mediaTick()
	g.expectOp(t, 12)
	g.control(15, map[string]int{"any": 50})
	input.Frame.Key = false
	g.link.ExchangeVideo(input)
	mediaTick()
	g.expectOp(t, 12)
	if len(g.writes) != 0 {
		t.Fatal("sent a delta after pause without a new keyframe")
	}
	input.Frame.Key = true
	g.link.ExchangeVideo(input)
	g.control(14, map[string]string{"video_codec": "H264"})
	g.control(14, map[string]string{"video_codec": "VP9"})
	if g.link.ExchangeVideo(input).Available {
		t.Fatal("codec change restarted a camera without consent")
	}
	mediaTick()
	g.expectOp(t, 12)
	if len(g.writes) != 0 {
		t.Fatal("codec change retained an outgoing picture")
	}
	testRemoteVideo(t, g, user, rtp, remoteKey, picture)
}

func testRemoteVideo(t *testing.T, g *peerGateway, user string, rtp *transport, key, picture []byte) {
	t.Helper()
	const remote = 88
	g.control(12, map[string]any{"user_id": user, "audio_ssrc": remoteSSRC, "streams": []videoStream{
		{Type: "video", SSRC: 90, Quality: 100}, {Type: "video", SSRC: remote, Quality: 50, Active: true},
	}})
	input := VideoInput{Sinks: map[string]VideoSink{user: {ID: 1, Pixels: 230400}}}
	g.link.ExchangeVideo(input)
	mediaTick()
	var request struct {
		Op int `json:"op"`
		D  struct {
			Pixels map[string]int `json:"pixelCounts"`
		} `json:"d"`
	}
	if err := json.Unmarshal(g.next(t, "JSON"), &request); err != nil || request.Op != 15 || request.D.Pixels["88"] != 230400 || len(request.D.Pixels) != 1 {
		t.Fatalf("expected just the active camera, got %+v: %v", request, err)
	}
	var sender videoSender
	send := func(timestamp uint32, data []byte) {
		t.Helper()
		if err := sender.send(rtp, remote, timestamp, true, data, func(p []byte) error {
			g.datagram(p)
			return nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	seal := func(n uint32) []byte {
		t.Helper()
		data, err := frame.Encrypt(frame.EncryptParams{Key: key, TruncatedNonce: n, Plaintext: picture})
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	bad := seal(3)
	bad[0] ^= 1
	send(100, bad)
	send(200, picture)
	good := seal(4)
	send(300, good)
	send(400, good)
	frames := g.link.ExchangeVideo(input).Frames
	if len(frames) != 1 || !frames[0].Key || frames[0].UserID != user || frames[0].SinkID != 1 || frames[0].Timestamp != 300 || !bytes.Equal(frames[0].Data, picture) {
		t.Fatalf("expected only the authenticated picture at 300, got %d pictures", len(frames))
	}
	send(500, seal(5))
	input.Sinks = map[string]VideoSink{user: {ID: 2, Pixels: 10000}}
	if len(g.link.ExchangeVideo(input).Frames) != 0 {
		t.Fatal("a replacement tile inherited its predecessor's frames")
	}
	mediaTick()
	g.expectOp(t, 15)
	send(600, seal(6))
	g.control(12, map[string]any{"user_id": user, "audio_ssrc": remoteSSRC, "streams": []videoStream{}})
	if len(g.link.ExchangeVideo(input).Frames) != 0 {
		t.Fatal("frames survived peer camera shutdown")
	}
}
