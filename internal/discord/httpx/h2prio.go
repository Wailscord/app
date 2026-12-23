//go:build !android

package httpx

import (
	"encoding/binary"
	"net"
	"strings"
	"sync"

	"github.com/bogdanfinn/fhttp/http2/hpack"
	tls "github.com/bogdanfinn/utls"
)

const (
	frameData         = 0x0
	frameHeaders      = 0x1
	frameRSTStream    = 0x3
	frameContinuation = 0x9

	flagEndStream  = 0x1
	flagEndHeaders = 0x4
	flagPadded     = 0x8
	flagPriority   = 0x20

	clientPrefaceLen = 24
)

type priorityConn struct {
	*tls.UConn

	wmu      sync.Mutex
	preface  int
	pending  []byte
	held     []byte
	heldFrag []byte
	dec      *hpack.Decoder
	urgency  int

	rmu  sync.Mutex
	rhdr [9]byte
	rn   int
	skip int

	smu     sync.Mutex
	lists   [5][]uint32
	streams map[uint32]*streamState
}

type streamState struct {
	prio         int
	localClosed  bool
	remoteClosed bool
}

func newPriorityConn(c *tls.UConn) *priorityConn {
	pc := &priorityConn{UConn: c, preface: clientPrefaceLen, streams: make(map[uint32]*streamState)}
	pc.dec = hpack.NewDecoder(4096, func(f hpack.HeaderField) {
		if f.Name == "priority" {
			pc.urgency = parseUrgency(f.Value)
		}
	})
	pc.dec.SetAllowedMaxDynamicTableSize(1 << 20)
	return pc
}

func parseUrgency(v string) int {
	for p := range strings.SplitSeq(v, ",") {
		p = strings.TrimSpace(p)
		if rest, ok := strings.CutPrefix(p, "u="); ok && len(rest) == 1 && rest[0] >= '0' && rest[0] <= '7' {
			return int(rest[0] - '0')
		}
	}
	return 3
}

func spdyPriority(urgency int) int {
	if urgency == 0 {
		return 0
	}
	return 1
}

func http2Weight(prio int) uint8 {
	return uint8(256 - prio*(255/7) - 1)
}

func (pc *priorityConn) Write(p []byte) (int, error) {
	pc.wmu.Lock()
	defer pc.wmu.Unlock()
	n := len(p)
	var out []byte
	if pc.preface > 0 {
		k := min(pc.preface, len(p))
		out = append(out, p[:k]...)
		p = p[k:]
		pc.preface -= k
	}
	pc.pending = append(pc.pending, p...)
	for len(pc.pending) >= 9 {
		length := int(pc.pending[0])<<16 | int(pc.pending[1])<<8 | int(pc.pending[2])
		if len(pc.pending) < 9+length {
			break
		}
		frame := pc.pending[:9+length]
		out = pc.handleFrame(out, frame)
		pc.pending = pc.pending[9+length:]
	}
	if len(pc.pending) == 0 {
		pc.pending = nil
	}
	if len(out) > 0 {
		if _, err := pc.UConn.Write(out); err != nil {
			return 0, err
		}
	}
	return n, nil
}

func (pc *priorityConn) handleFrame(out, frame []byte) []byte {
	typ, flags := frame[3], frame[4]
	stream := binary.BigEndian.Uint32(frame[5:9]) & 0x7fffffff
	switch typ {
	case frameHeaders:
		frag := frame[9:]
		pad := 0
		if flags&flagPadded != 0 && len(frag) > 0 {
			pad = int(frag[0])
			frag = frag[1:]
		}
		if flags&flagPriority != 0 && len(frag) >= 5 {
			frag = frag[5:]
		}
		frag = frag[:max(len(frag)-pad, 0)]
		if flags&flagEndStream != 0 {
			pc.markClosed(stream, true)
		}
		buf := append([]byte(nil), frame...)
		if flags&flagEndHeaders == 0 {
			pc.held, pc.heldFrag = buf, append([]byte(nil), frag...)
			return out
		}
		pc.rewrite(buf, stream, frag)
		return append(out, buf...)
	case frameContinuation:
		if pc.held == nil {
			return append(out, frame...)
		}
		pc.held = append(pc.held, frame...)
		pc.heldFrag = append(pc.heldFrag, frame[9:]...)
		if flags&flagEndHeaders == 0 {
			return out
		}
		held := pc.held
		hstream := binary.BigEndian.Uint32(held[5:9]) & 0x7fffffff
		pc.rewrite(held, hstream, pc.heldFrag)
		pc.held, pc.heldFrag = nil, nil
		return append(out, held...)
	case frameData:
		if flags&flagEndStream != 0 {
			pc.markClosed(stream, true)
		}
	case frameRSTStream:
		pc.remove(stream)
	}
	return append(out, frame...)
}

func (pc *priorityConn) rewrite(buf []byte, stream uint32, block []byte) {
	pc.urgency = 3
	if _, err := pc.dec.Write(block); err != nil {
		return
	}
	if buf[4]&flagPriority == 0 {
		return
	}
	off := 9
	if buf[4]&flagPadded != 0 {
		off++
	}
	if len(buf) < off+5 {
		return
	}
	parent, weight := pc.open(stream, spdyPriority(pc.urgency))
	binary.BigEndian.PutUint32(buf[off:], parent|0x80000000)
	buf[off+4] = weight
}

func (pc *priorityConn) open(stream uint32, prio int) (uint32, uint8) {
	pc.smu.Lock()
	defer pc.smu.Unlock()
	var parent uint32
	for i := prio; i >= 0; i-- {
		if l := pc.lists[i]; len(l) > 0 {
			parent = l[len(l)-1]
			break
		}
	}
	pc.lists[prio] = append(pc.lists[prio], stream)
	st, ok := pc.streams[stream]
	if !ok {
		st = &streamState{}
		pc.streams[stream] = st
	}
	st.prio = prio
	if st.localClosed && st.remoteClosed {
		pc.removeLocked(stream)
	}
	return parent, http2Weight(prio)
}

func (pc *priorityConn) markClosed(stream uint32, local bool) {
	pc.smu.Lock()
	defer pc.smu.Unlock()
	st, ok := pc.streams[stream]
	if !ok {
		st = &streamState{prio: -1}
		pc.streams[stream] = st
	}
	if local {
		st.localClosed = true
	} else {
		st.remoteClosed = true
	}
	if st.localClosed && st.remoteClosed {
		pc.removeLocked(stream)
	}
}

func (pc *priorityConn) remove(stream uint32) {
	pc.smu.Lock()
	defer pc.smu.Unlock()
	pc.removeLocked(stream)
}

func (pc *priorityConn) removeLocked(stream uint32) {
	st, ok := pc.streams[stream]
	if !ok {
		return
	}
	delete(pc.streams, stream)
	if st.prio < 0 {
		return
	}
	l := pc.lists[st.prio]
	for i, id := range l {
		if id == stream {
			pc.lists[st.prio] = append(l[:i:i], l[i+1:]...)
			break
		}
	}
}

func (pc *priorityConn) Read(p []byte) (int, error) {
	n, err := pc.UConn.Read(p)
	if n > 0 {
		pc.scan(p[:n])
	}
	return n, err
}

func (pc *priorityConn) scan(b []byte) {
	pc.rmu.Lock()
	defer pc.rmu.Unlock()
	for len(b) > 0 {
		if pc.skip > 0 {
			k := min(pc.skip, len(b))
			pc.skip -= k
			b = b[k:]
			continue
		}
		k := copy(pc.rhdr[pc.rn:], b)
		pc.rn += k
		b = b[k:]
		if pc.rn < 9 {
			return
		}
		pc.rn = 0
		h := pc.rhdr
		pc.skip = int(h[0])<<16 | int(h[1])<<8 | int(h[2])
		stream := binary.BigEndian.Uint32(h[5:9]) & 0x7fffffff
		switch h[3] {
		case frameHeaders, frameData:
			if h[4]&flagEndStream != 0 && stream != 0 {
				pc.markClosed(stream, false)
			}
		case frameRSTStream:
			pc.remove(stream)
		}
	}
}

var _ net.Conn = (*priorityConn)(nil)
