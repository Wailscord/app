package voice

import (
	"bytes"
	"encoding/binary"
	"errors"
	"math"
	"testing"
)

func TestVP9Transport(t *testing.T) {
	for _, mode := range []string{modeAES, modeXChaCha} {
		t.Run(mode, func(t *testing.T) {
			tr, err := newTransport(mode, make([]byte, 32), 7)
			if err != nil {
				t.Fatal(err)
			}
			audioSeq := tr.seq
			if _, err := tr.seal([]byte{0x42}, 0); err != nil {
				t.Fatal(err)
			}
			const ssrc = 0x11223344
			var receiver videoReceiver
			sender := videoSender{started: true, seq: math.MaxUint16, picture: 0x7fff}
			wantSeq := uint16(math.MaxUint16)
			counter := uint32(1)
			for i, frame := range [][]byte{bytes.Repeat([]byte{0x8f, 0, 0xaa}, 1200), {0xfa, 0xfb}} {
				ts := uint32(90000 + i*3000)
				first, done := true, false
				err := sender.send(tr, ssrc, ts, i == 0, frame, func(packet []byte) error {
					if done || len(packet) > 1200 || packet[1]&0x7f != 101 || !bytes.Equal(packet[12:16], []byte{0xbe, 0xde, 0, 2}) {
						t.Fatalf("unexpected video packet, size %d, header %x", len(packet), packet[:16])
					}
					counter++
					end := len(packet) - 4
					if got := binary.BigEndian.Uint32(packet[end:]); got != counter {
						t.Fatalf("video nonce = %d, want %d", got, counter)
					}
					nonce := make([]byte, tr.aead.NonceSize())
					copy(nonce, packet[end:])
					body, err := tr.aead.Open(nil, nonce, packet[16:end], packet[:16])
					if err != nil || !bytes.Equal(body[:4], []byte{0xb2, '1', '0', '0'}) || body[4] != 0x62 {
						t.Fatalf("missing encrypted RID or playout delay, %v", err)
					}
					if first {
						testVP9Tamper(t, tr, packet)
					}
					id, seq, timestamp, payload, err := tr.openVideo(packet)
					if err != nil || id != ssrc || seq != wantSeq || timestamp != ts {
						t.Fatalf("openVideo = %x, %d, %d, %v", id, seq, timestamp, err)
					}
					wantSeq++
					last := packet[1]&0x80 != 0
					if (payload[0]&8 != 0) != first || (payload[0]&4 != 0) != last || binary.BigEndian.Uint16(payload[1:]) != []uint16{0xffff, 0x8000}[i] {
						t.Fatalf("unexpected VP9 descriptor %x", payload[:3])
					}
					got, key := receiver.push(seq, timestamp, payload)
					if last && (!bytes.Equal(got, frame) || key != (i == 0)) || !last && got != nil {
						t.Fatalf("frame %d, last %v, got %d bytes, key %v", i, last, len(got), key)
					}
					first, done = false, last
					return nil
				})
				if err != nil || !done {
					t.Fatalf("send = %v, complete %v", err, done)
				}
			}
			audio, err := tr.seal([]byte{0x43}, 960)
			if err != nil || binary.BigEndian.Uint32(audio[len(audio)-4:]) != counter+1 || binary.BigEndian.Uint16(audio[2:]) != audioSeq+1 {
				t.Fatalf("audio after video = %x, %v", audio, err)
			}
		})
	}
}

func testVP9Tamper(t *testing.T, tr *transport, packet []byte) {
	t.Helper()
	for _, i := range []int{1, 2, 4, 8, 12, 16, 24, 27, len(packet) - 5, len(packet) - 4} {
		bad := bytes.Clone(packet)
		bad[i] ^= 0x80
		if _, _, _, data, err := tr.openVideo(bad); err == nil || data != nil {
			t.Fatalf("accepted tampered byte %d", i)
		}
	}
}

func TestVP9Repair(t *testing.T) {
	tr, err := newTransport(modeAES, make([]byte, 32), 42)
	if err != nil {
		t.Fatal(err)
	}
	var r videoReceiver
	const ts = math.MaxUint32
	if got, _ := r.push(65534, ts, []byte{8, 'a'}); got != nil {
		t.Fatal("emitted the first fragment")
	}
	last := []byte{4, 'c'}
	if got, _ := r.push(0, ts, last); got != nil {
		t.Fatal("emitted a frame with a hole")
	}
	clear(last)
	rid := []byte{0xc2, '1', '0', '0'}
	packet, err := tr.sealRTP(102, 27, ts, 44, rid, nil, []byte{0xff, 0xff, 0, 'b'})
	if err != nil {
		t.Fatal(err)
	}
	ssrc, seq, timestamp, payload, err := tr.openVideo(packet)
	if err != nil || ssrc != 44 || seq != 65535 || timestamp != ts {
		t.Fatalf("open RTX = %d, %d, %d, %v", ssrc, seq, timestamp, err)
	}
	if got, key := r.push(seq, timestamp, payload); !key || string(got) != "abc" {
		t.Fatalf("repaired frame = %q, key %v", got, key)
	}
	if got, key := r.push(1, 0, []byte{0x4c, 'd'}); key || string(got) != "d" {
		t.Fatalf("delta after wrap = %q, key %v", got, key)
	}
	for _, data := range [][]byte{{1}, {1, 2}} {
		packet, err := tr.sealRTP(102, 28, ts, 44, rid, nil, data)
		if err != nil {
			t.Fatal(err)
		}
		if _, _, _, payload, err := tr.openVideo(packet); err == nil || payload != nil {
			t.Fatalf("accepted short RTX %x", data)
		}
	}
}

func TestVP9Loss(t *testing.T) {
	var r videoReceiver
	for _, tc := range []struct {
		name string
		seq  uint16
		ts   uint32
		data []byte
		want string
	}{
		{"join during delta", 1, 1, []byte{0x4c, 'a'}, ""},
		{"first key", 2, 2, []byte{12, 'b'}, "b"},
		{"lost whole frame", 4, 4, []byte{0x4c, 'c'}, ""},
		{"still waiting", 5, 5, []byte{0x4c, 'd'}, ""},
		{"new key", 6, 6, []byte{12, 'e'}, "e"},
		{"incomplete delta", 7, 7, []byte{0x48, 'f'}, ""},
		{"missing end", 8, 8, []byte{0x4c, 'g'}, ""},
		{"start key", 9, 9, []byte{0x88, 1, 'h'}, ""},
		{"changed picture ID", 10, 9, []byte{0x84, 2, 'i'}, ""},
		{"broken chain", 11, 10, []byte{0x4c, 'j'}, ""},
		{"reordered end", 14, 11, []byte{4, 'm'}, ""},
		{"late previous packet", 12, 10, []byte{12, 'k'}, ""},
		{"reordered start", 13, 11, []byte{8, 'l'}, "lm"},
		{"late duplicate", 14, 11, []byte{4, 'm'}, ""},
		{"next delta", 15, 12, []byte{0x4c, 'n'}, "n"},
	} {
		got, _ := r.push(tc.seq, tc.ts, tc.data)
		if string(got) != tc.want {
			t.Fatalf("%s got %q, want %q", tc.name, got, tc.want)
		}
	}
}

func TestVP9Descriptors(t *testing.T) {
	for _, tc := range []struct {
		name string
		data []byte
		key  bool
	}{
		{"flexible with three references", []byte{0xfc, 0x7f, 0x20, 3, 5, 6, 0x42}, false},
		{"non-flexible with dimensions and groups", []byte{
			0xae, 0x80, 0x42, 0x10, 3, 0x38,
			1, 64, 0, 180, 2, 128, 1, 104,
			2, 0x08, 1, 2, 0x04, 1, 0x42,
		}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, ok := parseVP9(tc.data)
			if !ok || f.key != tc.key || !bytes.Equal(f.data, []byte{0x42}) {
				t.Fatalf("parsed %+v, ok %v", f, ok)
			}
			for i := range tc.data {
				if _, ok := parseVP9(tc.data[:i]); ok {
					t.Fatalf("accepted truncated descriptor %x", tc.data[:i])
				}
			}
		})
	}
	for _, p := range [][]byte{
		{0x1c, 1},
		{0xdc, 1, 0, 1},
		{0xdc, 1, 3, 5, 7, 8, 1},
		{0x2c, 1, 0, 1},
		{0x0e, 0x08, 255, 0x04, 1},
	} {
		if _, ok := parseVP9(p); ok {
			t.Fatalf("accepted malformed descriptor %x", p)
		}
	}
}

func TestVP9Bounds(t *testing.T) {
	tr, err := newTransport(modeAES, make([]byte, 32), 1)
	if err != nil {
		t.Fatal(err)
	}
	var s videoSender
	var r videoReceiver
	frame := make([]byte, maxVideoFrame+64)
	var got []byte
	err = s.send(tr, 2, 1, true, frame, func(packet []byte) error {
		_, seq, ts, payload, err := tr.openVideo(packet)
		if err == nil {
			got, _ = r.push(seq, ts, payload)
		}
		return err
	})
	if err != nil || !bytes.Equal(got, frame) {
		t.Fatalf("maximum frame returned %d bytes, %v", len(got), err)
	}
	tooLarge := append(frame, 0)
	for _, data := range [][]byte{nil, tooLarge} {
		if err := s.send(tr, 2, 2, true, data, func([]byte) error {
			t.Fatal("wrote invalid frame")
			return nil
		}); err == nil {
			t.Fatalf("accepted a %d-byte frame", len(data))
		}
	}
	tooLarge[0] = 8
	r.push(0, 2, tooLarge)
	if got, _ := r.push(1, 2, []byte{4, 1}); got != nil {
		t.Fatal("assembled oversized frame")
	}
	stop := errors.New("write failed")
	before := tr.counter
	err = s.send(tr, 2, 3, true, frame, func([]byte) error { return stop })
	if !errors.Is(err, stop) || tr.counter != before+1 {
		t.Fatalf("failed send used %d nonces, error %v", tr.counter-before, err)
	}
}
