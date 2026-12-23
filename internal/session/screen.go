package session

import (
	"context"
	"errors"
	"time"

	"github.com/Wailscord/app/internal/discord/etf"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/discord/voice"
	"github.com/Wailscord/app/sdk/snowflake"
)

type ScreenInput struct {
	Share     uint32              `json:"share"`
	Profile   voice.ScreenProfile `json:"profile,omitzero"`
	Paused    bool                `json:"paused"`
	Previews  bool                `json:"previews,omitempty"`
	Drawing   *voice.DrawingInput `json:"drawing,omitempty"`
	Thumbnail string              `json:"thumbnail,omitempty"`
	Frame     *voice.CameraFrame  `json:"frame,omitempty"`
	Audio     bool                `json:"audio,omitempty"`
	Packets   [][]byte            `json:"packets,omitempty"`
}

type ScreenUpdate struct {
	Phase          string              `json:"phase"`
	Quality        int                 `json:"quality"`
	ViewerIDs      []snowflake.ID      `json:"viewerIds,omitzero"`
	Reason         string              `json:"reason,omitempty"`
	Reconnecting   bool                `json:"reconnecting,omitempty"`
	RequestPreview bool                `json:"requestPreview,omitempty"`
	Details        *voice.Details      `json:"details,omitempty"`
	Drawing        *voice.DrawingBatch `json:"drawing,omitempty"`
}

func (v *voiceCall) canPublish(a state.VoiceAccess, sound bool, profile voice.ScreenProfile) bool {
	return v.joined && a.Joined && a.CanShare && (!sound || a.CanSpeak) &&
		a.ScreenPerks.Allows(profile.Resolution, profile.FPS) &&
		a.SessionID == v.session && a.MessageID == v.message && v.link != nil && v.link.Connected()
}

func (v *voiceCall) createScreen(ctx context.Context, a state.VoiceAccess, input ScreenInput) error {
	kind := "call"
	var guild, region any
	if v.guild != 0 {
		kind, guild = "guild", v.guild.String()
	}
	if a.Region != "" {
		region = a.Region
	}
	if err := v.send(ctx, gateway.OpStreamCreate, etf.Object{
		{Key: "type", Value: kind}, {Key: "guild_id", Value: guild},
		{Key: "channel_id", Value: v.channel.String()}, {Key: "preferred_region", Value: region},
	}); err != nil {
		return errStreamFailed
	}
	now := time.Now()
	v.publisher.active = &callStream{
		key: v.streamKey(v.account), started: now, last: now, ackBy: v.streamDeadline(now), screenAudio: input.Audio, profile: input.Profile,
	}
	if input.Previews && v.st.StreamPreviewsAllowed() {
		v.publisher.active.preview = &streamPreview{}
	}
	return nil
}

func (s *Session) ExchangeScreen(ctx context.Context, id string, input ScreenInput) (ScreenUpdate, error) {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	ended := ScreenUpdate{Phase: "ended"}
	v := s.call
	if v == nil || v.id != id || input.Share == 0 || input.Share < v.publisher.sequence {
		return ended, nil
	}
	a, ok := s.voiceAccessLocked(v)
	if !ok {
		return ended, nil
	}
	slot := &v.publisher
	if input.Share > slot.sequence {
		slot.sequence, slot.err = input.Share, nil
		if err := s.stopStreamLocked(v, slot, true); err != nil {
			return ended, err
		}
		if input.Paused || a.StreamGeneration != 0 || !input.Profile.Valid() || !v.canPublish(a, input.Audio, input.Profile) {
			return ended, nil
		}
		if err := v.createScreen(ctx, a, input); err != nil {
			return ended, err
		}
		return ScreenUpdate{Phase: "connecting"}, nil
	}
	w := s.awaitStreamLocked(v, slot)
	if w == nil {
		if errors.Is(slot.err, voice.ErrStreamCodec) {
			return ScreenUpdate{Phase: "unsupported"}, nil
		}
		ended.Reason = slot.reason
		return ended, slot.err
	}
	changed := input.Profile != (voice.ScreenProfile{}) && input.Profile != w.profile
	if input.Audio && !w.screenAudio || changed && (!input.Profile.Valid() || !v.canPublish(a, w.screenAudio, input.Profile)) {
		s.finishStreamLocked(v, slot, true, nil)
		return ended, nil
	}
	if changed {
		w.profile = input.Profile
	}
	w.last = time.Now()
	if w.paused != input.Paused {
		w.paused = input.Paused
		if w.paused {
			s.resetClipLocked(v)
		}
		if w.link != nil {
			w.link.ExchangeVideo(voice.VideoInput{})
		}
		if err := v.send(ctx, gateway.OpStreamSetPaused, etf.Object{
			{Key: "stream_key", Value: w.key}, {Key: "paused", Value: w.paused},
		}); err != nil {
			s.finishStreamLocked(v, slot, true, errStreamFailed)
			return ended, errStreamFailed
		}
		input.Frame, input.Packets, input.Thumbnail = nil, nil, ""
	}
	out, err := w.publish(input)
	if err != nil {
		s.finishStreamLocked(v, slot, true, err)
		return ended, err
	}
	if out.Phase == "connected" {
		w.reconnecting = false
		out.ViewerIDs = v.takeViewers(w, v.account)
	}
	out.Reconnecting = w.reconnecting
	out.Drawing = s.exchangeDrawingLocked(v, w, input.Drawing, out.Phase == "connected" && v.allowDrawing)
	s.exchangePreviewLocked(v, w, input, &out)
	return out, nil
}

func (w *callStream) publish(input ScreenInput) (ScreenUpdate, error) {
	if w.link == nil || w.generation == 0 {
		return ScreenUpdate{Phase: "connecting"}, nil
	}
	send := input.Audio && !w.paused
	if !send {
		input.Packets = nil
	}
	batch, err := w.link.Exchange(voice.AudioGate{Send: send}, input.Packets)
	if err != nil {
		return ScreenUpdate{}, err
	}
	out := ScreenUpdate{Phase: batch.Phase, Details: batch.Details}
	if w.paused || batch.Phase != "connected" {
		return out, nil
	}
	video := w.link.ExchangeVideo(voice.VideoInput{Camera: true, Frame: input.Frame, Profile: w.profile})
	if !video.Available {
		return ScreenUpdate{}, errStreamFailed
	}
	out.Quality = video.Quality
	return out, nil
}

func (s *Session) StopSharing(id string, share uint32) error {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	v := s.call
	if v == nil || v.id != id || share == 0 || share < v.publisher.sequence {
		return nil
	}
	v.publisher.sequence, v.publisher.err = share, nil
	return s.stopStreamLocked(v, &v.publisher, true)
}
