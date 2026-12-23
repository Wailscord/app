package voice

import (
	"encoding/binary"
	"testing"
	"testing/synctest"
	"time"
)

func nextDetails(t *testing.T, l *Link) *Details {
	t.Helper()
	batch, err := l.Exchange(AudioGate{}, nil)
	if err != nil || batch.Phase != "connected" || len(batch.Frames) != 0 {
		t.Fatalf("unexpected media exchange: %+v, %v", batch, err)
	}
	return batch.Details
}

func TestVoiceMediaSessionUpdates(t *testing.T) {
	c := control{link: &Link{}}
	c.configureMedia(Credentials{ServerID: 1, ChannelID: 2, UserID: 3, SessionID: "gateway"})
	check := func(want string) {
		t.Helper()
		b, err := c.link.Exchange(AudioGate{}, nil)
		if err != nil || b.MediaSessionID != want {
			t.Fatalf("media session in %s = %q, %v; want %q", b.Phase, b.MediaSessionID, err, want)
		}
	}
	update := func(data string) {
		t.Helper()
		if err := c.handle(t.Context(), message{data: []byte(`{"op":14,"d":` + data + `}`)}, nil); err != nil {
			t.Fatal(err)
		}
	}
	c.link.setPhase("connected", "")
	update(`{"session_id":"gateway"}`)
	check("")
	update(`{"media_session_id":"first"}`)
	check("first")
	update(`{"video_codec":"VP9"}`)
	check("first")
	update(`{"media_session_id":null}`)
	check("first")
	update(`{"media_session_id":"next"}`)
	check("next")
	c.link.setPhase("securing", "")
	check("")
	c.link.setPhase("connected", "")
	check("next")
	update(`{"media_session_id":""}`)
	check("")
	update(`{"media_session_id":"last"}`)
	c.link.setPhase("", "")
	c.link.setPhase("connected", "")
	check("")
}

func TestVoiceMediaSessionScope(t *testing.T) {
	for name, auth := range map[string]Credentials{
		"private":   {ServerID: 2, ChannelID: 2},
		"stage":     {ServerID: 1, ChannelID: 2, Stage: true},
		"viewer":    {ServerID: 1, ChannelID: 2, StreamOwner: 4},
		"publisher": {ServerID: 1, ChannelID: 2, Publishing: true},
	} {
		t.Run(name, func(t *testing.T) {
			c := control{link: &Link{}, stage: auth.Stage}
			c.configureMedia(auth)
			c.link.setPhase("connected", "")
			if err := c.handle(t.Context(), message{data: []byte(`{"op":14,"d":{"media_session_id":"other"}}`)}, nil); err != nil {
				t.Fatal(err)
			}
			if b, err := c.link.Exchange(AudioGate{}, nil); err != nil || b.MediaSessionID != "" {
				t.Fatalf("media session = %q, %v; want none", b.MediaSessionID, err)
			}
		})
	}
}

func TestVoiceClipsParticipants(t *testing.T) {
	c := control{link: &Link{}}
	auth := Credentials{UserID: 1, ChannelID: 10}
	c.configureMedia(auth)
	c.initKeys(auth)
	defer c.keys.Close()
	packet := func(data string, want bool) {
		t.Helper()
		if err := c.handle(t.Context(), message{data: []byte(data)}, nil); err != nil {
			t.Fatal(err)
		}
		batch, err := c.link.Exchange(AudioGate{}, nil)
		if err != nil || batch.ClipsEnabled != want {
			t.Fatalf("%s: clips enabled = %v, want %v, err = %v", data, batch.ClipsEnabled, want, err)
		}
	}
	c.link.setPhase("connected", "")
	packet(`{"op":18,"d":{"user_id":"1","flags":1}}`, false)
	packet(`{"op":18,"d":{"user_id":"2","flags":2}}`, false)
	packet(`{"op":18,"d":{"user_id":"2","flags":3}}`, true)
	packet(`{"op":18,"d":{"user_id":"2","flags":null}}`, true)
	packet(`{"op":18,"d":{"user_id":"3","flags":1}}`, true)
	packet(`{"op":18,"d":{"user_id":"2","flags":0}}`, true)
	c.link.setPhase("securing", "")
	packet(`{"op":18,"d":{"user_id":"2","flags":2}}`, false)
	c.link.setPhase("connected", "")
	packet(`{"op":18,"d":{"user_id":"2","flags":0}}`, true)
	packet(`{"op":13,"d":{"user_id":"3"}}`, false)
	packet(`{"op":18,"d":{"user_id":"2","flags":1}}`, true)
	c.link.setPhase("", "")
	c.link.setPhase("connected", "")
	packet(`{"op":18,"d":{"user_id":"3","flags":0}}`, false)
	c.stage = true
	packet(`{"op":18,"d":{"user_id":"2","flags":1}}`, false)
	c.stage = false
	for _, role := range []mediaRole{watchStream, publishScreen} {
		c.link.role = role
		packet(`{"op":18,"d":{"user_id":"2","flags":1}}`, false)
	}
}

func TestVoiceKeepalive(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := startPeer(t, Credentials{ServerID: 112233, ChannelID: 456789, UserID: 123456, Stage: true})
		g.control(4, map[string]any{"mode": modeAES, "secret_key": [32]byte{1}, "dave_protocol_version": 0})
		g.expectOp(t, 12)
		if d := nextDetails(t, &g.link); d == nil || !d.Reset || d.PingMS != nil || d.LossPercent != nil {
			t.Fatalf("initial details = %+v", d)
		}
		time.Sleep(pingInterval)
		probe := g.next(t, "UDP")
		if len(probe) != 8 {
			t.Fatalf("keepalive size = %d", len(probe))
		}
		g.datagram(binary.LittleEndian.AppendUint64(nil, binary.LittleEndian.Uint64(probe)+1))
		if d := nextDetails(t, &g.link); d != nil {
			t.Fatalf("unmatched echo produced %+v", d)
		}
		time.Sleep(39500 * time.Microsecond)
		g.datagram(probe)
		if d := nextDetails(t, &g.link); d == nil || d.Reset || d.PingMS == nil || *d.PingMS != 39.5 || d.LossPercent != nil {
			t.Fatalf("expected a single 39.5 ms sample, got %+v", d)
		}
		g.datagram(probe)
		if d := nextDetails(t, &g.link); d != nil {
			t.Fatalf("duplicate echo produced %+v", d)
		}
	})
}

func TestVoiceMissedProbes(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := &peerGateway{writes: make(chan peerWrite, 1)}
		c := control{link: &g.link, udp: g}
		g.link.setPhase("connected", "")
		nextDetails(t, c.link)
		var probe []byte
		for i := range 4 {
			time.Sleep(pingInterval)
			if err := c.pingUDP(); err != nil {
				t.Fatal(err)
			}
			if i > 0 {
				c.listen(probe)
			}
			probe = g.next(t, "UDP")
			d := nextDetails(t, c.link)
			if i < 3 && d != nil || i == 3 && (d == nil || !d.TimedOut || d.PingMS != nil) {
				t.Fatalf("after %d missed probes: %+v", i, d)
			}
		}
		time.Sleep(92 * time.Millisecond)
		c.listen(probe)
		if d := nextDetails(t, c.link); d == nil || d.TimedOut || d.PingMS == nil || *d.PingMS != 92 {
			t.Fatalf("expected 92 ms after recovery: %+v", d)
		}
	})
}

func TestVoiceLossFreshness(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := &peerGateway{writes: make(chan peerWrite, 1)}
		tr, err := newTransport(modeAES, make([]byte, 32), localSSRC)
		if err != nil {
			t.Fatal(err)
		}
		c := control{link: &g.link, udp: g, cipher: tr}
		g.link.setPhase("connected", "")
		nextDetails(t, c.link)
		nonce := make([]byte, tr.aead.NonceSize())
		report := func(seq uint32, loss byte) *Details {
			nonce[3]++
			h := []byte{0x81, 201, 0, 7, 0, 0, 0, remoteSSRC}
			block := [24]byte{0, 0, 0, localSSRC, loss}
			binary.BigEndian.PutUint32(block[8:], seq)
			c.listen(append(tr.aead.Seal(h, nonce, block[:], h), nonce[:4]...))
			return nextDetails(t, c.link)
		}
		if d := report(0xfffffffe, 32); d == nil || d.LossPercent == nil || *d.LossPercent != 12.5 || d.PingMS != nil {
			t.Fatalf("expected loss without a ping, got %+v", d)
		}
		if report(0xfffffffe, 0) != nil || report(0xfffffffd, 0) != nil {
			t.Fatal("accepted an old loss measurement")
		}
		if d := report(0, 0); d == nil || d.LossPercent == nil || *d.LossPercent != 0 {
			t.Fatalf("missing zero loss at wrap: %+v", d)
		}
		time.Sleep(3 * pingInterval)
		if err := c.pingUDP(); err != nil {
			t.Fatal(err)
		}
		if d := nextDetails(t, c.link); d == nil || d.LossPercent != nil || report(0, 32) != nil {
			t.Fatalf("loss did not expire: %+v", d)
		}
	})
}

func TestLossMeter(t *testing.T) {
	for _, tc := range []struct {
		name string
		feed func(add func(uint16))
		rate float64
		ok   bool
	}{
		{"too few packets", func(add func(uint16)) { add(1); add(40) }, 0, false},
		{"complete across the wrap", func(add func(uint16)) {
			for i := range 100 {
				add(uint16(65500 + i))
			}
		}, 0, true},
		{"reordered", func(add func(uint16)) {
			for i := uint16(0); i < 100; i += 2 {
				add(i + 1)
				add(i)
			}
		}, 0, true},
		{"every fourth missing", func(add func(uint16)) {
			for i := range uint16(100) {
				if i%4 != 2 {
					add(i)
				}
			}
		}, 25, true},
		{"sender restart", func(add func(uint16)) {
			for i := range uint16(50) {
				add(i)
			}
			for i := range uint16(50) {
				add(i + 30_000)
			}
		}, 0, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var m lossMeter
			tc.feed(m.add)
			if rate, ok := m.take(); rate != tc.rate || ok != tc.ok {
				t.Fatalf("take() = %v, %v, want %v, %v", rate, ok, tc.rate, tc.ok)
			}
		})
	}
}
