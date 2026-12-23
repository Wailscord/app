package session

import (
	"context"
	"time"
)

type streamPreview struct {
	next      time.Time
	requested bool
	cancel    context.CancelFunc
}

func (p *streamPreview) suspend() {
	if p == nil {
		return
	}
	if p.cancel != nil {
		p.cancel()
		p.cancel = nil
	}
	p.requested = false
}

func (w *callStream) revokePreviews() {
	w.preview.suspend()
	w.preview = nil
}

func (s *Session) exchangePreviewLocked(v *voiceCall, w *callStream, input ScreenInput, out *ScreenUpdate) {
	p := w.preview
	if p == nil {
		return
	}
	if !input.Previews {
		w.revokePreviews()
		return
	}
	if out.Phase != "connected" || w.paused {
		p.suspend()
		return
	}
	now := w.last
	if p.next.IsZero() {
		p.next = now.Add(500 * time.Millisecond)
		return
	}
	if !p.requested {
		if !now.Before(p.next) && p.cancel == nil {
			p.requested = true
			out.RequestPreview = true
		}
		return
	}
	p.requested = false
	p.next = now.Add(time.Minute)
	if input.Thumbnail == "" || !w.link.Connected() || now.Sub(v.last) > 5*time.Second {
		return
	}
	s.mu.Lock()
	current := s.st == v.st && s.activeAccount(v.account) && s.token != "" && s.loginGeneration == v.loginGeneration &&
		s.runCtx.Err() == nil && s.conn.SessionID() == v.session
	token := s.token
	s.mu.Unlock()
	if !current {
		w.revokePreviews()
		return
	}
	ctx, cancel := context.WithCancel(v.ctx)
	p.cancel = cancel
	go func(thumbnail string) {
		defer cancel()
		err := s.rest.WithHeader("Authorization", token).PublishStreamPreview(ctx, w.key, thumbnail)
		s.voiceMu.Lock()
		defer s.voiceMu.Unlock()
		if ctx.Err() != nil {
			return
		}
		p.cancel = nil
		if err == nil {
			p.next = time.Now().Add(5 * time.Minute)
		}
	}(input.Thumbnail)
}
