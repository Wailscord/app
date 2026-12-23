package voice

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"slices"
	"testing"

	"golang.org/x/crypto/chacha20poly1305"
)

func TestOutboundLoss(t *testing.T) {
	key := [32]byte{4, 3, 2, 1}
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
		mode string
		aead cipher.AEAD
	}{
		{modeAES, gcm},
		{modeXChaCha, x},
	} {
		t.Run(tc.mode, func(t *testing.T) {
			tr, err := newTransport(tc.mode, key[:], 0x11223344)
			if err != nil {
				t.Fatal(err)
			}
			testReceptionReports(t, tr, tc.aead)
		})
	}
}

func testReceptionReports(t *testing.T, tr *transport, aead cipher.AEAD) {
	t.Helper()
	nonce := make([]byte, aead.NonceSize())
	copy(nonce, []byte{0xab, 0xcd, 0xef})
	encode := func(plain []byte) []byte {
		nonce[3]++
		header := plain[:8:8]
		packet := append(header, aead.Seal(nil, nonce, plain[8:], header)...)
		return append(packet, nonce[:4]...)
	}

	ours := [24]byte{0x11, 0x22, 0x33, 0x44, 32, 0xff, 0xff, 0xfe, 0x89, 0xab, 0xcd, 0xef}
	other := [24]byte{5, 6, 7, 8, 128, 0, 0, 2, 0, 0, 0, 9}
	zero := [24]byte{0x11, 0x22, 0x33, 0x44}
	rr := slices.Concat([]byte{0x81, 201, 0, 7, 1, 2, 3, 4}, ours[:])
	multi := slices.Concat([]byte{0x82, 201, 0, 13, 1, 2, 3, 4}, other[:], ours[:])
	foreign := slices.Concat([]byte{0x81, 201, 0, 7, 0x11, 0x22, 0x33, 0x44}, other[:])
	sr := slices.Concat([]byte{0x81, 200, 0, 12, 1, 2, 3, 4}, other[:20], ours[:])
	padded := slices.Concat([]byte{0xa1, 201, 0, 8, 1, 2, 3, 4}, zero[:], []byte{0, 0, 0, 4})
	feedback := []byte{0x81, 206, 0, 2, 1, 2, 3, 4, 0x11, 0x22, 0x33, 0x44}
	for _, tc := range []struct {
		name  string
		plain []byte
		rate  float64
		seq   uint32
	}{
		{"receiver", rr, 12.5, 0x89abcdef},
		{"second block", multi, 12.5, 0x89abcdef},
		{"sender", sr, 12.5, 0x89abcdef},
		{"compound", slices.Concat(foreign, feedback, sr), 12.5, 0x89abcdef},
		{"zero loss and sequence", slices.Concat(foreign, padded), 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rate, seq, ok := tr.outboundLoss(encode(tc.plain), tr.ssrc)
			if !ok || rate != tc.rate || seq != tc.seq {
				t.Fatalf("outboundLoss = %v, %#x, %v, want %v, %#x, true", rate, seq, ok, tc.rate, tc.seq)
			}
		})
	}

	packet := encode(rr)
	for _, i := range []int{7, 24, len(packet) - 5, len(packet) - 1} {
		bad := bytes.Clone(packet)
		bad[i] ^= 1
		if _, _, ok := tr.outboundLoss(bad, tr.ssrc); ok {
			t.Fatalf("accepted tampered byte %d", i)
		}
	}
	changed := func(p []byte, index int, value byte) []byte {
		b := bytes.Clone(p)
		b[index] = value
		return b
	}
	for _, tc := range []struct {
		name   string
		packet []byte
	}{
		{"short header", packet[:7]},
		{"short tag", packet[:27]},
		{"plaintext", rr},
		{"sender SSRC only", encode(foreign)},
		{"no blocks", encode([]byte{0x80, 201, 0, 1, 1, 2, 3, 4})},
		{"not a report", encode(changed(rr, 1, 204))},
		{"wrong version", encode(changed(rr, 0, 0x41))},
		{"overflowing length", encode(changed(changed(rr, 2, 255), 3, 255))},
		{"short sender info", encode(changed(rr, 1, 200))},
		{"missing second block", encode(changed(rr, 0, 0x82))},
		{"crosses member boundary", encode(slices.Concat(changed(rr, 0, 0x82), foreign))},
		{"trailing byte", encode(append(rr, 1))},
		{"truncated next member", encode(slices.Concat(rr, sr[:8]))},
		{"invalid next version", encode(slices.Concat(rr, changed(feedback, 0, 1)))},
		{"non RTCP member", encode(slices.Concat(rr, changed(feedback, 1, 120)))},
		{"padding before end", encode(slices.Concat(padded, feedback))},
		{"zero padding", encode(changed(padded, 35, 0))},
		{"misaligned padding", encode(changed(padded, 35, 3))},
		{"padding overlaps block", encode(changed(padded, 35, 8))},
		{"excess padding", encode(changed(padded, 35, 40))},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if rate, seq, ok := tr.outboundLoss(tc.packet, tr.ssrc); ok {
				t.Fatalf("accepted invalid report as %v, %#x", rate, seq)
			}
		})
	}
}
