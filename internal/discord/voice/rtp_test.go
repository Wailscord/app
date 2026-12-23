package voice

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/hex"
	"errors"
	"math"
	"net"
	"testing"
	"time"

	"golang.org/x/crypto/chacha20poly1305"
)

func TestDiscover(t *testing.T) {
	reply := make([]byte, 74)
	copy(reply, []byte{0, 2, 0, 70, 1, 2, 3, 4})
	copy(reply[8:], "203.0.113.7")
	reply[72] = 0x12
	address, port, err := loopbackDiscovery(t, reply)
	if err != nil || address != "203.0.113.7" || port != 0x1200 {
		t.Fatalf("discover = %q, %d, %v", address, port, err)
	}

	changed := func(index int, value byte) []byte {
		b := bytes.Clone(reply)
		b[index] = value
		return b
	}
	for _, tc := range []struct {
		name string
		data []byte
	}{
		{"short", reply[:73]},
		{"oversized", append(reply, 0)},
		{"request echoed", changed(1, 1)},
		{"length", changed(3, 74)},
		{"ssrc", changed(7, 5)},
		{"address", changed(8, 'x')},
		{"port", changed(72, 0)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if addr, port, err := loopbackDiscovery(t, tc.data); err == nil {
				t.Fatalf("accepted malformed response as %s:%d", addr, port)
			}
		})
	}
	t.Run("cancel while waiting", func(t *testing.T) {
		if _, _, err := loopbackDiscovery(t, nil); !errors.Is(err, context.Canceled) {
			t.Fatalf("discover error = %v, want cancellation", err)
		}
	})
}

func loopbackDiscovery(t *testing.T, reply []byte) (string, uint16, error) {
	t.Helper()
	server, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer server.Close()
	if err := server.SetDeadline(time.Now().Add(2 * time.Second)); err != nil {
		t.Fatal(err)
	}
	client, err := net.DialUDP("udp4", nil, server.LocalAddr().(*net.UDPAddr))
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	type result struct {
		address string
		port    uint16
		err     error
	}
	done := make(chan result, 1)
	go func() {
		address, port, err := discover(ctx, client, 0x01020304)
		done <- result{address, port, err}
	}()

	var request [75]byte
	n, peer, err := server.ReadFromUDP(request[:])
	if err != nil {
		t.Fatal(err)
	}
	want := [74]byte{0, 1, 0, 70, 1, 2, 3, 4}
	if !bytes.Equal(request[:n], want[:]) {
		t.Fatalf("discovery request = %x, want %x", request[:n], want)
	}
	if reply == nil {
		cancel()
	} else if _, err := server.WriteToUDP(reply, peer); err != nil {
		t.Fatal(err)
	}
	got := <-done
	if _, err := client.Write([]byte{0}); err != nil {
		t.Fatalf("socket unusable after discovery: %v", err)
	}
	return got.address, got.port, got.err
}

func TestVoiceEncryptionModes(t *testing.T) {
	const deprecated = "xsalsa20_poly1305_lite"
	if got, err := chooseMode([]string{deprecated, modeXChaCha, modeAES}); err != nil || got != modeAES {
		t.Fatalf("chooseMode = %q, %v, want AES", got, err)
	}
	if got, err := chooseMode([]string{deprecated, modeXChaCha}); err != nil || got != modeXChaCha {
		t.Fatalf("chooseMode = %q, %v, want XChaCha", got, err)
	}
	if _, err := chooseMode([]string{deprecated, "aead_aes256_gcm"}); err == nil {
		t.Fatal("negotiated a deprecated mode")
	}
	if _, err := newTransport(deprecated, make([]byte, 32), 1); err == nil {
		t.Fatal("accepted a deprecated mode")
	}
	if _, err := newTransport(modeAES, make([]byte, 16), 1); err == nil {
		t.Fatal("accepted an AES-128 key for AES-256")
	}
}

func TestRTPTransport(t *testing.T) {
	key := [32]byte{1, 2, 3, 4}
	block, err := aes.NewCipher(key[:])
	if err != nil {
		t.Fatal(err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		t.Fatal(err)
	}
	x, err := chacha20poly1305.NewX(key[:])
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		mode    string
		aead    cipher.AEAD
		packets [2]string
	}{
		{"aead_aes256_gcm_rtpsize", gcm, [2]string{
			"8078ffff010203041122334459bb13d5fd3add9fccf756933c35007428fddefffffffe",
			"807800000102030411223344e58c05fcbc65982ba157e7c282eabb5d8308feffffffff",
		}},
		{"aead_xchacha20_poly1305_rtpsize", x, [2]string{
			"8078ffff01020304112233446eff9e292cf979086884c08f0e51748631a65afffffffe",
			"80780000010203041122334417859f0faf100e431052159359f2a78122f0c6ffffffff",
		}},
	} {
		t.Run(tc.mode, func(t *testing.T) {
			tr, err := newTransport(tc.mode, key[:], 0x11223344)
			if err != nil {
				t.Fatal(err)
			}
			tr.seq = math.MaxUint16
			tr.counter = math.MaxUint32 - 2
			for _, want := range tc.packets {
				got, err := tr.seal([]byte{0xf8, 0xff, 0xfe}, 0x01020304)
				if err != nil || hex.EncodeToString(got) != want {
					t.Fatalf("seal = %x, %v, want %s", got, err, want)
				}
			}
			if _, err := tr.seal([]byte{1}, 1); err == nil {
				t.Fatal("wrapped the nonce counter")
			}
			testIncomingRTP(t, tr, tc.aead)
		})
	}
}

func testIncomingRTP(t *testing.T, tr *transport, aead cipher.AEAD) {
	t.Helper()
	nonce := make([]byte, aead.NonceSize())
	encode := func(flags, pt byte, extra, body []byte) []byte {
		nonce[3]++
		h := append([]byte{flags, pt, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9}, extra...)
		packet := append(h, aead.Seal(nil, nonce, body, h)...)
		return append(packet, nonce[:4]...)
	}
	ext := []byte{0xbe, 0xde, 0, 1}
	extra := append([]byte{0, 0, 0, 7}, ext...)
	packet := encode(0xb1, 0xf8, extra, []byte{0x10, 0x42, 0, 0, 1, 2, 3, 0, 2})
	for _, i := range []int{2, 12, 16, 20, 24, len(packet) - 5, len(packet) - 1} {
		bad := bytes.Clone(packet)
		bad[i] ^= 1
		if _, _, frame, err := tr.open(bad); err == nil || frame != nil {
			t.Fatalf("accepted tampered byte %d", i)
		}
	}
	ssrc, ts, frame, err := tr.open(packet)
	if err != nil || ssrc != 0x06070809 || ts != 0x02030405 || !bytes.Equal(frame, []byte{1, 2, 3}) {
		t.Fatalf("open = %x, %x, %x, %v", ssrc, ts, frame, err)
	}

	for _, tc := range []struct {
		name   string
		packet []byte
	}{
		{"short header", []byte{0x80, 120}},
		{"version", encode(0x40, 120, nil, []byte{1})},
		{"non Opus", encode(0x80, 111, nil, []byte{1})},
		{"missing CSRCs", encode(0x8f, 120, nil, []byte{1})},
		{"missing preamble", encode(0x90, 120, nil, []byte{1})},
		{"short extension", encode(0x90, 120, ext, []byte{1, 2, 3})},
		{"extension only", encode(0x90, 120, ext, []byte{1, 2, 3, 4})},
		{"zero padding", encode(0xa0, 120, nil, []byte{1, 0})},
		{"excess padding", encode(0xa0, 120, nil, []byte{1, 3})},
		{"padding after extension only", encode(0xb0, 120, ext, []byte{1, 2, 3, 4, 1})},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, _, frame, err := tr.open(tc.packet); err == nil || frame != nil {
				t.Fatalf("accepted malformed RTP as %x", frame)
			}
		})
	}
}
