package voice

import (
	"bytes"
	"crypto/rand"
	"encoding/binary"
	"errors"
)

const (
	vp9PT         = 101
	vp9RTX        = 102
	maxVideoFrame = 512 << 10
	maxVideoWire  = maxVideoFrame + 64
	videoMTU      = 1200

	vp9I = 0x80
	vp9P = 0x40
	vp9L = 0x20
	vp9F = 0x10
	vp9B = 0x08
	vp9E = 0x04
	vp9V = 0x02
)

type videoSender struct {
	started bool
	seq     uint16
	picture uint16
}

func (s *videoSender) send(t *transport, ssrc uint32, timestamp uint32, key bool, wire []byte, write func([]byte) error) error {
	if len(wire) == 0 || len(wire) > maxVideoWire {
		return errors.New("invalid video frame size")
	}
	if !s.started {
		var seed [4]byte
		rand.Read(seed[:])
		s.seq = binary.BigEndian.Uint16(seed[:])
		s.picture = binary.BigEndian.Uint16(seed[2:])
		s.started = true
	}
	extensions := []byte{
		11<<4 | 2, '1', '0', '0',
		6<<4 | 2, 0, 0, 10,
	}
	descriptor := []byte{vp9I | vp9B, 0, 0}
	if !key {
		descriptor[0] |= vp9P
	}
	binary.BigEndian.PutUint16(descriptor[1:], 0x8000|s.picture)
	s.picture++
	limit := videoMTU - rtpHeader - 4 - len(extensions) - len(descriptor) - t.aead.Overhead() - 4
	for len(wire) > 0 {
		n := min(limit, len(wire))
		pt := byte(vp9PT)
		if n == len(wire) {
			descriptor[0] |= vp9E
			pt |= 0x80
		}
		packet, err := t.sealRTP(pt, s.seq, timestamp, ssrc, extensions, descriptor, wire[:n])
		if err != nil {
			return err
		}
		s.seq++
		if err := write(packet); err != nil {
			return err
		}
		descriptor[0] &^= vp9B
		wire = wire[n:]
	}
	return nil
}

func (t *transport) openVideo(packet []byte) (ssrc uint32, seq uint16, timestamp uint32, payload []byte, err error) {
	if len(packet) < rtpHeader {
		return 0, 0, 0, nil, errRTP
	}
	pt := packet[1] & 0x7f
	if pt != vp9PT && pt != vp9RTX {
		return 0, 0, 0, nil, errRTP
	}
	payload, err = t.openRTP(packet)
	if err != nil {
		return 0, 0, 0, nil, err
	}
	seq = binary.BigEndian.Uint16(packet[2:])
	if pt == vp9RTX {
		if len(payload) <= 2 {
			return 0, 0, 0, nil, errRTP
		}
		seq = binary.BigEndian.Uint16(payload)
		payload = payload[2:]
	}
	return binary.BigEndian.Uint32(packet[8:]), seq, binary.BigEndian.Uint32(packet[4:]), payload, nil
}

type vp9Picture struct {
	id       int
	spatial  byte
	flexible bool
	key      bool
}

type vp9Fragment struct {
	vp9Picture
	begin, end bool
	data       []byte
}

func parseVP9(p []byte) (vp9Fragment, bool) {
	var f vp9Fragment
	if len(p) < 2 {
		return f, false
	}
	flags := p[0]
	f.begin, f.end = flags&vp9B != 0, flags&vp9E != 0
	f.key, f.flexible = flags&vp9P == 0, flags&vp9F != 0
	f.id = -1
	i := 1
	if flags&vp9I != 0 {
		f.id = int(p[i])
		i++
		if f.id&0x80 != 0 {
			if i >= len(p) {
				return f, false
			}
			f.id = (f.id&0x7f)<<8 | int(p[i])
			i++
		}
	} else if f.flexible {
		return f, false
	}
	if flags&vp9L != 0 {
		if i >= len(p) || p[i]&1 != 0 {
			return f, false
		}
		f.spatial = p[i] >> 1 & 7
		i++
		if !f.flexible {
			i++
		}
	}
	if f.flexible && !f.key {
		for refs := 0; ; refs++ {
			if refs == 3 || i >= len(p) || p[i]>>1 == 0 {
				return f, false
			}
			i++
			if p[i-1]&1 == 0 {
				break
			}
		}
	}
	if flags&vp9V != 0 {
		if i >= len(p) {
			return f, false
		}
		ss := p[i]
		i++
		if ss&0x10 != 0 {
			i += 4 * (int(ss>>5) + 1)
		}
		if ss&0x08 != 0 {
			if i >= len(p) {
				return f, false
			}
			groups := int(p[i])
			i++
			for range groups {
				if i >= len(p) {
					return f, false
				}
				i += 1 + int(p[i]>>2&3)
			}
		}
	}
	if i >= len(p) {
		return f, false
	}
	f.data = p[i:]
	return f, true
}

type videoReceiver struct {
	state     byte
	timestamp uint32
	next      uint16
	picture   vp9Picture
	frame     []byte
	pending   map[uint16]vp9Fragment
	size      int
}

const (
	videoIdle = iota
	videoCollecting
	videoComplete
	videoBroken
)

func (r *videoReceiver) push(seq uint16, timestamp uint32, payload []byte) (wire []byte, key bool) {
	fresh := r.state == videoIdle || timestamp != r.timestamp
	if r.state != videoIdle && int32(timestamp-r.timestamp) < 0 {
		return nil, false
	}
	if !fresh {
		if r.state != videoCollecting || len(r.frame) > 0 && int16(seq-r.next) < 0 {
			return nil, false
		}
		if _, duplicate := r.pending[seq]; duplicate {
			return nil, false
		}
	}
	f, ok := parseVP9(payload)
	if fresh {
		canPredict := r.state == videoComplete
		clear(r.pending)
		r.frame = r.frame[:0]
		r.size = 0
		r.timestamp, r.picture = timestamp, f.vp9Picture
		r.state = videoCollecting
		if !f.key && !canPredict {
			r.state = videoBroken
			return nil, false
		}
	}
	if !ok || f.vp9Picture != r.picture || len(f.data) > maxVideoWire-r.size {
		r.state = videoBroken
		return nil, false
	}
	r.size += len(f.data)
	if f.begin {
		if len(r.frame) > 0 || !f.key && seq != r.next {
			r.state = videoBroken
			return nil, false
		}
		r.next = seq
	} else if len(r.frame) == 0 || seq != r.next {
		const window = 32
		if len(r.pending) >= window || len(r.frame) > 0 && seq-r.next > window {
			r.state = videoBroken
			return nil, false
		}
		if r.pending == nil {
			r.pending = make(map[uint16]vp9Fragment)
		}
		f.data = bytes.Clone(f.data)
		r.pending[seq] = f
		return nil, false
	}
	for {
		r.next++
		if f.end {
			if len(r.pending) != 0 {
				r.state = videoBroken
				return nil, false
			}
			r.state = videoComplete
			if f.begin {
				return f.data, f.key
			}
			r.frame = append(r.frame, f.data...)
			return r.frame, f.key
		}
		r.frame = append(r.frame, f.data...)
		f, ok = r.pending[r.next]
		if !ok {
			return nil, false
		}
		delete(r.pending, r.next)
	}
}
