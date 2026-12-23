package voice

import (
	"encoding/json"
	"slices"
	"strconv"
	"strings"

	"github.com/disgoorg/godave"
)

type ScreenProfile struct {
	Resolution int `json:"resolution"`
	FPS        int `json:"fps"`
	Width      int `json:"width"`
	Height     int `json:"height"`
}

func (p ScreenProfile) Valid() bool {
	switch p.FPS {
	case 5:
		if p.Resolution != 0 {
			return false
		}
	case 15, 30, 60:
	default:
		return false
	}
	switch p.Resolution {
	case 0:
		return p.Width >= 2 && p.Height >= 2 && p.Width%2 == 0 && p.Height%2 == 0 &&
			max(p.Width, p.Height) <= 3840 && min(p.Width, p.Height) <= 2160
	case 720, 1080, 1440:
		return p.Height == p.Resolution && p.Width == p.Resolution*16/9
	default:
		return false
	}
}

func (p ScreenProfile) bitrate() int {
	pixels := p.Width * p.Height
	var rate int
	switch {
	case pixels <= 1280*720:
		rate = 2_500_000
	case pixels <= 1920*1080:
		rate = 4_000_000
	case pixels <= 2560*1440:
		rate = 6_000_000
	default:
		rate = 8_000_000
	}
	if p.FPS == 60 {
		rate += rate / 2
	}
	return rate
}

type videoStream struct {
	Type    string `json:"type"`
	RID     string `json:"rid"`
	Quality int    `json:"quality"`
	SSRC    uint32 `json:"ssrc"`
	RTX     uint32 `json:"rtx_ssrc"`
	Active  bool   `json:"active"`
}

type remoteStream struct {
	videoStream
	Enabled    *bool   `json:"active"`
	FPS        float64 `json:"max_framerate"`
	Resolution struct {
		Type   string  `json:"type"`
		Height float64 `json:"height"`
	} `json:"max_resolution"`
}

func (s *remoteStream) source() *StreamSource {
	source := &StreamSource{FPS: int(s.FPS)}
	if s.Resolution.Type != "source" {
		source.Height = int(s.Resolution.Height)
		if source.Height <= 0 {
			return nil
		}
	}
	if source.FPS <= 0 {
		return nil
	}
	return source
}

func (s *videoStream) valid(audio uint32, screen bool) bool {
	if screen && s.Type != "screen" || !screen && s.Type != "video" && s.Type != "" {
		return false
	}
	if s.RTX == 0 {
		s.RTX = s.SSRC + 1
	}
	return s.SSRC != 0 && s.RTX != 0 &&
		s.SSRC != s.RTX && s.SSRC != audio && s.RTX != audio
}

func (c *control) codecs(streams []videoStream) []map[string]any {
	role := c.link.role
	if role != watchStream {
		for _, stream := range streams {
			if stream.RID == "100" && stream.valid(c.ssrc, role == publishScreen) {
				if stream.Type == "" {
					stream.Type = "video"
				}
				stream.Quality = 100
				c.video.local = stream
				break
			}
		}
	}
	return []map[string]any{
		{"name": "opus", "type": "audio", "priority": 1000, "payload_type": opusPT, "encode": c.link.encodesAudio(), "decode": role != publishScreen},
		{"name": "VP9", "type": "video", "priority": 1000, "payload_type": vp9PT,
			"rtx_payload_type": vp9RTX, "encode": c.video.local.SSRC != 0, "decode": role != publishScreen},
	}
}

func (c *control) selectMedia(audio string, video, mediaSessionID *string) error {
	if c.link.role != callMedia {
		if audio != "" && !strings.EqualFold(audio, "opus") || video != nil && !strings.EqualFold(*video, "VP9") {
			return ErrStreamCodec
		}
	} else if audio != "" && audio != "opus" {
		return errProtocol
	}
	if video == nil && mediaSessionID == nil {
		return nil
	}
	l := c.link
	l.mu.Lock()
	defer l.mu.Unlock()
	if mediaSessionID != nil && l.guildCall && !c.stage {
		l.mediaSessionID = *mediaSessionID
	}
	if video == nil {
		return nil
	}
	v := &l.video
	v.ready = c.video.local.SSRC != 0 && strings.EqualFold(*video, "VP9")
	if !v.ready && v.camera {
		v.stopCamera()
		v.blocked = true
	}
	return nil
}

func (c *control) updateVideo(op int, data json.RawMessage) error {
	if op == 14 {
		var update struct {
			Audio          string  `json:"audio_codec"`
			Video          *string `json:"video_codec"`
			MediaSessionID *string `json:"media_session_id"`
		}
		if json.Unmarshal(data, &update) != nil {
			return errProtocol
		}
		return c.selectMedia(update.Audio, update.Video, update.MediaSessionID)
	}
	if c.streamOwner != "" {
		return nil
	}
	var wants map[string]json.RawMessage
	if json.Unmarshal(data, &wants) != nil {
		return errProtocol
	}
	value := wants[strconv.FormatUint(uint64(c.video.local.SSRC), 10)]
	if value == nil {
		value = wants["any"]
	}
	if value == nil {
		return nil
	}
	var quality int
	if json.Unmarshal(value, &quality) != nil || quality < 0 || quality > 100 {
		return errProtocol
	}
	c.link.mu.Lock()
	defer c.link.mu.Unlock()
	v := &c.link.video
	v.quality = quality
	if quality == 0 {
		if c.link.screenAudio {
			c.link.enable(AudioGate{})
		}
		v.pending = nil
		c.video.needsKey = true
	}
	return nil
}

func (c *control) announceVideo(enabled, active bool) error {
	var primary, rtx uint32
	streams := []any{}
	if enabled {
		local := c.video.local
		primary, rtx = local.SSRC, local.RTX
		width, height, fps, bitrate := 1280, 720, 30, 2_500_000
		if c.link.role == publishScreen {
			p := c.video.profile
			width, height, fps, bitrate = p.Width, p.Height, p.FPS, p.bitrate()
		}
		streams = append(streams, map[string]any{
			"type": local.Type, "rid": local.RID, "quality": local.Quality, "active": active,
			"ssrc": primary, "rtx_ssrc": rtx, "max_bitrate": bitrate, "max_framerate": fps,
			"max_resolution": map[string]any{"type": "fixed", "width": width, "height": height},
		})
	}
	c.video.announced, c.video.active, c.video.needsKey = enabled, active, true
	return c.send(12, map[string]any{"audio_ssrc": c.ssrc, "video_ssrc": primary, "rtx_ssrc": rtx, "streams": streams})
}

func (c *control) streamParticipant(user godave.UserID, audio uint32, streams []remoteStream) {
	if user != c.streamOwner {
		claimed := func(id uint32) bool { return c.users[id] != "" || c.video.bySSRC[id] != nil }
		if !claimed(audio) && !slices.ContainsFunc(streams, func(s remoteStream) bool {
			return claimed(s.SSRC) || claimed(s.RTX)
		}) {
			return
		}
		audio, streams = 0, nil
	}
	c.remoteVideo(c.streamOwner, audio, streams)
	if peer := c.video.remote[c.streamOwner]; peer == nil {
		audio = 0
	} else if i := slices.IndexFunc(streams, func(s remoteStream) bool { return s.SSRC == peer.stream.SSRC }); i >= 0 {
		c.link.mu.Lock()
		c.link.video.source = streams[i].source()
		c.link.mu.Unlock()
	}
	if c.users[audio] != "" || audio == 0 && len(c.users) == 0 {
		return
	}
	clear(c.users)
	if audio != 0 {
		c.users[audio] = c.streamOwner
	}
	c.link.mu.Lock()
	c.link.playback = nil
	c.link.mu.Unlock()
}

func (c *control) remoteVideo(user godave.UserID, audio uint32, streams []remoteStream) {
	var selected videoStream
	screen := c.streamOwner != ""
	for _, offer := range streams {
		stream := offer.videoStream
		if !stream.valid(audio, screen) {
			continue
		}
		stream.Active = screen
		if offer.Enabled != nil {
			stream.Active = *offer.Enabled
		}
		if screen {
			if stream.Active {
				selected = stream
				break
			}
			continue
		}
		if selected.SSRC == 0 || stream.Active && !selected.Active || stream.Active == selected.Active && stream.Quality > selected.Quality {
			selected = stream
		}
	}
	v := &c.video
	if old := v.remote[user]; old != nil {
		if old.stream == selected {
			return
		}
		c.removeCamera(old)
	}
	if selected.SSRC == 0 {
		return
	}
	if v.remote == nil {
		v.remote = make(map[godave.UserID]*inboundCamera)
		v.bySSRC = make(map[uint32]*inboundCamera)
	}
	for _, id := range [...]uint32{selected.SSRC, selected.RTX} {
		if previous := v.bySSRC[id]; previous != nil {
			c.removeCamera(previous)
		}
	}
	peer := &inboundCamera{user: user, stream: selected}
	v.remote[user], v.bySSRC[selected.SSRC], v.bySSRC[selected.RTX] = peer, peer, peer
	v.updateSinks = true
}

func (c *control) removeCamera(peer *inboundCamera) {
	v := &c.video
	delete(v.remote, peer.user)
	delete(v.bySSRC, peer.stream.SSRC)
	delete(v.bySSRC, peer.stream.RTX)
	v.updateSinks = true
	c.link.mu.Lock()
	defer c.link.mu.Unlock()
	buffer := &c.link.video
	buffer.playback = slices.DeleteFunc(buffer.playback, func(frame receivedFrame) bool {
		if frame.UserID != string(peer.user) {
			return false
		}
		buffer.bytes -= len(frame.Data)
		return true
	})
}
