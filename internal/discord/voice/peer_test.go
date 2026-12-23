package voice

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"net"
	"net/netip"
	"reflect"
	"testing"
	"testing/synctest"
	"time"

	"github.com/thomas-vilte/dave-go/frame"
	"github.com/thomas-vilte/dave-go/mediakeys"
	"github.com/thomas-vilte/mls-go"
	"github.com/thomas-vilte/mls-go/ciphersuite"
	"github.com/thomas-vilte/mls-go/credentials"
	"github.com/thomas-vilte/mls-go/keypackages"

	"github.com/Wailscord/app/sdk/snowflake"
)

type peerGateway struct {
	net.Conn
	in      chan message
	aborted chan struct{}
	writes  chan peerWrite

	link     Link
	cancel   context.CancelFunc
	done     chan error
	send     func(message)
	control  func(int, any)
	datagram func([]byte)
}

type peerWrite struct {
	kind string
	data []byte
}

func (g *peerGateway) ReadMessage() ([]byte, bool, error) {
	select {
	case m := <-g.in:
		return m.data, m.binary, nil
	case <-g.aborted:
		return nil, false, net.ErrClosed
	}
}

func (g *peerGateway) Abort() error {
	close(g.aborted)
	return nil
}

func (g *peerGateway) WriteMessage(data []byte, binary bool) error {
	kind := "JSON"
	if binary {
		kind = "MLS"
	}
	return g.record(kind, data)
}

func (g *peerGateway) Write(data []byte) (int, error) {
	if err := g.record("UDP", data); err != nil {
		return 0, err
	}
	return len(data), nil
}

func (g *peerGateway) record(kind string, data []byte) error {
	select {
	case g.writes <- peerWrite{kind, bytes.Clone(data)}:
		return nil
	case <-g.aborted:
		return net.ErrClosed
	}
}

func (g *peerGateway) next(t *testing.T, kind string) []byte {
	t.Helper()
	synctest.Wait()
	if len(g.writes) == 0 {
		t.Fatalf("missing %s write", kind)
	}
	w := <-g.writes
	if w.kind != kind {
		t.Fatalf("next write = %s, want %s", w.kind, kind)
	}
	return w.data
}

type peerReply struct {
	TransitionID uint16        `json:"transition_id"`
	Speaking     *int          `json:"speaking"`
	SSRC         uint32        `json:"ssrc"`
	VideoSSRC    uint32        `json:"video_ssrc"`
	Streams      []videoStream `json:"streams"`
	Codecs       []struct {
		Name   string `json:"name"`
		Encode bool   `json:"encode"`
		Decode bool   `json:"decode"`
		PT     int    `json:"payload_type"`
		RTX    int    `json:"rtx_payload_type"`
	} `json:"codecs"`
}

func (g *peerGateway) expectOp(t *testing.T, op int) peerReply {
	t.Helper()
	var m struct {
		Op int       `json:"op"`
		D  peerReply `json:"d"`
	}
	if err := json.Unmarshal(g.next(t, "JSON"), &m); err != nil {
		t.Fatal(err)
	}
	if m.Op != op {
		t.Fatalf("gateway opcode = %d, want %d", m.Op, op)
	}
	return m.D
}

func peerExternalSender(t *testing.T) []byte {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	pub, err := key.PublicKey.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	pkg := append([]byte{0x40, 65}, pub...)
	return append(pkg, credentials.NewBasicCredentialFromUint64(1).Marshal()...)
}

func peerInvite(t *testing.T, auth Credentials, other snowflake.ID, sender, invitee []byte) (welcome, localKey, remoteKey []byte, code string) {
	t.Helper()
	ctx := t.Context()
	peer, err := mls.NewClient(binary.BigEndian.AppendUint64(nil, uint64(other)), ciphersuite.MLS128DHKEMP256)
	if err != nil {
		t.Fatal(err)
	}
	defer peer.Close()
	kp, err := peer.FreshKeyPackageBytes(ctx, keypackages.InfiniteLifetime())
	if err != nil {
		t.Fatal(err)
	}
	channel := binary.BigEndian.AppendUint64(nil, uint64(auth.ChannelID))
	group, err := peer.CreateGroupWithExternalSender(ctx, channel, kp, sender)
	if err != nil {
		t.Fatal(err)
	}
	_, welcome, err = peer.InviteMember(ctx, group, invitee)
	if err != nil {
		t.Fatal(err)
	}
	key := func(user snowflake.ID) []byte {
		t.Helper()
		secret, err := peer.Export(ctx, group, mediakeys.ExporterLabel, mediakeys.SenderIDContextLE(uint64(user)), mediakeys.BaseSecretLen)
		if err != nil {
			t.Fatal(err)
		}
		ratchet, err := mediakeys.NewKeyRatchet(secret)
		if err != nil {
			t.Fatal(err)
		}
		k, err := ratchet.GetKey(0)
		if err != nil {
			t.Fatal(err)
		}
		return k
	}
	secret, err := peer.EpochAuthenticator(ctx, group)
	if err != nil {
		t.Fatal(err)
	}
	code, err = mediakeys.DisplayableCode(secret, 30, 5)
	if err != nil {
		t.Fatal(err)
	}
	return welcome, key(auth.UserID), key(other), code
}

func TestLinkDAVEMedia(t *testing.T) {
	for _, tc := range []struct {
		name        string
		senderFirst bool
	}{
		{"external sender before description", true},
		{"external sender after description", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) { testLinkPeer(t, tc.senderFirst) })
		})
	}
}

const localSSRC, remoteSSRC = 42, 87

func identifyPeer(t *testing.T, auth Credentials) (*peerGateway, videoStream) {
	t.Helper()
	client, server := net.Pipe()
	t.Cleanup(func() { server.Close() })
	g := &peerGateway{
		Conn:    client,
		in:      make(chan message),
		aborted: make(chan struct{}),
		writes:  make(chan peerWrite, 8),
	}
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	g.cancel = cancel
	g.done = make(chan error, 1)
	go func() {
		g.done <- g.link.run(ctx, g, auth, func(context.Context, netip.Addr, uint16) (net.Conn, error) { return g, nil })
	}()
	g.send = func(m message) {
		t.Helper()
		select {
		case g.in <- m:
			synctest.Wait()
		case err := <-g.done:
			t.Fatalf("voice link stopped: %v", err)
		case <-time.After(time.Second):
			t.Fatal("voice gateway read stalled")
		}
	}
	g.control = func(op int, d any) {
		t.Helper()
		data, err := json.Marshal(map[string]any{"op": op, "d": d})
		if err != nil {
			t.Fatal(err)
		}
		g.send(message{data: data})
	}
	g.datagram = func(p []byte) {
		t.Helper()
		if err := server.SetWriteDeadline(time.Now().Add(2 * time.Second)); err != nil {
			t.Fatal(err)
		}
		if _, err := server.Write(p); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
	}
	var identify struct {
		Op *int                       `json:"op"`
		D  map[string]json.RawMessage `json:"d"`
	}
	if err := json.Unmarshal(g.next(t, "JSON"), &identify); err != nil {
		t.Fatal(err)
	}
	wantVersion := "1"
	if auth.Stage {
		wantVersion = "0"
	}
	if identify.Op == nil || *identify.Op != 0 || string(identify.D["max_dave_protocol_version"]) != wantVersion {
		t.Fatalf("expected Identify with DAVE version %s", wantVersion)
	}
	kind := "video"
	if auth.StreamOwner != 0 || auth.Publishing {
		kind = "screen"
	}
	var streams []videoStream
	if string(identify.D["video"]) != "true" || json.Unmarshal(identify.D["streams"], &streams) != nil ||
		len(streams) != 1 || streams[0].Type != kind || streams[0].RID != "100" || streams[0].Quality != 100 {
		t.Fatalf("expected Identify to request %s, got %s", kind, identify.D["streams"])
	}
	for field := range identify.D {
		switch field {
		case "server_id", "channel_id", "user_id", "session_id", "token", "max_dave_protocol_version", "video", "streams":
		default:
			t.Fatalf("unexpected Identify field %q", field)
		}
	}
	g.control(8, map[string]int{"heartbeat_interval": 10000})
	return g, streams[0]
}

func startPeer(t *testing.T, auth Credentials) *peerGateway {
	t.Helper()
	g, stream := identifyPeer(t, auth)
	stream.SSRC = 43
	ready := map[string]any{"ip": "192.0.2.1", "port": 5000, "ssrc": localSSRC, "modes": []string{modeAES}}
	ready["streams"] = []videoStream{stream}
	g.control(2, ready)
	g.expectOp(t, 16)
	discovery := g.next(t, "UDP")
	if len(discovery) != 74 || binary.BigEndian.Uint32(discovery[4:]) != localSSRC {
		t.Fatalf("bad discovery request: %x", discovery)
	}
	discovery[1] = 2
	copy(discovery[8:], "192.0.2.2")
	binary.BigEndian.PutUint16(discovery[72:], 5001)
	g.datagram(discovery)
	codecs := g.expectOp(t, 1).Codecs
	var opus, vp9 bool
	for _, codec := range codecs {
		encode := auth.StreamOwner == 0 && (!auth.Publishing || auth.ScreenAudio || codec.Name == "VP9")
		if codec.Encode != encode || codec.Decode == auth.Publishing {
			t.Fatalf("wrong codec direction for %s: %+v", stream.Type, codec)
		}
		switch codec.Name {
		case "opus":
			opus = codec.PT == 120
		case "VP9":
			vp9 = codec.PT == 101 && codec.RTX == 102
		}
	}
	if !opus || !vp9 {
		t.Fatalf("expected Opus and VP9, got %+v", codecs)
	}
	return g
}

func mediaTick() {
	time.Sleep(20 * time.Millisecond)
	synctest.Wait()
}

func testLinkPeer(t *testing.T, senderFirst bool) {
	const other snowflake.ID = 987654321098765432
	auth := Credentials{ServerID: 112233, ChannelID: 456789012345678901, UserID: 123456789012345678}
	g := startPeer(t, auth)
	link, send, control, datagram := &g.link, g.send, g.control, g.datagram
	sender := peerExternalSender(t)
	external := message{binary: true, data: append([]byte{0, 1, 25}, sender...)}
	if senderFirst {
		send(external)
	}
	secret := [32]byte{1, 2, 3, 4}
	control(4, map[string]any{"mode": modeAES, "audio_codec": "opus", "video_codec": "VP9", "secret_key": secret, "dave_protocol_version": 1, "media_session_id": "first"})
	g.expectOp(t, 12)
	if !senderFirst {
		send(external)
	}
	control(11, map[string]any{"user_ids": []string{other.String()}})
	kp := g.next(t, "MLS")
	if len(kp) < 2 || kp[0] != 26 {
		t.Fatal("expected an MLS key package")
	}
	welcome, localKey, remoteKey, peerCode := peerInvite(t, auth, other, sender, kp[1:])
	send(message{binary: true, data: append([]byte{0, 2, 30, 0x12, 0x34}, welcome...)})
	if id := g.expectOp(t, 23).TransitionID; id != 0x1234 {
		t.Fatalf("ready for transition %d, want %d", id, 0x1234)
	}

	if batch, err := link.Exchange(AudioGate{Send: true, Receive: true, Priority: true}, [][]byte{{0xf8, 1}}); err != nil || batch.Phase != "securing" || batch.Details != nil || batch.MediaSessionID != "" {
		t.Fatalf("before execute: phase = %q, err = %v", batch.Phase, err)
	}
	if link.ExchangeVideo(VideoInput{Camera: true, Frame: &CameraFrame{Data: []byte{0x82}, Key: true}}).Available {
		t.Fatal("camera available before the DAVE transition executed")
	}
	mediaTick()
	if len(g.writes) != 0 {
		t.Fatal("transmitted before the DAVE transition executed")
	}
	control(22, map[string]int{"transition_id": 0x1234})
	control(5, map[string]any{"user_id": other.String(), "ssrc": remoteSSRC, "speaking": 1})
	mediaTick()
	if len(g.writes) != 0 {
		t.Fatal("transmitted audio queued before the secure connection")
	}
	batch, err := link.Exchange(AudioGate{}, nil)
	if err != nil || batch.Details == nil || !batch.Details.Reset {
		t.Fatalf("first connected batch lacks connection details: %v", err)
	}
	if batch.MediaSessionID != "first" {
		t.Errorf("connected media session = %q, want first", batch.MediaSessionID)
	}
	verification := batch.Details.VerificationID
	if verification == "" || link.PrivacyCode(verification) != peerCode || link.PrivacyCode("old") != "" {
		t.Fatal("privacy code must match the inviting peer for the current epoch only")
	}
	roster, self := link.Roster(), auth.UserID
	if len(roster) != 2 || !bytes.Contains(kp, roster[self]) || len(roster[other]) == 0 || bytes.Equal(roster[self], roster[other]) {
		t.Fatalf("roster holds %d keys; want this client's published key and the peer's", len(roster))
	}
	mine, err := PairCode(self, roster[self], other, roster[other])
	theirs, _ := PairCode(other, roster[other], self, roster[self])
	if err != nil || len(mine) != 45 || mine != theirs {
		t.Fatalf("pair codes %q and %q must match on both sides: %v", mine, theirs, err)
	}
	if data, err := json.Marshal(batch); err != nil || bytes.Contains(data, []byte(peerCode)) {
		t.Fatal("media exchange exposed the privacy code")
	}
	exchange := func(send bool, packets ...[]byte) []Audio {
		t.Helper()
		b, err := link.Exchange(AudioGate{Send: send, Receive: true}, packets)
		if err != nil || b.Phase != "connected" || b.Details != nil {
			t.Fatalf("unchanged connection: phase = %q, details = %v, err = %v", b.Phase, b.Details, err)
		}
		return b.Frames
	}
	rtp, err := newTransport(modeAES, secret[:], remoteSSRC)
	if err != nil {
		t.Fatal(err)
	}
	rtp.counter = 1 << 31
	mic := []byte{0xf8, 0x23, 0x45, 0x67, 0x89}
	muted := []byte{0xf8, 0x98, 0x76, 0x54, 0x32}
	exchange(true, mic, muted)
	mediaTick()
	if d := g.expectOp(t, 5); d.Speaking == nil || *d.Speaking != 1 || d.SSRC != localSSRC {
		t.Fatalf("missing speaking announcement for SSRC %d", localSSRC)
	}
	var lastTimestamp, lastNonce uint32
	for i := 0; i <= 5; i++ {
		want := mic
		if i > 0 {
			mediaTick()
			want = []byte{0xf8, 0xff, 0xfe}
		}
		ssrc, ts, encrypted, err := rtp.open(g.next(t, "UDP"))
		if err != nil || ssrc != localSSRC || (i > 0 && ts-lastTimestamp != 960) {
			t.Fatalf("RTP %d: SSRC = %d, timestamp delta = %d, err = %v", i, ssrc, ts-lastTimestamp, err)
		}
		parsed, err := frame.Parse(encrypted)
		if err != nil || len(parsed.UnencryptedRanges) != 0 {
			t.Fatalf("RTP %d did not contain fully encrypted Opus: %v", i, err)
		}
		got, nonce, err := frame.Decrypt(frame.DecryptParams{Ciphertext: encrypted, Key: localKey})
		if err != nil || !bytes.Equal(got, want) || nonce <= lastNonce {
			t.Fatalf("RTP %d: decrypted %x, nonce %d, err = %v; want %x and a fresh nonce", i, got, nonce, err, want)
		}
		lastTimestamp, lastNonce = ts, nonce
		if i == 0 {
			link.Restrict(AudioGate{Receive: true})
		}
		if i == 1 {
			exchange(false, muted)
		}
	}
	mediaTick()
	if d := g.expectOp(t, 5); d.Speaking == nil || *d.Speaking != 0 || d.SSRC != localSSRC {
		t.Fatalf("missing end of speech for SSRC %d", localSSRC)
	}
	mediaTick()
	if len(g.writes) != 0 {
		t.Fatal("continued transmitting after five silence frames")
	}

	incoming := func(ts uint32, payload []byte) {
		t.Helper()
		packet, err := rtp.seal(payload, ts)
		if err != nil {
			t.Fatal(err)
		}
		datagram(packet)
	}
	want := []Audio{
		{UserID: other.String(), Timestamp: 1920, Opus: []byte{0xf8, 0x11, 0x22}},
		{UserID: other.String(), Timestamp: 4800, Priority: true, Opus: []byte{0xf8, 0x33, 0x44}},
	}
	for i, audio := range want {
		sealed, err := frame.Encrypt(frame.EncryptParams{Key: remoteKey, TruncatedNonce: uint32(i + 1), Plaintext: audio.Opus})
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			bad := bytes.Clone(sealed)
			bad[0] ^= 1
			incoming(960, bad)
		}
		incoming(audio.Timestamp, sealed)
		if i == 0 {
			incoming(2880, sealed)
			incoming(3840, audio.Opus)
			control(5, map[string]any{"user_id": other.String(), "ssrc": remoteSSRC, "speaking": 5})
			control(12, map[string]any{"user_id": other.String(), "audio_ssrc": remoteSSRC})
		}
	}
	if got := exchange(false); !reflect.DeepEqual(got, want) {
		t.Fatalf("playback = %+v, want only authenticated peer frames %+v", got, want)
	}
	testPeerVideo(t, g, other.String(), rtp, localKey, remoteKey, lastNonce)
	if _, err := link.Exchange(AudioGate{Send: true, Priority: true}, [][]byte{mic}); err != nil {
		t.Fatal(err)
	}
	link.setPhase("connected", peerCode)
	mediaTick()
	if d := g.expectOp(t, 5); d.Speaking == nil || *d.Speaking != 1 {
		t.Fatalf("new epoch retained priority: %+v", d)
	}
	if _, _, _, err := rtp.open(g.next(t, "UDP")); err != nil {
		t.Fatal(err)
	}
	details := nextDetails(t, link)
	if details == nil || link.PrivacyCode(verification) != "" || link.PrivacyCode(details.VerificationID) != peerCode {
		t.Fatal("new epoch did not replace the verification ID")
	}
	verification = details.VerificationID
	g.cancel()
	select {
	case err := <-g.done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("run returned %v, want cancellation", err)
		}
		if link.PrivacyCode(verification) != "" {
			t.Fatal("closed call retained its privacy code")
		}
	case <-time.After(time.Second):
		t.Fatal("cancellation did not release the media and gateway readers")
	}
}

func TestLinkStageMedia(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := startPeer(t, Credentials{ServerID: 112233, ChannelID: 456789, UserID: 123456, Stage: true})
		key := [32]byte{1, 2, 3, 4}
		g.control(4, map[string]any{"mode": modeAES, "audio_codec": "opus", "secret_key": key, "dave_protocol_version": 0})
		g.expectOp(t, 12)
		g.control(11, map[string]any{"user_ids": []string{"987654"}})
		time.Sleep(20 * time.Millisecond)
		synctest.Wait()
		if b, err := g.link.Exchange(AudioGate{Receive: true}, nil); err != nil || b.Phase != "connected" || b.Details == nil || b.Details.VerificationID != "" {
			t.Fatalf("Stage join = %q, %v", b.Phase, err)
		}

		block, err := aes.NewCipher(key[:])
		if err != nil {
			t.Fatal(err)
		}
		aead, err := cipher.NewGCM(block)
		if err != nil {
			t.Fatal(err)
		}
		nonce := [12]byte{0x80}
		encode := func(ts uint32, opus []byte) []byte {
			nonce[3]++
			h := []byte{0x80, 120, 0, nonce[3]}
			h = binary.BigEndian.AppendUint32(h, ts)
			h = binary.BigEndian.AppendUint32(h, remoteSSRC)
			return append(aead.Seal(h, nonce[:], opus, h), nonce[:4]...)
		}
		voice := []byte{0xf8, 0x11, 0x22}
		g.control(12, map[string]any{"user_id": "987654", "audio_ssrc": remoteSSRC, "streams": []videoStream{}})
		g.datagram(encode(960, voice))
		g.control(5, map[string]any{"user_id": "987654", "ssrc": remoteSSRC, "speaking": 1})
		bad := encode(1920, voice)
		bad[12] ^= 1
		g.datagram(bad)
		full := append([]byte{0xfc}, bytes.Repeat([]byte{0x22}, 1275)...)
		g.datagram(encode(2880, full))
		g.datagram(encode(3840, append(full, 0)))
		g.control(13, map[string]string{"user_id": "987654"})
		g.datagram(encode(4800, voice))
		mic := []byte{0xf8, 0x33, 0x44}
		got, err := g.link.Exchange(AudioGate{Send: true, Receive: true}, [][]byte{mic})
		want := []Audio{{UserID: "987654", Timestamp: 2880, Opus: full}}
		if err != nil || !reflect.DeepEqual(got.Frames, want) {
			t.Fatalf("Stage playback = %+v, %v, want %+v", got.Frames, err, want)
		}
		time.Sleep(20 * time.Millisecond)
		if d := g.expectOp(t, 5); d.Speaking == nil || *d.Speaking != 1 || d.SSRC != localSSRC {
			t.Fatal("missing Stage speaking announcement")
		}
		p := g.next(t, "UDP")
		if len(p) != 12+len(mic)+aead.Overhead()+4 || p[1] != 120 || binary.BigEndian.Uint32(p[8:]) != localSSRC {
			t.Fatalf("unexpected Stage RTP packet: %x", p)
		}
		copy(nonce[:], p[len(p)-4:])
		opus, err := aead.Open(nil, nonce[:], p[12:len(p)-4], p[:12])
		if err != nil || !bytes.Equal(opus, mic) {
			t.Fatalf("Stage RTP decrypted to %x, %v, want %x", opus, err, mic)
		}
	})
}

func TestLinkPrioritySpeech(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		auth := Credentials{ServerID: 112233, ChannelID: 456789, UserID: 123456, Stage: true}
		g := startPeer(t, auth)
		key := [32]byte{1, 2, 3, 4}
		g.control(4, map[string]any{"mode": modeAES, "audio_codec": "opus", "secret_key": key, "dave_protocol_version": 0})
		g.expectOp(t, 12)
		rtp, err := newTransport(modeAES, key[:], remoteSSRC)
		if err != nil {
			t.Fatal(err)
		}
		exchange := func(priority bool, packets ...[]byte) {
			t.Helper()
			if _, err := g.link.Exchange(AudioGate{Send: true, Priority: priority}, packets); err != nil {
				t.Fatal(err)
			}
		}
		expect := func(flags int, want []byte) {
			t.Helper()
			mediaTick()
			if flags >= 0 {
				if d := g.expectOp(t, 5); d.Speaking == nil || *d.Speaking != flags || d.SSRC != localSSRC {
					t.Fatalf("want speaking %d for SSRC %d, got %+v", flags, localSSRC, d)
				}
			}
			if want != nil {
				ssrc, _, got, err := rtp.open(g.next(t, "UDP"))
				if err != nil || ssrc != localSSRC || !bytes.Equal(got, want) {
					t.Fatalf("RTP: SSRC %d, opus %x, err %v, want %x", ssrc, got, err, want)
				}
			}
		}
		exchange(true)
		mediaTick()
		if len(g.writes) != 0 {
			t.Fatal("priority without speech sent a speaking announcement")
		}
		a, b, c := []byte{0xf8, 1}, []byte{0xf8, 2}, []byte{0xf8, 3}
		exchange(false, a, b, c)
		expect(1, a)
		exchange(true)
		expect(5, b)
		exchange(false)
		expect(1, c)
		exchange(true, a, b, c)
		expect(5, a)
		expect(-1, b)
		g.link.Restrict(AudioGate{Send: true})
		expect(1, c)
		exchange(true, a, b)
		expect(5, a)
		g.link.Restrict(AudioGate{})
		for i := range 5 {
			flags := -1
			if i == 0 {
				flags = 1
			}
			expect(flags, []byte{0xf8, 0xff, 0xfe})
		}
		expect(0, nil)
	})
}

func TestRemotePriorityBinding(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := startPeer(t, Credentials{ServerID: 1, ChannelID: 2, UserID: 3, Stage: true})
		key := [32]byte{1}
		g.control(4, map[string]any{"mode": modeAES, "audio_codec": "opus", "secret_key": key})
		g.expectOp(t, 12)
		rtp, err := newTransport(modeAES, key[:], remoteSSRC)
		if err != nil {
			t.Fatal(err)
		}
		rtp.counter = 1 << 31
		receive := AudioGate{Receive: true}
		if _, err := g.link.Exchange(receive, nil); err != nil {
			t.Fatal(err)
		}
		speaking := func(user string, flags any) {
			g.control(5, map[string]any{"user_id": user, "ssrc": remoteSSRC, "speaking": flags})
		}
		check := func(user string, priority bool) {
			t.Helper()
			packet, err := rtp.seal([]byte{0xf8, 1}, 960)
			if err != nil {
				t.Fatal(err)
			}
			g.datagram(packet)
			b, err := g.link.Exchange(receive, nil)
			if err != nil {
				t.Fatal(err)
			}
			if user == "" && len(b.Frames) == 0 {
				return
			}
			if len(b.Frames) != 1 || b.Frames[0].UserID != user || b.Frames[0].Priority != priority {
				t.Fatalf("SSRC playback = %+v, want user %q, priority %t", b.Frames, user, priority)
			}
		}
		for _, flags := range []any{0, 1, 2, 4, 6, nil, -1, "5", true, 5.5} {
			speaking("4", 5)
			check("4", true)
			speaking("4", flags)
			check("4", false)
		}
		speaking("4", 7)
		check("4", true)
		speaking("5", 1)
		check("5", false)
		speaking("5", 5)
		g.control(12, map[string]any{"user_id": "6", "audio_ssrc": remoteSSRC})
		check("", false)
		speaking("6", 5)
		g.control(13, map[string]string{"user_id": "6"})
		check("", false)
		g.control(5, map[string]any{"user_id": "7", "ssrc": remoteSSRC})
		check("7", false)
		speaking("3", 5)
		check("3", false)
	})
}

func TestLinkRejectsProtocolMismatch(t *testing.T) {
	for _, tc := range []struct {
		name    string
		stage   bool
		version int
	}{
		{"ordinary call downgrade", false, 0},
		{"Stage with DAVE", true, 1},
		{"Stage with MLS sender", true, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				g := startPeer(t, Credentials{ServerID: 112233, ChannelID: 456789, UserID: 123456, Stage: tc.stage})
				g.control(4, map[string]any{"mode": modeAES, "secret_key": [32]byte{1}, "dave_protocol_version": tc.version})
				if tc.stage && tc.version == 0 {
					g.send(message{binary: true, data: []byte{0, 1, 25, 1}})
				}
				select {
				case err := <-g.done:
					if !errors.Is(err, errProtocol) {
						t.Fatalf("run returned %v, want protocol rejection", err)
					}
				case <-time.After(time.Second):
					t.Fatal("link accepted conflicting protocol")
				}
			})
		})
	}
}

func TestLinkAlone(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := startPeer(t, Credentials{ServerID: 3, ChannelID: 4, UserID: 5, SessionID: "session", Token: "token"})
		secret := [32]byte{1, 2, 3, 4}
		g.control(4, map[string]any{"mode": modeAES, "audio_codec": "opus", "video_codec": "VP9", "secret_key": secret, "dave_protocol_version": 1, "media_session_id": "first"})
		g.expectOp(t, 12)
		if kp := g.next(t, "MLS"); len(kp) < 2 || kp[0] != 26 {
			t.Fatal("expected an MLS key package")
		}
		phase := func() string {
			t.Helper()
			batch, err := g.link.Exchange(AudioGate{Send: true, Receive: true}, [][]byte{{0xf8, 1}})
			if err != nil {
				t.Fatal(err)
			}
			mediaTick()
			return batch.Phase
		}
		if got := phase(); got != "securing" {
			t.Fatalf("phase right after the description = %q; the roster may still arrive", got)
		}
		time.Sleep(aloneAfter)
		if got := phase(); got != "connected" {
			t.Fatalf("phase without anyone else = %q, want connected", got)
		}
		if len(g.writes) != 0 {
			t.Fatalf("transmitted %x without an encryption group", <-g.writes)
		}
		g.control(11, map[string]any{"user_ids": []string{"6"}})
		mediaTick()
		if got := phase(); got != "securing" {
			t.Fatalf("phase when somebody joins = %q, want securing", got)
		}
	})
}
