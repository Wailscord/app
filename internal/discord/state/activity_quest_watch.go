package state

import "github.com/Wailscord/app/sdk/snowflake"

type ActivityQuestWatch struct {
	state      *State
	app, id    snowflake.ID
	changes    chan<- struct{}
	pending    bool
	enrolledAt string
}

func (s *State) WatchActivityQuest(account, app, id snowflake.ID, changes chan<- struct{}) *ActivityQuestWatch {
	s.mu.Lock()
	defer s.mu.Unlock()
	q := s.quests.find(id)
	if account == 0 || s.me.ID != account || q == nil || q.application != app {
		return nil
	}
	if s.quests.watches == nil {
		s.quests.watches = make(map[*ActivityQuestWatch]struct{})
	}
	w := &ActivityQuestWatch{state: s, app: app, id: id, changes: changes}
	s.quests.watches[w] = struct{}{}
	w.notify(q.EnrolledAt)
	return w
}

func (w *ActivityQuestWatch) notify(enrolledAt string) {
	w.pending, w.enrolledAt = true, enrolledAt
	select {
	case w.changes <- struct{}{}:
	default:
	}
}

func (w *ActivityQuestWatch) Take() ActivityQuestInfo {
	s := w.state
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, live := s.quests.watches[w]; !live || !w.pending {
		return ActivityQuestInfo{}
	}
	w.pending = false
	q := s.quests.find(w.id)
	if q == nil || q.application != w.app || q.EnrolledAt != w.enrolledAt {
		return ActivityQuestInfo{}
	}
	return ActivityQuestInfo{ID: w.id, EnrolledAt: w.enrolledAt}
}

func (w *ActivityQuestWatch) Close() {
	w.state.mu.Lock()
	delete(w.state.quests.watches, w)
	w.state.mu.Unlock()
}
