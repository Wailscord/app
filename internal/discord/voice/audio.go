package voice

import (
	"crypto/rand"
	"errors"
	"net"
	"sync"
)

const (
	maxOpus     = 1 + 1275
	maxBatch    = 3
	maxPlayback = 48
)

const (
	speakingVoice = 1 << iota
	speakingScreen
	speakingPriority
)

type Audio struct {
	UserID    string `json:"userId"`
	Timestamp uint32 `json:"timestamp"`
	Priority  bool   `json:"priority,omitempty"`
	Opus      []byte `json:"opus"`
}

type AudioGate struct {
	Send, Receive, Priority bool
}

type mediaRole uint8

const (
	callMedia mediaRole = iota
	watchStream
	publishScreen
)

type Link struct {
	mu          sync.Mutex
	phase       string
	step        string
	gate        AudioGate
	role        mediaRole
	guildCall   bool
	screenAudio bool
	generation  uint64
	pending     [maxBatch][]byte
	count       int
	playback    []Audio
	details     Details
	changed     bool
	privacyCode string
	roster      Roster
	clips       map[string]struct{}
	video       videoBuffer
	drawings    DrawingRelay
	media       net.Conn
	priority    bool

	mediaSessionID string
}

func (l *Link) encodesAudio() bool {
	return l.role == callMedia || l.screenAudio
}

func (l *Link) Connected() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.phase == "connected"
}

func (l *Link) setPhase(phase, code string) { l.setEpoch(phase, code, nil) }

func (l *Link) setEpoch(phase, code string, roster Roster) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.screenAudio || phase != "connected" {
		l.enable(AudioGate{})
	} else {
		l.gate.Priority = false
		for i := range l.playback {
			l.playback[i].Priority = false
		}
	}
	if phase == "" {
		l.mediaSessionID = ""
		l.clips = nil
	}
	if l.phase != phase {
		l.phase = phase
		l.details = Details{Reset: true}
		if phase != "connected" {
			l.video.reset()
		}
	}
	l.changed = phase == "connected"
	l.privacyCode, l.roster = code, roster
	l.details.VerificationID = ""
	if code != "" {
		l.details.VerificationID = rand.Text()
	}
}

func (l *Link) setStep(step string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.step = step
}

func (l *Link) setClips(user string, enabled bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !enabled {
		delete(l.clips, user)
		return
	}
	if l.clips == nil {
		l.clips = make(map[string]struct{})
	}
	l.clips[user] = struct{}{}
}

func (l *Link) enable(gate AudioGate) {
	if l.gate.Send && !gate.Send {
		l.generation++
	}
	l.gate = gate
	if !gate.Send && l.count > 0 {
		clear(l.pending[:])
		l.count = 0
	}
	if !gate.Receive {
		l.playback = nil
	}
}

func (l *Link) Restrict(gate AudioGate) {
	l.mu.Lock()
	defer l.mu.Unlock()
	gate.Send = gate.Send && l.gate.Send
	gate.Receive = gate.Receive && l.gate.Receive
	gate.Priority = gate.Send && gate.Priority && l.gate.Priority
	l.enable(gate)
}

type Batch struct {
	Phase          string   `json:"phase"`
	Step           string   `json:"step,omitempty"`
	MediaSessionID string   `json:"mediaSessionId,omitempty"`
	Frames         []Audio  `json:"frames,omitempty"`
	Details        *Details `json:"details,omitempty"`
	ClipsEnabled   bool     `json:"clipsEnabled,omitempty"`
}

func (l *Link) Exchange(gate AudioGate, packets [][]byte) (Batch, error) {
	if len(packets) > maxBatch {
		return Batch{}, errors.New("too many voice frames")
	}
	for _, packet := range packets {
		if len(packet) == 0 || len(packet) > maxOpus {
			return Batch{}, errors.New("invalid voice frame size")
		}
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.phase == "" {
		return Batch{Phase: "connecting", Step: l.step}, nil
	}
	if l.phase != "connected" {
		return Batch{Phase: l.phase, Step: l.step}, nil
	}
	gate.Send = gate.Send && (l.role == callMedia || l.screenAudio && l.video.quality > 0)
	gate.Receive = gate.Receive && l.role != publishScreen
	gate.Priority = gate.Send && gate.Priority && l.guildCall
	l.enable(gate)
	if gate.Send && len(packets) > 0 {
		keep := min(l.count, maxBatch-len(packets))
		if keep < l.count {
			copy(l.pending[:], l.pending[l.count-keep:l.count])
		}
		l.count = keep + copy(l.pending[keep:], packets)
	}
	out := Batch{Phase: l.phase, MediaSessionID: l.mediaSessionID, Frames: l.playback, ClipsEnabled: len(l.clips) != 0}
	l.playback = nil
	if l.changed {
		out.Details = new(l.details)
		l.details.PingMS = nil
		l.details.Reset = false
		l.changed = false
	}
	return out, nil
}

func (l *Link) take() ([]byte, uint64, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.phase != "connected" || l.screenAudio && (!l.gate.Send || !l.video.camera) {
		l.enable(AudioGate{})
		return nil, 0, false
	}
	if l.count == 0 {
		return nil, l.generation, true
	}
	p := l.pending[0]
	l.count--
	copy(l.pending[:], l.pending[1:l.count+1])
	l.pending[l.count] = nil
	return p, l.generation, true
}

func (c *control) listen(packet []byte) {
	if len(packet) == 8 {
		c.pong(packet)
		return
	}
	if len(packet) > 8 && packet[1] >= 192 && packet[1] <= 223 {
		c.report(packet)
		return
	}
	if c.link.role == publishScreen {
		return
	}
	if len(packet) >= rtpHeader && (packet[1]&0x7f == vp9PT || packet[1]&0x7f == vp9RTX) {
		c.listenVideo(packet)
		return
	}
	ssrc, ts, frame, err := c.cipher.open(packet)
	if err != nil || len(frame) > len(c.scratch) {
		return
	}
	user := c.users[ssrc]
	if user == "" {
		return
	}
	if !c.stage {
		if !c.keys.State().Ready {
			return
		}
		n, err := c.keys.Decrypt(user, frame, c.scratch[:])
		if err != nil || n == 0 || n >= len(frame) {
			return
		}
		frame = c.scratch[:n]
	}
	if len(frame) > maxOpus {
		return
	}
	l := c.link
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.gate.Receive && len(l.playback) < maxPlayback {
		l.playback = append(l.playback, Audio{
			UserID: string(user), Timestamp: ts, Priority: c.priority[ssrc], Opus: append([]byte(nil), frame...),
		})
	}
}

func (c *control) setSpeaking(mode int) error {
	if c.speaking == mode {
		return nil
	}
	c.speaking = mode
	return c.send(5, map[string]any{"speaking": mode, "delay": 0, "ssrc": c.ssrc})
}

func (c *control) tick() error {
	c.timestamp += 960
	opus, generation, enabled := c.link.take()
	enabled = enabled && !c.alone
	speech := opus != nil
	if !enabled || !speech && c.tail == 0 {
		c.tail = 0
		return c.setSpeaking(0)
	}
	if !speech {
		c.tail--
		opus = []byte{0xf8, 0xff, 0xfe}
	}
	if !c.stage {
		n, err := c.keys.Encrypt(c.ssrc, opus, c.scratch[:])
		if err != nil || n <= len(opus) {
			return errors.New("voice frame encryption failed")
		}
		opus = c.scratch[:n]
	}
	for {
		mode := c.link.speaking(generation, speech)
		if mode == 0 {
			return nil
		}
		if mode == c.speaking {
			break
		}
		if err := c.setSpeaking(mode); err != nil {
			return err
		}
	}
	if speech {
		c.tail = 5
	}
	packet, err := c.cipher.seal(opus, c.timestamp)
	if err != nil {
		return err
	}
	_, err = c.udp.Write(packet)
	return err
}

func (l *Link) speaking(generation uint64, speech bool) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.generation != generation {
		return 0
	}
	if l.screenAudio {
		return speakingScreen
	}
	if speech && l.gate.Priority {
		return speakingVoice | speakingPriority
	}
	return speakingVoice
}
