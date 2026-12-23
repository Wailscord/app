package voice

import (
	"context"
	"encoding/binary"
	"time"
)

type Details struct {
	Reset          bool     `json:"reset,omitempty"`
	PingMS         *float64 `json:"pingMs,omitempty"`
	TimedOut       bool     `json:"timedOut,omitempty"`
	LossPercent    *float64 `json:"lossPercent,omitempty"`
	VerificationID string   `json:"verificationId,omitempty"`
}

func (l *Link) PrivacyCode(verificationID string) string {
	l.mu.Lock()
	defer l.mu.Unlock()
	if verificationID == "" || verificationID != l.details.VerificationID || l.phase != "connected" {
		return ""
	}
	return l.privacyCode
}

func (c *control) syncMedia(ctx context.Context) {
	if c.stage {
		return
	}
	state := c.keys.State()
	if c.hasEpoch && (!state.Ready || c.epoch != state.EpochID) {
		clear(c.priority)
	}
	if !state.Ready {
		if c.hasEpoch {
			c.hasEpoch = false
			c.probes.sent = time.Time{}
			c.probes.missed = 0
			c.link.setPhase("securing", "")
		}
		c.waitForPeers()
		return
	}
	c.alone = false
	if c.hasEpoch && c.epoch == state.EpochID {
		return
	}
	c.hasEpoch, c.epoch = true, state.EpochID
	code, err := c.keys.EpochAuthenticatorCode(ctx)
	if err != nil {
		code = ""
	}
	roster, err := readRoster(ctx, c.keys)
	if err != nil {
		roster = nil
	}
	c.link.setEpoch("connected", code, roster)
}

const aloneAfter = 500 * time.Millisecond

func (c *control) waitForPeers() {
	alone := c.link.role == callMedia && len(c.peers) == 0 && time.Since(c.described) >= aloneAfter
	if alone == c.alone {
		return
	}
	c.alone = alone
	if alone {
		c.link.setPhase("connected", "")
	} else {
		c.link.setPhase("securing", "")
	}
}

const pingInterval = 5 * time.Second

type probes struct {
	serial uint64
	sent   time.Time
	missed int

	reported time.Time
	sequence uint32
}

func (c *control) pingUDP() error {
	p, l := &c.probes, c.link
	now := time.Now()
	l.mu.Lock()
	if l.phase == "connected" {
		if !p.sent.IsZero() {
			p.missed++
			if p.missed == 3 {
				l.details.TimedOut = true
				l.changed = true
			}
		}
		if rate, ok := c.inboundLoss(); ok {
			p.reported = now
			l.setLoss(rate)
		}
		if l.details.LossPercent != nil && now.Sub(p.reported) >= 3*pingInterval {
			l.details.LossPercent = nil
			l.changed = true
		}
		p.sent = now
	}
	l.mu.Unlock()
	var packet [8]byte
	binary.LittleEndian.PutUint64(packet[:], p.serial)
	p.serial++
	_, err := c.udp.Write(packet[:])
	return err
}

func (c *control) pong(packet []byte) {
	p := &c.probes
	if p.sent.IsZero() || binary.LittleEndian.Uint64(packet) != p.serial-1 {
		return
	}
	elapsed := time.Since(p.sent)
	p.sent, p.missed = time.Time{}, 0
	l := c.link
	l.mu.Lock()
	defer l.mu.Unlock()
	l.details.PingMS = new(float64(elapsed) / float64(time.Millisecond))
	l.details.TimedOut = false
	l.changed = true
}

func (c *control) report(packet []byte) {
	ssrc := c.cipher.ssrc
	switch c.link.role {
	case watchStream:
		return
	case publishScreen:
		ssrc = c.video.local.SSRC
	}
	rate, sequence, ok := c.cipher.outboundLoss(packet, ssrc)
	p := &c.probes
	if !ok || !p.reported.IsZero() && int32(sequence-p.sequence) <= 0 {
		return
	}
	p.reported, p.sequence = time.Now(), sequence
	l := c.link
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.phase == "connected" {
		l.setLoss(rate)
	}
}

func (l *Link) setLoss(rate float64) {
	if l.details.LossPercent == nil || *l.details.LossPercent != rate {
		l.details.LossPercent = &rate
		l.changed = true
	}
}

type lossMeter struct {
	started            bool
	highest            uint16
	expected, received int
}

func (m *lossMeter) add(seq uint16) {
	ahead := int16(seq - m.highest)
	switch {
	case !m.started || ahead > 1000 || ahead < -1000:
		m.started, m.highest = true, seq
		m.expected++
	case ahead > 0:
		m.highest = seq
		m.expected += int(ahead)
	}
	m.received++
}

func (m *lossMeter) take() (rate float64, ok bool) {
	const minimum = 50
	if m.expected < minimum {
		return 0, false
	}
	rate = float64(max(0, m.expected-m.received)) * 100 / float64(m.expected)
	m.expected, m.received = 0, 0
	return rate, true
}

func (c *control) inboundLoss() (float64, bool) {
	peer := c.video.remote[c.streamOwner]
	if c.link.role != watchStream || peer == nil {
		return 0, false
	}
	return peer.loss.take()
}
