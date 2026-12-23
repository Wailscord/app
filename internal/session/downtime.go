package session

import "time"

const delegationChanged = "discord.delegation_changed"

type delegationWindow struct {
	blocked bool
	until   time.Time
	timer   *time.Timer
}

func (w *delegationWindow) stop() {
	if w.timer != nil {
		w.timer.Stop()
	}
	*w = delegationWindow{}
}

func (w *delegationWindow) expired(now time.Time) bool {
	return !w.until.IsZero() && !now.Before(w.until)
}

func (s *Session) delegationBlockedLocked() bool {
	now := time.Now()
	if s.delegation.blocked || s.delegation.expired(now) {
		return true
	}
	blocked, _ := s.st.Downtime(now)
	return blocked
}

func (s *Session) refreshDelegation() {
	s.mu.Lock()
	if !s.ready.Load() {
		s.delegation.stop()
		s.mu.Unlock()
		return
	}
	now := time.Now()
	blocked, until := s.st.Downtime(now)
	w := &s.delegation
	changed := blocked != w.blocked || !blocked && w.expired(now)
	if changed {
		s.loginGeneration++
	}
	w.stop()
	w.blocked, w.until = blocked, until
	if !until.IsZero() {
		w.timer = time.AfterFunc(time.Until(until), s.refreshDelegation)
	}
	s.mu.Unlock()
	if changed {
		s.bus.Publish(delegationChanged, nil)
	}
}
