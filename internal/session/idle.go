package session

import (
	"context"
	"time"
)

const idleAfter = 10 * time.Minute

type IdleStatus struct {
	Idle     bool   `json:"idle"`
	Revision uint64 `json:"revision"`
}

type desktopActivity struct {
	lastInput, blockedAt int64
	locked, suspended    bool
	background           bool
	returned             bool
	since                int64
	afk                  bool
	revision             uint64
	wake                 chan struct{}
}

func (a *desktopActivity) begin() {
	a.lastInput = time.Now().UnixMilli()
	a.wake = make(chan struct{}, 1)
	a.revision++
	if a.blocked() {
		a.since, a.blockedAt, a.afk = a.lastInput, a.lastInput, true
	}
}

func (a *desktopActivity) end() {
	*a = desktopActivity{locked: a.locked, suspended: a.suspended, background: a.background, revision: a.revision + 1}
}

func (a *desktopActivity) blocked() bool { return a.locked || a.suspended || a.background }

func signalPresence(ch chan struct{}) {
	select {
	case ch <- struct{}{}:
	default:
	}
}

func (s *Session) SetPowerState(locked, suspended bool) {
	s.mu.Lock()
	a := &s.activity
	resumed := a.suspended && !suspended
	if locked && !a.locked || suspended && !a.suspended {
		a.blockedAt = time.Now().UnixMilli()
	}
	a.locked, a.suspended = locked, suspended
	signalPresence(a.wake)
	s.mu.Unlock()
	if resumed {
		s.refreshDelegation()
		s.Wake("power monitor resumed")
	}
}

func (s *Session) SetAppActive(active bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	a := &s.activity
	a.background, a.lastInput, a.blockedAt = !active, time.Now().UnixMilli(), 0
	signalPresence(a.wake)
}

func (s *Session) RecordActivity() {
	s.mu.Lock()
	defer s.mu.Unlock()
	a := &s.activity
	if a.wake == nil || a.blocked() {
		return
	}
	a.lastInput, a.blockedAt = time.Now().UnixMilli(), 0
	if a.since != 0 || a.afk {
		signalPresence(a.wake)
	}
}

func (s *Session) DesktopIdle() IdleStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	return IdleStatus{Idle: s.activity.since != 0, Revision: s.activity.revision}
}

func (s *Session) refreshIdle(ctx context.Context, elapsed, timeout time.Duration) bool {
	s.mu.Lock()
	a := &s.activity
	if ctx.Err() != nil || ctx != s.runCtx || a.wake == nil {
		s.mu.Unlock()
		return false
	}
	now := time.Now().UnixMilli()
	blocked := a.blocked()
	if !blocked && elapsed >= 0 {
		if input := now - elapsed.Milliseconds(); input > a.blockedAt {
			a.lastInput = max(a.lastInput, input)
			a.blockedAt = 0
		}
	}
	away := now - a.lastInput
	options := s.optionsLocked()
	after := int64(options.IdleAfter) * 1000
	idle := blocked || after > 0 && away > after || options.StayIdle && a.since != 0 && !a.returned
	a.returned = false
	afk := blocked || a.blockedAt != 0 || timeout == 0 || away > min(timeout, idleAfter).Milliseconds()
	changed := idle != (a.since != 0)
	afkChanged := afk != a.afk
	a.afk = afk
	if !changed {
		s.mu.Unlock()
		return afkChanged
	}
	a.since = 0
	if idle {
		a.since = a.lastInput
	}
	a.revision++
	event := IdleStatus{Idle: idle, Revision: a.revision}
	s.mu.Unlock()
	s.bus.Publish(TopicDesktopIdle, event)
	return true
}

func (s *Session) inventoryActive() bool {
	if !s.focused.Load() {
		return false
	}
	s.mu.Lock()
	since := s.activity.since
	s.mu.Unlock()
	return since == 0 || time.Now().UnixMilli()-since <= (15*time.Minute).Milliseconds()
}
