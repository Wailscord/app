package voice

import (
	"encoding/binary"
	"errors"
	"maps"
	"slices"
	"strconv"

	"github.com/disgoorg/godave"
)

type CameraFrame struct {
	Data      []byte `json:"data"`
	Timestamp uint32 `json:"timestamp"`
	Key       bool   `json:"key"`
}

type VideoSink struct {
	ID     uint32 `json:"id"`
	Pixels int    `json:"pixels"`
}

type VideoInput struct {
	Camera       bool                 `json:"camera"`
	AllowDrawing bool                 `json:"allowDrawing,omitempty"`
	Frame        *CameraFrame         `json:"frame,omitempty"`
	Sinks        map[string]VideoSink `json:"sinks,omitempty"`
	Profile      ScreenProfile        `json:"-"`
}

type StreamSource struct {
	Height int `json:"height"`
	FPS    int `json:"fps"`
}

type receivedFrame struct {
	CameraFrame
	UserID string `json:"userId"`
	SinkID uint32 `json:"sinkId"`
}

type VideoBatch struct {
	Available bool            `json:"available"`
	Quality   int             `json:"quality"`
	Frames    []receivedFrame `json:"frames,omitempty"`
	Source    *StreamSource   `json:"source,omitempty"`
}

type videoBuffer struct {
	ready, camera, blocked bool
	lost                   bool
	quality                int
	generation             uint64
	pending                *CameraFrame
	wake                   chan struct{}
	sinks                  map[string]VideoSink
	dirty                  bool
	playback               []receivedFrame
	bytes                  int
	profile                ScreenProfile
	source                 *StreamSource
}

func (v *videoBuffer) stopCamera() {
	if v.camera {
		v.generation++
		v.camera = false
		v.pending = nil
	}
}

func (v *videoBuffer) reset() {
	v.blocked = v.blocked || v.camera
	v.stopCamera()
	v.playback, v.bytes = nil, 0
	v.dirty = v.dirty || len(v.sinks) > 0
	v.sinks = nil
}

func (v *videoBuffer) queueFrame(frame *CameraFrame) {
	if frame == nil || v.quality == 0 || len(frame.Data) == 0 || len(frame.Data) > maxVideoFrame {
		return
	}
	if v.pending != nil && !frame.Key {
		v.lost = true
		return
	}
	v.pending, v.lost = frame, false
	if v.profile.FPS == 60 {
		select {
		case v.wake <- struct{}{}:
		default:
		}
	}
}

func (l *Link) ExchangeVideo(input VideoInput) VideoBatch {
	l.mu.Lock()
	defer l.mu.Unlock()
	v := &l.video
	if l.phase != "connected" {
		v.reset()
		return VideoBatch{}
	}
	if !input.Camera || l.role == publishScreen {
		v.blocked = false
	}
	available := v.ready && !v.blocked
	if !input.Camera || !available {
		if l.screenAudio {
			l.enable(AudioGate{})
		}
		v.stopCamera()
	} else {
		v.camera = true
		v.queueFrame(input.Frame)
	}
	if l.role == publishScreen {
		if input.Profile != (ScreenProfile{}) {
			v.profile = input.Profile
		}
		return VideoBatch{Available: available, Quality: v.quality}
	}
	if !maps.Equal(v.sinks, input.Sinks) {
		v.sinks, v.dirty = input.Sinks, true
		v.playback = slices.DeleteFunc(v.playback, func(frame receivedFrame) bool {
			return v.sinks[frame.UserID].ID != frame.SinkID
		})
	}
	out := VideoBatch{Available: available, Quality: v.quality, Frames: v.playback, Source: v.source}
	v.playback, v.bytes, v.source = nil, 0, nil
	return out
}

type inboundCamera struct {
	user   godave.UserID
	stream videoStream
	sink   VideoSink
	recv   videoReceiver
	loss   lossMeter
}

type videoControl struct {
	local       videoStream
	profile     ScreenProfile
	remote      map[godave.UserID]*inboundCamera
	bySSRC      map[uint32]*inboundCamera
	updateSinks bool
	announced   bool
	active      bool
	needsKey    bool
	generation  uint64
	sender      videoSender
	scratch     []byte
}

func (c *control) listenVideo(packet []byte) {
	if !c.stage && !c.hasEpoch {
		return
	}
	id := binary.BigEndian.Uint32(packet[8:])
	peer := c.video.bySSRC[id]
	if peer == nil || peer.sink.ID == 0 || !peer.stream.Active || (packet[1]&0x7f == vp9RTX) != (id == peer.stream.RTX) {
		return
	}
	_, seq, ts, payload, err := c.cipher.openVideo(packet)
	if err != nil {
		return
	}
	if id == peer.stream.SSRC {
		peer.loss.add(seq)
	}
	wire, key := peer.recv.push(seq, ts, payload)
	if len(wire) == 0 {
		return
	}
	l := c.link
	l.mu.Lock()
	v := &l.video
	user := string(peer.user)
	accept := l.phase == "connected" && v.sinks[user].ID == peer.sink.ID && len(v.playback) < 32 && v.bytes+len(wire) <= 2<<20
	l.mu.Unlock()
	if !accept {
		peer.recv = videoReceiver{}
		return
	}
	var data []byte
	if c.stage {
		if len(wire) > maxVideoFrame {
			peer.recv = videoReceiver{}
			return
		}
		data = slices.Clone(wire)
	} else {
		data = make([]byte, len(wire))
		n, err := c.keys.Decrypt(peer.user, wire, data)
		if err != nil || n <= 0 || n >= len(wire) || n > maxVideoFrame {
			peer.recv = videoReceiver{}
			return
		}
		data = data[:n]
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.phase == "connected" && v.sinks[user].ID == peer.sink.ID {
		v.bytes += len(data)
		v.playback = append(v.playback, receivedFrame{CameraFrame{data, ts, key}, user, peer.sink.ID})
	}
}

func (c *control) videoTick() error {
	l := c.link
	l.mu.Lock()
	v := &l.video
	enabled := v.camera || l.role == publishScreen
	active := (c.stage || c.hasEpoch) && v.camera && v.quality > 0
	frame, generation, lost, profile := v.pending, v.generation, v.lost, v.profile
	v.pending, v.lost = nil, false
	dirty, sinks := v.dirty, v.sinks
	v.dirty = false
	l.mu.Unlock()
	if generation != c.video.generation {
		c.video.generation, c.video.needsKey = generation, true
	}
	changed := profile != c.video.profile
	c.video.profile = profile
	if changed || enabled != c.video.announced || active != c.video.active {
		if err := c.announceVideo(enabled, active); err != nil {
			return err
		}
	}
	if dirty || c.video.updateSinks {
		if err := c.sendSinks(sinks); err != nil {
			return err
		}
	}
	if !active || frame == nil || c.video.needsKey && !frame.Key {
		return nil
	}
	ssrc := c.video.local.SSRC
	wire := frame.Data
	if !c.stage {
		size := c.keys.MaxEncryptedFrameSize(len(wire))
		c.video.scratch = slices.Grow(c.video.scratch[:0], size)[:size]
		n, err := c.keys.Encrypt(ssrc, wire, c.video.scratch)
		if err != nil || n <= len(wire) {
			return errors.New("video frame encryption failed")
		}
		wire = c.video.scratch[:n]
	}
	c.video.needsKey = lost
	return c.video.sender.send(c.cipher, ssrc, frame.Timestamp, frame.Key, wire, func(packet []byte) error {
		l.mu.Lock()
		current := v.generation == generation
		l.mu.Unlock()
		if !current {
			return nil
		}
		_, err := c.udp.Write(packet)
		return err
	})
}

func cameraWant(feeds int) int {
	for i, limit := range [...]int{1, 2, 3, 4, 6, 9, 11, 16} {
		if feeds <= limit {
			return 100 - 10*i
		}
	}
	return 20
}

func (c *control) sendSinks(sinks map[string]VideoSink) error {
	c.video.updateSinks = false
	if c.streamOwner != "" && len(c.video.remote) == 0 {
		return nil
	}
	wants := make(map[string]any)
	var pixels map[string]int
	if c.streamOwner == "" {
		pixels = make(map[string]int)
		wants["any"], wants["pixelCounts"] = 0, pixels
	}
	for user, peer := range c.video.remote {
		sink := sinks[string(user)]
		if peer.sink.ID != sink.ID {
			peer.recv = videoReceiver{}
		}
		peer.sink = sink
		if sink.ID == 0 && c.streamOwner == "" {
			continue
		}
		key := strconv.FormatUint(uint64(peer.stream.SSRC), 10)
		if sink.ID == 0 {
			wants[key] = 0
			continue
		}
		if pixels == nil {
			pixels = make(map[string]int)
			wants["pixelCounts"] = pixels
		}
		pixels[key] = sink.Pixels
	}
	level := cameraWant(len(pixels))
	for key := range pixels {
		wants[key] = level
	}
	return c.send(15, wants)
}
