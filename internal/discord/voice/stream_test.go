package voice

import (
	"bytes"
	"encoding/json"
	"errors"
	"testing"
	"testing/synctest"
	"time"

	"github.com/thomas-vilte/dave-go/frame"
)

func TestStreamViewer(t *testing.T) {
	for _, stage := range []bool{false, true} {
		name := "DAVE"
		if stage {
			name = "Stage"
		}
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) { testStreamViewer(t, stage) })
		})
	}
}

func connectStreamPeer(t *testing.T, auth Credentials, secret [32]byte, bitrate int) (*peerGateway, []byte, []byte) {
	t.Helper()
	g := startPeer(t, auth)
	description := map[string]any{"mode": modeAES, "secret_key": secret, "audio_codec": "opus", "video_codec": "VP9"}
	if !auth.Stage {
		description["dave_protocol_version"] = 1
	}
	g.control(4, description)
	other := auth.StreamOwner
	if auth.Publishing {
		expectScreen(t, g, false, auth.ScreenProfile, bitrate)
		other = 987654
	}
	if auth.Stage {
		return g, nil, nil
	}
	sender := peerExternalSender(t)
	g.send(message{binary: true, data: append([]byte{0, 1, 25}, sender...)})
	g.control(11, map[string]any{"user_ids": []string{other.String()}})
	kp := g.next(t, "MLS")
	welcome, local, remote, _ := peerInvite(t, auth, other, sender, kp[1:])
	g.send(message{binary: true, data: append([]byte{0, 2, 30, 0, 1}, welcome...)})
	g.expectOp(t, 23)
	if g.link.Connected() {
		t.Fatal("stream connected before DAVE execute")
	}
	if auth.Publishing {
		in := VideoInput{Camera: true, Frame: &CameraFrame{Data: []byte{0x82}, Key: true}}
		if g.link.ExchangeVideo(in).Available {
			t.Fatal("screen available before DAVE execute")
		}
		if b, err := g.link.Exchange(AudioGate{Send: true}, [][]byte{{0xf8, 1}}); err != nil || b.Phase != "securing" {
			t.Fatalf("before execute: phase = %q, err = %v", b.Phase, err)
		}
		mediaTick()
		if len(g.writes) != 0 {
			t.Fatal("sent screen before DAVE execute")
		}
	}
	g.control(22, map[string]int{"transition_id": 1})
	return g, local, remote
}

func testStreamViewer(t *testing.T, stage bool) {
	auth := Credentials{ServerID: 112233, ChannelID: 456789, UserID: 123456, Stage: stage, StreamOwner: 987654}
	owner := auth.StreamOwner.String()
	secret := [32]byte{1, 2, 3, 4}
	g, _, key := connectStreamPeer(t, auth, secret, 0)
	mic := []byte{0xf8, 1, 2}
	if b, err := g.link.Exchange(AudioGate{Send: true, Receive: true, Priority: true}, [][]byte{mic}); err != nil || b.Phase != "connected" {
		t.Fatalf("stream join = %q, %v", b.Phase, err)
	}
	picture := []byte{0x82, 0x49, 0x83, 0x42}
	view := VideoInput{Camera: true, Frame: &CameraFrame{Data: picture, Key: true}, Sinks: map[string]VideoSink{
		owner: {ID: 3, Pixels: 230400}, "777": {ID: 4, Pixels: 30000},
	}}
	if g.link.ExchangeVideo(view).Available {
		t.Fatal("viewer offered camera capture")
	}
	announce := func(audio int) {
		g.control(12, map[string]any{"user_id": owner, "audio_ssrc": audio, "streams": []map[string]any{
			{"type": "video", "active": true, "ssrc": 90, "quality": 100},
			{"active": true, "ssrc": 92},
			{"type": "screen", "active": false, "ssrc": 94},
			{"type": "screen", "ssrc": 88, "quality": 100},
		}})
	}
	announce(remoteSSRC)
	g.control(12, map[string]any{"user_id": "777", "audio_ssrc": 97, "streams": []videoStream{{Type: "screen", Active: true, SSRC: 98}}})
	g.control(5, map[string]any{"user_id": owner, "ssrc": 86, "speaking": 1})
	g.control(5, map[string]any{"user_id": owner, "ssrc": remoteSSRC, "speaking": 5})
	mediaTick()
	expectStreamSink(t, g, 100)
	if len(g.writes) != 0 {
		t.Fatal("viewer sent speaking, camera or RTP")
	}
	rtp, err := newTransport(modeAES, secret[:], remoteSSRC)
	if err != nil {
		t.Fatal(err)
	}
	var nonce uint32
	protect := func(data []byte) []byte {
		t.Helper()
		if stage {
			return data
		}
		nonce++
		wire, err := frame.Encrypt(frame.EncryptParams{Key: key, TruncatedNonce: nonce, Plaintext: data})
		if err != nil {
			t.Fatal(err)
		}
		return wire
	}
	send := func(ssrc, ts uint32, payload []byte, video bool) {
		t.Helper()
		pt := byte(opusPT)
		var descriptor []byte
		if video {
			pt, descriptor = vp9PT|0x80, []byte{vp9B | vp9E}
		}
		p, err := rtp.sealRTP(pt, uint16(ts), ts, ssrc, nil, descriptor, payload)
		if err != nil {
			t.Fatal(err)
		}
		g.datagram(p)
	}
	if !stage {
		send(remoteSSRC, 1, mic, false)
		send(88, 1, picture, true)
	}
	for _, id := range []uint32{97, 86, remoteSSRC} {
		send(id, id, protect(mic), false)
	}
	for _, id := range []uint32{90, 92, 94, 98, 88} {
		send(id, id, protect(picture), true)
	}
	batch, err := g.link.Exchange(AudioGate{Receive: true}, nil)
	if err != nil || len(batch.Frames) != 1 || batch.Frames[0].Priority || batch.Frames[0].UserID != owner || batch.Frames[0].Timestamp != remoteSSRC || !bytes.Equal(batch.Frames[0].Opus, mic) {
		t.Fatalf("expected only the owner's stream audio, got %+v, %v", batch.Frames, err)
	}
	frames := g.link.ExchangeVideo(view).Frames
	if len(frames) != 1 || frames[0].UserID != owner || frames[0].SinkID != 3 || frames[0].Timestamp != 88 || !bytes.Equal(frames[0].Data, picture) {
		t.Fatalf("expected only the owner's screen, got %+v", frames)
	}
	g.link.ExchangeVideo(VideoInput{})
	mediaTick()
	expectStreamSink(t, g, 0)
	send(88, 100, protect(picture), true)
	if len(g.link.ExchangeVideo(view).Frames) != 0 {
		t.Fatal("hidden viewer retained a picture")
	}
	send(remoteSSRC, 110, protect(mic), false)
	announce(85)
	send(remoteSSRC, 120, protect(mic), false)
	send(85, 130, protect(mic), false)
	batch, err = g.link.Exchange(AudioGate{Receive: true}, nil)
	if err != nil || len(batch.Frames) != 1 || batch.Frames[0].Timestamp != 130 {
		t.Fatalf("mixed stream audio across SSRC replacement: %+v, %v", batch.Frames, err)
	}
	g.control(5, map[string]any{"user_id": "777", "ssrc": 85, "speaking": 1})
	send(85, 140, protect(mic), false)
	if b, err := g.link.Exchange(AudioGate{Receive: true}, nil); err != nil || len(b.Frames) != 0 {
		t.Fatalf("reassigned SSRC leaked audio: %+v, %v", b.Frames, err)
	}
}

func expectStreamSink(t *testing.T, g *peerGateway, quality int) {
	t.Helper()
	var packet struct {
		Op int `json:"op"`
		D  struct {
			Screen *int           `json:"88"`
			Pixels map[string]int `json:"pixelCounts"`
		} `json:"d"`
	}
	decoder := json.NewDecoder(bytes.NewReader(g.next(t, "JSON")))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&packet); err != nil || packet.Op != 15 || packet.D.Screen == nil || *packet.D.Screen != quality {
		t.Fatalf("expected sink quality %d for the screen only: %+v, %v", quality, packet, err)
	}
	pixels := packet.D.Pixels
	if quality == 0 && len(pixels) != 0 || quality > 0 && (len(pixels) != 1 || pixels["88"] != 230400) {
		t.Fatalf("unexpected pixel request: %v", pixels)
	}
}

func publisherCredentials() Credentials {
	return Credentials{
		ServerID: 112233, ChannelID: 456789, UserID: 123456, Publishing: true,
		ScreenProfile: ScreenProfile{Resolution: 720, FPS: 30, Width: 1280, Height: 720},
	}
}

func TestPublisherRequiresValidProfile(t *testing.T) {
	for _, p := range []ScreenProfile{
		{}, {720, 5, 1280, 720}, {1080, 24, 1920, 1080}, {2160, 30, 3840, 2160},
		{720, 30, 1280, 718}, {1080, 60, 1280, 1080}, {1440, 15, 1440, 2560},
		{0, 0, 1280, 720}, {0, 30, 0, 2}, {0, 60, 2, -2}, {0, 5, 1279, 720},
		{0, 15, 1280, 719}, {0, 60, 3842, 2160}, {0, 5, 2160, 3842}, {0, 30, 2162, 2162},
	} {
		auth := publisherCredentials()
		auth.ScreenProfile = p
		g := &peerGateway{writes: make(chan peerWrite, 1)}
		c := control{link: &g.link, socket: g}
		c.configureMedia(auth)
		if p.Valid() || c.identify(auth) == nil || len(g.writes) != 0 {
			t.Errorf("accepted invalid publisher profile %+v", p)
		}
	}
}

func TestPublisherScreenLimits(t *testing.T) {
	for _, tc := range []struct {
		name    string
		profile ScreenProfile
		bitrate int
	}{
		{"720p60", ScreenProfile{720, 60, 1280, 720}, 3_750_000},
		{"1080p15", ScreenProfile{1080, 15, 1920, 1080}, 4_000_000},
		{"1440p30", ScreenProfile{1440, 30, 2560, 1440}, 6_000_000},
		{"Documents", ScreenProfile{0, 5, 3840, 2160}, 8_000_000},
		{"portrait", ScreenProfile{0, 60, 2160, 3840}, 12_000_000},
		{"minimum", ScreenProfile{0, 5, 2, 2}, 2_500_000},
		{"wide", ScreenProfile{0, 30, 2560, 360}, 2_500_000},
		{"above 720p", ScreenProfile{0, 15, 1282, 720}, 4_000_000},
		{"above 1080p", ScreenProfile{0, 60, 1080, 1922}, 9_000_000},
		{"above 1440p", ScreenProfile{0, 30, 2562, 1440}, 8_000_000},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				auth := publisherCredentials()
				auth.Stage, auth.ScreenProfile = true, tc.profile
				g, _, _ := connectStreamPeer(t, auth, [32]byte{1}, tc.bitrate)
				g.link.ExchangeVideo(VideoInput{Camera: true})
				mediaTick()
				expectScreen(t, g, true, tc.profile, tc.bitrate)
				g.link.ExchangeVideo(VideoInput{})
				mediaTick()
				expectScreen(t, g, false, tc.profile, tc.bitrate)
			})
		})
	}
}

func TestPublisherRapidFramesKeepOpusClock(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		auth := publisherCredentials()
		auth.Stage, auth.ScreenAudio = true, true
		auth.ScreenProfile = ScreenProfile{1080, 60, 1920, 1080}
		secret := [32]byte{1, 2, 3, 4}
		g, _, _ := connectStreamPeer(t, auth, secret, 6_000_000)
		rtp, err := newTransport(modeAES, secret[:], remoteSSRC)
		if err != nil {
			t.Fatal(err)
		}
		audio := [][]byte{{0xf8, 1}, {0xf8, 2}, {0xf8, 3}}
		if _, err := g.link.Exchange(AudioGate{Send: true}, audio); err != nil {
			t.Fatal(err)
		}
		var receiver videoReceiver
		var last uint32
		for i := range 4 {
			picture := &CameraFrame{Data: []byte{0x82, byte(i)}, Key: i == 0, Timestamp: uint32(i+1) * 1500}
			g.link.ExchangeVideo(VideoInput{Camera: true, Frame: picture})
			if i == 0 {
				expectScreen(t, g, true, auth.ScreenProfile, 6_000_000)
			}
			ssrc, seq, ts, payload, err := rtp.openVideo(g.next(t, "UDP"))
			if err != nil || ssrc != 43 || ts != picture.Timestamp {
				t.Fatalf("picture %d: SSRC %d timestamp %d, err %v", i, ssrc, ts, err)
			}
			wire, key := receiver.push(seq, ts, payload)
			if key != picture.Key || !bytes.Equal(wire, picture.Data) || len(g.writes) != 0 {
				t.Fatalf("picture %d: key=%v data=%x extra writes=%d", i, key, wire, len(g.writes))
			}
			time.Sleep(15 * time.Millisecond)
			synctest.Wait()
			if i == 0 {
				if len(g.writes) != 0 {
					t.Fatal("sent audio before the first 20 ms tick")
				}
				continue
			}
			if i == 1 {
				if d := g.expectOp(t, 5); d.Speaking == nil || *d.Speaking != 2 {
					t.Fatalf("display audio speaking = %+v", d)
				}
			}
			id, stamp, opus, err := rtp.open(g.next(t, "UDP"))
			if err != nil || id != localSSRC || i > 1 && stamp-last != 960 || !bytes.Equal(opus, audio[i-1]) || len(g.writes) != 0 {
				t.Fatalf("audio %d: SSRC %d timestamp delta %d data=%x extra writes=%d err=%v", i, id, stamp-last, opus, len(g.writes), err)
			}
			last = stamp
		}
	})
}

func TestStreamPublisher(t *testing.T) {
	for _, tc := range []struct {
		name         string
		stage, audio bool
	}{{"DAVE", false, false}, {"Stage", true, false}, {"DAVE sound", false, true}, {"Stage sound", true, true}} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) { testStreamPublisher(t, tc.stage, tc.audio) })
		})
	}
}

func expectScreen(t *testing.T, g *peerGateway, active bool, profile ScreenProfile, bitrate int) {
	t.Helper()
	expectVideoAnnouncement(t, g, "screen", active, profile, bitrate)
}

func expectVideoAnnouncement(t *testing.T, g *peerGateway, kind string, active bool, profile ScreenProfile, bitrate int) {
	t.Helper()
	var packet struct {
		Op int `json:"op"`
		D  struct {
			Audio   uint32 `json:"audio_ssrc"`
			Video   uint32 `json:"video_ssrc"`
			RTX     uint32 `json:"rtx_ssrc"`
			Streams []struct {
				remoteStream
				Bitrate    int `json:"max_bitrate"`
				FPS        int `json:"max_framerate"`
				Resolution struct {
					Type          string
					Width, Height int
				} `json:"max_resolution"`
			} `json:"streams"`
		} `json:"d"`
	}
	if err := json.Unmarshal(g.next(t, "JSON"), &packet); err != nil || packet.Op != 12 ||
		packet.D.Audio != localSSRC || packet.D.Video != 43 || packet.D.RTX != 44 || len(packet.D.Streams) != 1 {
		t.Fatalf("%s announcement = %+v, %v", kind, packet, err)
	}
	s := packet.D.Streams[0]
	if s.Type != kind || s.RID != "100" || s.Quality != 100 || s.SSRC != 43 || s.RTX != 44 ||
		s.Enabled == nil || *s.Enabled != active || s.Bitrate != bitrate || s.FPS != profile.FPS ||
		s.Resolution.Type != "fixed" || s.Resolution.Width != profile.Width || s.Resolution.Height != profile.Height {
		t.Fatalf("expected %s %+v bitrate=%d active=%v, got %+v", kind, profile, bitrate, active, s)
	}
}

func testStreamPublisher(t *testing.T, stage, audio bool) {
	auth := publisherCredentials()
	auth.Stage, auth.ScreenAudio = stage, audio
	const bitrate = 2_500_000
	secret := [32]byte{1, 2, 3, 4}
	g, local, remote := connectStreamPeer(t, auth, secret, bitrate)
	rtp, err := newTransport(modeAES, secret[:], remoteSSRC)
	if err != nil {
		t.Fatal(err)
	}
	rtp.counter = 1 << 31
	mic := []byte{0xf8, 1, 2}
	if b, err := g.link.Exchange(AudioGate{Send: !audio, Receive: true}, [][]byte{mic}); err != nil || b.Phase != "connected" {
		t.Fatalf("publisher join = %q, %v", b.Phase, err)
	}
	const user = "987654"
	g.control(5, map[string]any{"user_id": user, "ssrc": remoteSSRC, "speaking": 1})
	g.control(12, map[string]any{"user_id": user, "audio_ssrc": remoteSSRC, "streams": []videoStream{
		{Type: "video", SSRC: 88, Active: true}, {Type: "screen", SSRC: 90, Active: true},
	}})
	picture := bytes.Repeat([]byte{0x82, 0x49, 0x83, 0x42}, 500)
	in := VideoInput{Camera: true, Frame: &CameraFrame{Data: picture, Key: true, Timestamp: 90000},
		Sinks: map[string]VideoSink{user: {ID: 1, Pixels: 230400}}}
	if b := g.link.ExchangeVideo(in); !b.Available || b.Quality != 100 {
		t.Fatalf("publisher unavailable: %+v", b)
	}
	mediaTick()
	expectScreen(t, g, true, auth.ScreenProfile, bitrate)
	var receiver videoReceiver
	for i := range 2 {
		ssrc, seq, ts, payload, err := rtp.openVideo(g.next(t, "UDP"))
		if err != nil || ssrc != 43 || ts != 90000 {
			t.Fatalf("screen SSRC %d timestamp %d: %v", ssrc, ts, err)
		}
		wire, key := receiver.push(seq, ts, payload)
		if i == 0 {
			if len(wire) != 0 {
				t.Fatal("received a partial screen picture")
			}
			continue
		}
		if !stage {
			wire, _, err = frame.Decrypt(frame.DecryptParams{Ciphertext: wire, Key: local})
		}
		if err != nil || !key || !bytes.Equal(wire, picture) {
			t.Fatalf("screen decryption: keyframe=%v size=%d err=%v", key, len(wire), err)
		}
	}
	testPublisherIsolation(t, g, rtp, remote, mic, in)
	if audio {
		testPublisherAudio(t, g, rtp, local)
	}
	testPublisherPause(t, g, auth.ScreenProfile, bitrate)
}

func TestScreenQualityChange(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		auth := publisherCredentials()
		const bitrate = 2_500_000
		secret := [32]byte{1, 2, 3, 4}
		g, _, _ := connectStreamPeer(t, auth, secret, bitrate)
		g.link.ExchangeVideo(VideoInput{Camera: true, Profile: auth.ScreenProfile})
		mediaTick()
		expectScreen(t, g, true, auth.ScreenProfile, bitrate)
		next := ScreenProfile{1080, 60, 1920, 1080}
		g.link.ExchangeVideo(VideoInput{Camera: true, Profile: next})
		mediaTick()
		expectScreen(t, g, true, next, 6_000_000)
		g.link.ExchangeVideo(VideoInput{Camera: true, Frame: &CameraFrame{Data: []byte{1, 2}, Timestamp: 1}})
		mediaTick()
		if len(g.writes) != 0 {
			t.Fatal("sent a dependent picture after the quality change")
		}
	})
}

func testPublisherAudio(t *testing.T, g *peerGateway, rtp *transport, key []byte) {
	t.Helper()
	exchange := func(send bool, packets ...[]byte) {
		t.Helper()
		if b, err := g.link.Exchange(AudioGate{Send: send, Priority: true}, packets); err != nil || b.Phase != "connected" || len(b.Frames) != 0 {
			t.Fatalf("publisher audio = %+v, %v", b, err)
		}
	}
	speaking := func(want int) {
		t.Helper()
		if d := g.expectOp(t, 5); d.Speaking == nil || *d.Speaking != want || d.SSRC != localSSRC {
			t.Fatalf("expected speaking %d for SSRC %d, got %+v", want, localSSRC, d)
		}
	}
	first, stale := []byte{0xf8, 1}, []byte{0xf8, 3}
	second := append([]byte{0xfc}, bytes.Repeat([]byte{2}, 1275)...)
	if _, err := g.link.Exchange(AudioGate{Send: true}, [][]byte{append(second, 0)}); err == nil {
		t.Fatal("accepted oversized screen audio")
	}
	exchange(true, first, second, stale)
	var last uint32
	for i, want := range [][]byte{first, second} {
		mediaTick()
		if i == 0 {
			speaking(2)
		}
		ssrc, ts, wire, err := rtp.open(g.next(t, "UDP"))
		if err != nil || ssrc != localSSRC || i > 0 && ts-last != 960 {
			t.Fatalf("screen audio: SSRC %d, timestamp delta %d, err %v", ssrc, ts-last, err)
		}
		last = ts
		if key != nil {
			wire, _, err = frame.Decrypt(frame.DecryptParams{Ciphertext: wire, Key: key})
		}
		if err != nil || !bytes.Equal(wire, want) {
			t.Fatalf("screen audio decrypted to %x, %v, want %x", wire, err, want)
		}
	}
	exchange(false)
	mediaTick()
	speaking(0)
	if len(g.writes) != 0 {
		t.Fatal("muted publisher continued sending audio")
	}
	exchange(true, stale)
	g.control(15, map[string]int{"43": 0})
	exchange(true, stale)
	g.control(15, map[string]int{"43": 100})
	exchange(true)
	mediaTick()
	if len(g.writes) != 0 {
		t.Fatal("publisher replayed audio after zero quality")
	}
	exchange(true, stale)
	g.link.ExchangeVideo(VideoInput{})
	g.link.ExchangeVideo(VideoInput{Camera: true})
	exchange(true)
	mediaTick()
	if len(g.writes) != 0 {
		t.Fatal("publisher replayed audio after pause between ticks")
	}
	if key != nil {
		exchange(true, stale)
		g.link.setPhase("connected", "next epoch")
		exchange(true)
		mediaTick()
		if len(g.writes) != 0 {
			t.Fatal("publisher replayed audio across a DAVE epoch")
		}
	}
}

func TestScreenAudioRequiresPublisher(t *testing.T) {
	for _, auth := range []Credentials{{ScreenAudio: true}, {ScreenAudio: true, StreamOwner: 987654}} {
		c := control{link: &Link{}, socket: &peerGateway{writes: make(chan peerWrite, 1)}}
		c.configureMedia(auth)
		if err := c.identify(auth); err == nil {
			t.Fatalf("accepted screen audio with publisher disabled: %+v", auth)
		}
	}
}

func testPublisherIsolation(t *testing.T, g *peerGateway, rtp *transport, remote, mic []byte, in VideoInput) {
	t.Helper()
	var nonce uint32
	protect := func(data []byte) []byte {
		t.Helper()
		if remote == nil {
			return data
		}
		nonce++
		wire, err := frame.Encrypt(frame.EncryptParams{Key: remote, TruncatedNonce: nonce, Plaintext: data})
		if err != nil {
			t.Fatal(err)
		}
		return wire
	}
	packet, err := rtp.seal(protect(mic), 960)
	if err != nil {
		t.Fatal(err)
	}
	g.datagram(packet)
	for _, id := range []uint32{88, 90} {
		packet, err := rtp.sealRTP(vp9PT|0x80, 1, 90000, id, nil, []byte{vp9B | vp9E}, protect([]byte{0x82, 1, 2}))
		if err != nil {
			t.Fatal(err)
		}
		g.datagram(packet)
	}
	if b, err := g.link.Exchange(AudioGate{Send: true, Receive: true}, nil); err != nil || len(b.Frames) != 0 {
		t.Fatalf("publisher played remote audio: %+v, %v", b.Frames, err)
	}
	in.Frame = nil
	if b := g.link.ExchangeVideo(in); len(b.Frames) != 0 {
		t.Fatal("publisher returned remote video")
	}
	mediaTick()
	if len(g.writes) != 0 {
		t.Fatal("publisher sent speaking, audio, or sinks")
	}
}

func testPublisherPause(t *testing.T, g *peerGateway, profile ScreenProfile, bitrate int) {
	t.Helper()
	key := VideoInput{Camera: true, Frame: &CameraFrame{Data: []byte{0x82, 1}, Timestamp: 96000, Key: true}}
	delta := VideoInput{Camera: true, Frame: &CameraFrame{Data: []byte{0x86, 1}, Timestamp: 93000}}
	for _, local := range []bool{false, true} {
		g.link.ExchangeVideo(key)
		if local {
			g.link.ExchangeVideo(VideoInput{Frame: key.Frame})
		} else {
			g.control(15, map[string]int{"any": 100, "43": 0})
			if b := g.link.ExchangeVideo(key); !b.Available || b.Quality != 0 {
				t.Fatalf("paused screen = %+v", b)
			}
		}
		mediaTick()
		expectScreen(t, g, false, profile, bitrate)
		if len(g.writes) != 0 {
			t.Fatal("pause retained a queued screen frame")
		}
		if !local {
			g.control(15, map[string]int{"any": 50})
		}
		if b := g.link.ExchangeVideo(delta); !b.Available || b.Quality != 50 {
			t.Fatalf("resumed screen = %+v", b)
		}
		mediaTick()
		expectScreen(t, g, true, profile, bitrate)
		if len(g.writes) != 0 {
			t.Fatal("resumed screen sent a delta before a keyframe")
		}
		g.link.ExchangeVideo(key)
		mediaTick()
		g.next(t, "UDP")
	}
	g.link.ExchangeVideo(VideoInput{})
	g.link.ExchangeVideo(delta)
	mediaTick()
	if len(g.writes) != 0 {
		t.Fatal("pause between media ticks did not break the prediction chain")
	}
}

func TestScreenAudioRequiresOpus(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		auth := publisherCredentials()
		auth.Stage, auth.ScreenAudio = true, true
		g := startPeer(t, auth)
		g.control(4, map[string]any{"mode": modeAES, "secret_key": [32]byte{1}, "video_codec": "VP9"})
		expectStreamError(t, g, ErrStreamCodec)
	})
}

func TestPublisherRequiresScreen(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g, _ := identifyPeer(t, publisherCredentials())
		g.control(2, map[string]any{
			"ip": "192.0.2.1", "port": 5000, "ssrc": localSSRC, "modes": []string{modeAES},
			"streams": []videoStream{
				{Type: "video", RID: "100", SSRC: 43},
				{Type: "screen", RID: "50", SSRC: 45},
				{Type: "screen", RID: "100", SSRC: 47, RTX: localSSRC},
			},
		})
		expectStreamError(t, g, ErrStreamCodec)
	})
}

func expectStreamError(t *testing.T, g *peerGateway, want error) {
	t.Helper()
	select {
	case err := <-g.done:
		if !errors.Is(err, want) {
			t.Fatalf("stream stopped with %v, want %v", err, want)
		}
	case <-time.After(time.Second):
		t.Fatal("stream accepted an incompatible session")
	}
}

func TestStreamRejectsIncompatibleSession(t *testing.T) {
	for _, tc := range []struct {
		name    string
		stage   bool
		version int
		codec   string
		want    error
	}{
		{"DAVE downgrade", false, 0, "VP9", errProtocol},
		{"Stage with DAVE", true, 1, "VP9", errProtocol},
		{"unsupported codec", false, 1, "H264", ErrStreamCodec},
		{"codec switch", true, 0, "VP9", ErrStreamCodec},
	} {
		for _, role := range []string{"viewer", "publisher"} {
			t.Run(role+"/"+tc.name, func(t *testing.T) {
				synctest.Test(t, func(t *testing.T) {
					auth := Credentials{ServerID: 112233, ChannelID: 456789, UserID: 123456, Stage: tc.stage}
					if role == "publisher" {
						auth = publisherCredentials()
						auth.Stage = tc.stage
					} else {
						auth.StreamOwner = 987654
					}
					g := startPeer(t, auth)
					g.control(4, map[string]any{"mode": modeAES, "secret_key": [32]byte{1}, "dave_protocol_version": tc.version, "video_codec": tc.codec})
					if tc.stage && tc.version == 0 {
						g.control(14, map[string]string{"video_codec": "AV1"})
					}
					expectStreamError(t, g, tc.want)
				})
			})
		}
	}
}
