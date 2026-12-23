package session

import (
	"time"

	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/discord/voice"
	"github.com/Wailscord/app/internal/discord/voice/drawing"
)

func (v *voiceCall) drawingAvailable(a state.VoiceAccess) bool {
	return a.DrawingAssigned && (a.DrawingInfra || v.drawingEndpoint) && v.stageID == 0 && v.guild != 0 &&
		a.Joined && a.GuildID == v.guild && a.SessionID == v.session && v.link != nil && v.link.Connected()
}

func (s *Session) drawingLogin(v *voiceCall) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.st == v.st && s.loginGeneration == v.loginGeneration
}

func (v *voiceCall) releaseDrawings() {
	if w := v.publisher.active; w != nil {
		w.closeDrawing()
	}
	for _, slot := range v.viewers.open {
		slot.active.closeDrawing()
	}
}

func (w *callStream) closeDrawing() {
	if w.drawing != nil {
		w.drawing.Close()
		w.drawing = nil
	}
}

func (v *voiceCall) drawingCurrent(w *callStream) bool {
	if w.link == nil || !w.link.Connected() || w.paused || w.reconnecting || w.generation == 0 ||
		time.Since(w.last) > time.Second || time.Since(v.last) > time.Second || v.ctx.Err() != nil {
		return false
	}
	if w.owner == 0 {
		a, ok := v.st.VoiceAccess(v.account, v.channel)
		return ok && v.allowDrawing && a.CanShare && a.StreamGeneration == w.generation && v.drawingAvailable(a)
	}
	a, generation := v.st.StreamAccess(v.account, v.channel, w.owner, w.session)
	return generation == w.generation && len(w.sinks) > 0 && v.drawingAvailable(a)
}

func (s *Session) subscribeDrawing(v *voiceCall, w *callStream) *voice.DrawingStream {
	owner := w.owner
	if owner == 0 {
		owner = v.account
	}
	key := drawing.Key{Guild: v.guild, Channel: v.channel, Owner: owner}
	return v.link.Drawings().Subscribe(key, func() bool {
		s.voiceMu.Lock()
		defer s.voiceMu.Unlock()
		return s.ready.Load() && s.call == v && w.drawing != nil && s.drawingLogin(v) && v.drawingCurrent(w)
	})
}

func (s *Session) exchangeDrawingLocked(v *voiceCall, w *callStream, input *voice.DrawingInput, visible bool) *voice.DrawingBatch {
	if input == nil || !visible || !s.drawingLogin(v) || !v.drawingCurrent(w) {
		w.closeDrawing()
		return nil
	}
	if w.drawing == nil {
		w.drawing = s.subscribeDrawing(v, w)
	}
	if w.drawing == nil {
		return &voice.DrawingBatch{Status: "blocked"}
	}
	out := w.drawing.Exchange(input)
	if out == nil {
		w.closeDrawing()
		return &voice.DrawingBatch{Status: "blocked"}
	}
	kept := out.Events[:0]
	for _, event := range out.Events {
		session := w.drawers[event.SenderID]
		if event.SenderID == w.owner {
			session = w.session
		}
		if v.st.DrawingPeer(v.guild, v.channel, event.SenderID, session) {
			kept = append(kept, event)
		}
	}
	out.Events = kept
	return out
}
