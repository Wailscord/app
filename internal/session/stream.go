package session

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/Wailscord/app/internal/discord/etf"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/voice"
	"github.com/Wailscord/app/sdk/snowflake"
)

var errStreamFailed = errors.New("could not connect to stream")

type StreamInput struct {
	Watch     uint32              `json:"watch"`
	OwnerID   snowflake.ID        `json:"ownerId"`
	SessionID string              `json:"sessionId"`
	Sink      voice.VideoSink     `json:"sink"`
	Audio     bool                `json:"audio"`
	Drawing   *voice.DrawingInput `json:"drawing,omitempty"`
}

type StreamUpdate struct {
	Phase        string              `json:"phase"`
	Paused       bool                `json:"paused,omitempty"`
	Frames       []voice.Audio       `json:"frames,omitempty"`
	Video        *voice.VideoBatch   `json:"video,omitempty"`
	ViewerIDs    []snowflake.ID      `json:"viewerIds,omitzero"`
	Reason       string              `json:"reason,omitempty"`
	Reconnecting bool                `json:"reconnecting,omitempty"`
	Drawing      *voice.DrawingBatch `json:"drawing,omitempty"`
	Details      *voice.Details      `json:"details,omitempty"`
}

type streamSlot struct {
	active   *callStream
	sequence uint32
	owner    snowflake.ID
	err      error
	reason   string
}

type streamWatches struct {
	open   map[uint32]*streamSlot
	recent [64]*streamSlot
	latest uint32
}

func (w *streamWatches) admit(id uint32) (*streamSlot, bool) {
	if slot := w.open[id]; slot != nil {
		return slot, false
	}
	const size = uint32(len(w.recent))
	if id == 0 || id < w.latest && w.latest-id >= size {
		return nil, false
	}
	index := id % size
	if slot := w.recent[index]; slot != nil && slot.sequence == id {
		return slot, false
	}
	w.latest = max(w.latest, id)
	slot := &streamSlot{sequence: id}
	w.recent[index] = slot
	return slot, true
}

type callStream struct {
	key, session   string
	owner          snowflake.ID
	generation     uint64
	started, last  time.Time
	ackBy          time.Time
	reconnecting   bool
	serverID, room snowflake.ID
	server         *voiceServer
	paused         bool
	screenAudio    bool
	preview        *streamPreview
	profile        voice.ScreenProfile
	link           voiceMedia
	cancel         context.CancelFunc
	sinks          map[string]voice.VideoSink
	pendingViewers []snowflake.ID
	drawers        map[snowflake.ID]string
	drawing        *voice.DrawingStream
}

func (v *voiceCall) streamDeadline(now time.Time) time.Time {
	if v.stageID != 0 {
		return now.Add(12 * time.Second)
	}
	return now.Add(5 * time.Second)
}

func (v *voiceCall) streamKey(owner snowflake.ID) string {
	if v.guild == 0 {
		return "call:" + v.channel.String() + ":" + owner.String()
	}
	return "guild:" + v.guild.String() + ":" + v.channel.String() + ":" + owner.String()
}

func (v *voiceCall) streamAccess(owner snowflake.ID, session string) (generation uint64, audio bool) {
	if !v.joined || v.ctx.Err() != nil || v.link == nil || !v.link.Connected() {
		return 0, false
	}
	a, generation := v.st.StreamAccess(v.account, v.channel, owner, session)
	if a.SessionID != v.session || a.GuildID != v.guild || a.StageID != v.stageID || a.MessageID != v.message {
		return 0, false
	}
	return generation, a.CanHear && !v.deafened
}

func (s *Session) ExchangeStream(ctx context.Context, id string, input StreamInput) (StreamUpdate, error) {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	ended := StreamUpdate{Phase: "ended"}
	v := s.call
	if v == nil || v.id != id || !s.ready.Load() {
		return ended, nil
	}
	slot, fresh := v.viewers.admit(input.Watch)
	if slot == nil || slot.owner != 0 && slot.owner != input.OwnerID {
		return ended, nil
	}
	if fresh {
		generation, _ := v.streamAccess(input.OwnerID, input.SessionID)
		if generation == 0 {
			return ended, nil
		}
		for _, other := range v.viewers.recent {
			if other != nil && other.owner == input.OwnerID && other.sequence > input.Watch {
				return ended, nil
			}
		}
		slot.owner = input.OwnerID
		for _, other := range v.viewers.open {
			if other.owner == slot.owner {
				if err := s.stopStreamLocked(v, other, true); err != nil {
					return ended, err
				}
				break
			}
		}
		key := v.streamKey(input.OwnerID)
		if err := v.send(ctx, gateway.OpStreamWatch, etf.Object{{Key: "stream_key", Value: key}}); err != nil {
			return ended, errStreamFailed
		}
		now := time.Now()
		slot.active = &callStream{key: key, owner: input.OwnerID, session: input.SessionID, generation: generation,
			started: now, last: now, ackBy: v.streamDeadline(now)}
		if v.viewers.open == nil {
			v.viewers.open = make(map[uint32]*streamSlot)
		}
		v.viewers.open[input.Watch] = slot
		return StreamUpdate{Phase: "connecting"}, nil
	}
	w := s.awaitStreamLocked(v, slot)
	if w == nil {
		if errors.Is(slot.err, voice.ErrStreamCodec) {
			return StreamUpdate{Phase: "unsupported"}, nil
		}
		ended.Reason = slot.reason
		return ended, slot.err
	}
	if w.owner != input.OwnerID || w.session != input.SessionID {
		return ended, nil
	}
	generation, audio := v.streamAccess(w.owner, w.session)
	if generation != w.generation {
		return ended, s.stopStreamLocked(v, slot, true)
	}
	w.last = time.Now()
	out, err := w.playback(input.Sink, input.Audio && audio)
	if err == nil && out.Phase == "connected" {
		w.reconnecting = false
		out.ViewerIDs = v.takeViewers(w, w.owner)
	}
	out.Reconnecting = w.reconnecting
	out.Drawing = s.exchangeDrawingLocked(v, w, input.Drawing, err == nil && out.Phase == "connected" && len(w.sinks) > 0)
	return out, err
}

func (w *callStream) playback(sink voice.VideoSink, audio bool) (StreamUpdate, error) {
	out := StreamUpdate{Phase: "connecting", Paused: w.paused}
	if w.link == nil {
		return out, nil
	}
	batch, err := w.link.Exchange(voice.AudioGate{Receive: audio && !w.paused}, nil)
	if err != nil {
		return StreamUpdate{}, err
	}
	out.Phase, out.Details = batch.Phase, batch.Details
	if w.paused || batch.Phase != "connected" {
		return out, nil
	}
	out.Frames = batch.Frames
	if sink.ID == 0 || sink.Pixels <= 0 {
		w.sinks = nil
	} else if w.sinks == nil || w.sinks[w.owner.String()] != sink {
		w.sinks = map[string]voice.VideoSink{w.owner.String(): sink}
	}
	video := w.link.ExchangeVideo(voice.VideoInput{Sinks: w.sinks})
	if len(video.Frames) != 0 || video.Source != nil {
		out.Video = &video
	}
	return out, nil
}

func (s *Session) StopWatching(id string, watch uint32) error {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	v := s.call
	if v == nil || v.id != id {
		return nil
	}
	slot, _ := v.viewers.admit(watch)
	if slot == nil {
		return nil
	}
	slot.err = nil
	return s.stopStreamLocked(v, slot, true)
}

func (w *callStream) closeMedia() {
	w.closeDrawing()
	w.preview.suspend()
	w.server = nil
	if w.link != nil {
		w.cancel()
		w.link.Restrict(voice.AudioGate{})
		w.link.ExchangeVideo(voice.VideoInput{})
		w.link, w.cancel = nil, nil
	}
}

func (s *Session) stopStreamLocked(v *voiceCall, slot *streamSlot, notify bool) error {
	slot.reason = ""
	w := slot.active
	if w == nil {
		return nil
	}
	slot.active = nil
	if slot == &v.publisher {
		s.resetClipLocked(v)
	} else {
		delete(v.viewers.open, slot.sequence)
	}
	w.closeMedia()
	if notify && s.ready.Load() && v.ctx.Err() == nil {
		return v.send(v.ctx, gateway.OpStreamDelete, etf.Object{{Key: "stream_key", Value: w.key}})
	}
	return nil
}

func (s *Session) closeStreamsLocked(v *voiceCall, notify bool) {
	s.finishStreamLocked(v, &v.publisher, notify, nil)
	for _, slot := range v.viewers.open {
		s.finishStreamLocked(v, slot, notify, nil)
	}
}

func (s *Session) finishStreamLocked(v *voiceCall, slot *streamSlot, notify bool, cause error) {
	if err := s.stopStreamLocked(v, slot, notify); err != nil {
		s.log.Warn("could not release stream", "err", err)
	}
	slot.err = cause
}

func (s *Session) awaitStreamLocked(v *voiceCall, slot *streamSlot) *callStream {
	w := slot.active
	if w != nil && !w.ackBy.IsZero() && !time.Now().Before(w.ackBy) {
		s.finishStreamLocked(v, slot, true, nil)
		slot.reason = "failed"
		return nil
	}
	return w
}

type streamEvent struct {
	Key         string       `json:"stream_key"`
	ServerID    snowflake.ID `json:"rtc_server_id"`
	Room        snowflake.ID `json:"rtc_channel_id"`
	Paused      *bool        `json:"paused"`
	Unavailable bool         `json:"unavailable"`
}

func (v *voiceCall) takeViewers(w *callStream, owner snowflake.ID) []snowflake.ID {
	ids := w.pendingViewers
	if ids == nil {
		return nil
	}
	w.pendingViewers = nil
	ids = v.st.StreamViewers(v.account, v.channel, owner, ids)
	if v.guild != 0 && v.stageID == 0 {
		w.drawers = v.st.DrawingPeers(v.guild, v.channel, ids)
	}
	return ids
}

func (s *Session) streamDeletedLocked(v *voiceCall, slot *streamSlot, unavailable bool, raw []byte) {
	var code string
	if len(raw) != 0 && json.Unmarshal(raw, &code) != nil {
		unavailable = false
	}
	reason := "closed"
	switch code {
	case "stream_full":
		reason = "full"
	case "unauthorized":
		reason = "failed"
	case "safety_guild_rate_limited":
		reason = "limited"
	case "":
		if unavailable {
			w := slot.active
			if !w.reconnecting {
				w.started = time.Now()
			}
			if slot == &v.publisher {
				s.resetClipLocked(v)
			} else {
				w.paused = false
			}
			w.closeMedia()
			w.serverID, w.room = 0, 0
			w.pendingViewers = []snowflake.ID{}
			w.ackBy, w.reconnecting = time.Time{}, true
			return
		}
	}
	s.finishStreamLocked(v, slot, false, nil)
	slot.reason = reason
}

func (w *callStream) replaceViewers(raw []byte) {
	if len(raw) == 0 {
		return
	}
	var ids []snowflake.ID
	if json.Unmarshal(raw, &ids) != nil || ids == nil {
		ids = []snowflake.ID{}
	}
	w.pendingViewers = ids
}

func (s *Session) restrictViewersLocked(v *voiceCall) {
	for _, slot := range v.viewers.open {
		w := slot.active
		generation, audio := v.streamAccess(w.owner, w.session)
		if generation != w.generation {
			s.finishStreamLocked(v, slot, true, nil)
		} else if !audio && w.link != nil {
			w.link.Restrict(voice.AudioGate{})
		}
	}
}

func (s *Session) streamDispatchLocked(v *voiceCall, d gateway.Dispatch, server *voiceServer, stream streamFields) {
	s.restrictViewersLocked(v)
	switch d.Type {
	case "STREAM_CREATE", "STREAM_UPDATE", "STREAM_SERVER_UPDATE", "STREAM_DELETE":
	default:
		return
	}
	var event streamEvent
	if json.Unmarshal(d.Data, &event) != nil {
		return
	}
	slot := &v.publisher
	for _, viewer := range v.viewers.open {
		if viewer.active.key == event.Key {
			slot = viewer
			break
		}
	}
	w := slot.active
	if w == nil || event.Key != w.key {
		return
	}
	if d.Type != "STREAM_DELETE" && s.awaitStreamLocked(v, slot) == nil {
		return
	}
	switch d.Type {
	case "STREAM_DELETE":
		s.streamDeletedLocked(v, slot, event.Unavailable, stream.Reason)
		return
	case "STREAM_SERVER_UPDATE":
		if slot == &v.publisher {
			s.resetClipLocked(v)
		}
		w.closeMedia()
		w.started = time.Now()
		if server.Endpoint != "" && server.Token != "" {
			w.server = server
		}
	case "STREAM_UPDATE":
		w.ackBy = time.Time{}
		if w.serverID != 0 {
			w.replaceViewers(stream.Viewers)
		}
	case "STREAM_CREATE":
		w.ackBy = time.Time{}
		if event.ServerID == 0 || event.Room == 0 && event.ServerID == 1 {
			s.finishStreamLocked(v, slot, true, errStreamFailed)
			return
		}
		if event.Room == 0 {
			event.Room = event.ServerID - 1
		}
		if w.serverID != 0 && (event.ServerID != w.serverID || event.Room != w.room) {
			if slot == &v.publisher {
				s.resetClipLocked(v)
			}
			w.closeMedia()
			w.started = time.Now()
			w.pendingViewers = []snowflake.ID{}
		}
		w.serverID, w.room = event.ServerID, event.Room
		w.replaceViewers(stream.Viewers)
	}
	if event.Paused != nil && slot != &v.publisher {
		w.paused = *event.Paused
		if w.paused {
			w.closeDrawing()
		}
		if w.paused && w.link != nil {
			w.link.Restrict(voice.AudioGate{})
			w.link.ExchangeVideo(voice.VideoInput{})
		}
	}
	if w.serverID != 0 && w.server != nil {
		s.openStreamLocked(v, slot)
	}
}

func (s *Session) openStreamLocked(v *voiceCall, slot *streamSlot) {
	w := slot.active
	server := w.server
	w.server = nil
	auth := voice.Credentials{
		ServerID: w.serverID, ChannelID: w.room, UserID: v.account, SessionID: v.session,
		Token: server.Token, Stage: v.stageID != 0, StreamOwner: w.owner, Publishing: slot == &v.publisher,
		ScreenAudio: w.screenAudio, ScreenProfile: w.profile, SigningKey: s.voiceKeys[v.account],
	}
	link := &voice.Link{}
	link.SetPriority(s.voicePriority)
	ctx, cancel := context.WithCancel(v.ctx)
	w.link, w.cancel = link, cancel
	go func() {
		err := link.Run(ctx, s.http, server.Endpoint, auth)
		s.voiceMu.Lock()
		defer s.voiceMu.Unlock()
		if s.call != v || slot.active != w || w.link != link {
			return
		}
		if !errors.Is(err, voice.ErrStreamCodec) {
			err = errStreamFailed
		}
		s.finishStreamLocked(v, slot, true, err)
	}()
}
