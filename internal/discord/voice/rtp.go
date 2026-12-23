package voice

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"net"
	"slices"
	"time"

	"golang.org/x/crypto/chacha20poly1305"
)

func discover(ctx context.Context, conn net.Conn, ssrc uint32) (address string, port uint16, err error) {
	if err := ctx.Err(); err != nil {
		return "", 0, err
	}
	if err := conn.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
		return "", 0, err
	}
	done := make(chan struct{})
	stop := context.AfterFunc(ctx, func() {
		conn.SetDeadline(time.Now())
		close(done)
	})
	defer func() {
		if !stop() {
			<-done
			address, port, err = "", 0, ctx.Err()
		}
		if resetErr := conn.SetDeadline(time.Time{}); err == nil && resetErr != nil {
			address, port, err = "", 0, resetErr
		}
	}()

	const size = 74
	var b [size + 1]byte
	be := binary.BigEndian
	be.PutUint16(b[:], 1)
	be.PutUint16(b[2:], size-4)
	be.PutUint32(b[4:], ssrc)
	if _, err := conn.Write(b[:size]); err != nil {
		return "", 0, fmt.Errorf("send voice IP discovery: %w", err)
	}
	n, err := conn.Read(b[:])
	if err != nil {
		return "", 0, fmt.Errorf("read voice IP discovery: %w", err)
	}
	if n != size || be.Uint16(b[:]) != 2 || be.Uint16(b[2:]) != size-4 || be.Uint32(b[4:]) != ssrc {
		return "", 0, errors.New("invalid voice IP discovery response")
	}
	end := bytes.IndexByte(b[8:72], 0)
	if end < 0 {
		return "", 0, errors.New("unterminated voice IP address")
	}
	address, port = string(b[8:8+end]), be.Uint16(b[72:])
	ip := net.ParseIP(address)
	if ip == nil || ip.IsUnspecified() || ip.IsMulticast() || port == 0 {
		return "", 0, errors.New("invalid voice IP address or port")
	}
	return address, port, nil
}

const (
	modeAES     = "aead_aes256_gcm_rtpsize"
	modeXChaCha = "aead_xchacha20_poly1305_rtpsize"
	rtpHeader   = 12
	opusPT      = 120
)

var (
	errVoiceMode = errors.New("unsupported voice encryption mode")
	errRTP       = errors.New("invalid voice RTP packet")
)

func chooseMode(modes []string) (string, error) {
	for _, mode := range []string{modeAES, modeXChaCha} {
		if slices.Contains(modes, mode) {
			return mode, nil
		}
	}
	return "", errVoiceMode
}

type transport struct {
	aead    cipher.AEAD
	ssrc    uint32
	seq     uint16
	counter uint32
	nonce   [chacha20poly1305.NonceSizeX]byte
	packet  []byte
}

func newTransport(mode string, key []byte, ssrc uint32) (*transport, error) {
	if len(key) != 32 {
		return nil, errors.New("voice transport key must be 32 bytes")
	}
	var aead cipher.AEAD
	var err error
	switch mode {
	case modeAES:
		block, blockErr := aes.NewCipher(key)
		if blockErr != nil {
			return nil, blockErr
		}
		aead, err = cipher.NewGCM(block)
	case modeXChaCha:
		aead, err = chacha20poly1305.NewX(key)
	default:
		return nil, errVoiceMode
	}
	if err != nil {
		return nil, err
	}
	var seq [2]byte
	rand.Read(seq[:])
	return &transport{aead: aead, ssrc: ssrc, seq: binary.BigEndian.Uint16(seq[:])}, nil
}

func (t *transport) seal(frame []byte, timestamp uint32) ([]byte, error) {
	if len(frame) == 0 {
		return nil, errors.New("empty voice frame")
	}
	packet, err := t.sealRTP(opusPT, t.seq, timestamp, t.ssrc, nil, nil, frame)
	if err == nil {
		t.seq++
	}
	return packet, err
}

func (t *transport) sealRTP(pt byte, seq uint16, timestamp, ssrc uint32, extensions, descriptor, frame []byte) ([]byte, error) {
	if t.counter == math.MaxUint32 {
		return nil, errors.New("voice transport nonce exhausted")
	}
	t.counter++
	nonce := t.nonce[:t.aead.NonceSize()]
	binary.BigEndian.PutUint32(nonce, t.counter)

	header := rtpHeader
	if len(extensions) != 0 {
		header += 4
	}
	size := header + len(extensions) + len(descriptor) + len(frame) + t.aead.Overhead() + 4
	t.packet = slices.Grow(t.packet[:0], size)[:size]
	h := t.packet[:header]
	h[0], h[1] = 0x80, pt
	binary.BigEndian.PutUint16(h[2:], seq)
	binary.BigEndian.PutUint32(h[4:], timestamp)
	binary.BigEndian.PutUint32(h[8:], ssrc)
	if len(extensions) != 0 {
		h[0] |= 0x10
		binary.BigEndian.PutUint16(h[12:], 0xbede)
		binary.BigEndian.PutUint16(h[14:], uint16(len(extensions)/4))
	}

	body := t.packet[header:header]
	if len(extensions)+len(descriptor) != 0 {
		plain := append(body, extensions...)
		plain = append(plain, descriptor...)
		frame = append(plain, frame...)
	}
	t.aead.Seal(body, nonce, frame, h)
	copy(t.packet[size-4:], nonce[:4])
	return t.packet, nil
}

func (t *transport) open(packet []byte) (ssrc uint32, timestamp uint32, frame []byte, err error) {
	if len(packet) < rtpHeader || packet[1]&0x7f != opusPT {
		return 0, 0, nil, errRTP
	}
	frame, err = t.openRTP(packet)
	if err != nil {
		return 0, 0, nil, err
	}
	return binary.BigEndian.Uint32(packet[8:]), binary.BigEndian.Uint32(packet[4:]), frame, nil
}

func (t *transport) openRTP(packet []byte) ([]byte, error) {
	if packet[0]>>6 != 2 {
		return nil, errRTP
	}
	header := rtpHeader + 4*int(packet[0]&0x0f)
	extension := packet[0]&0x10 != 0
	if extension {
		header += 4
	}
	end := len(packet) - 4
	if end <= header+t.aead.Overhead() {
		return nil, errRTP
	}
	nonce := t.nonce[:t.aead.NonceSize()]
	copy(nonce, packet[end:])
	body := packet[header:end]
	frame, err := t.aead.Open(body[:0], nonce, body, packet[:header])
	if err != nil {
		return nil, err
	}
	if extension {
		n := 4 * int(binary.BigEndian.Uint16(packet[header-2:header]))
		if n >= len(frame) {
			return nil, errRTP
		}
		frame = frame[n:]
	}
	if packet[0]&0x20 != 0 {
		n := int(frame[len(frame)-1])
		if n == 0 || n >= len(frame) {
			return nil, errRTP
		}
		frame = frame[:len(frame)-n]
	}
	return frame, nil
}
