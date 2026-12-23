package state

import "github.com/Wailscord/app/sdk/snowflake"

type ActivityRelationshipWatch struct {
	state   *State
	app     snowflake.ID
	changes chan struct{}
	pending map[snowflake.ID]bool
	order   []snowflake.ID
}

func (s *State) WatchActivityRelationships(account, app snowflake.ID) *ActivityRelationshipWatch {
	s.mu.Lock()
	defer s.mu.Unlock()
	if account == 0 || account != s.me.ID || app == 0 {
		return nil
	}
	if s.relationshipWatches == nil {
		s.relationshipWatches = make(map[*ActivityRelationshipWatch]struct{})
	}
	w := &ActivityRelationshipWatch{state: s, app: app, changes: make(chan struct{}, 1), pending: make(map[snowflake.ID]bool)}
	s.relationshipWatches[w] = struct{}{}
	return w
}

func (s *State) relationshipChanged(id snowflake.ID, removed bool) {
	if len(s.relationshipWatches) == 0 || !s.knownRelationship(id) {
		return
	}
	for w := range s.relationshipWatches {
		if _, queued := w.pending[id]; !queued {
			w.order = append(w.order, id)
		}
		w.pending[id] = removed
		w.signal()
	}
}

func (w *ActivityRelationshipWatch) signal() {
	select {
	case w.changes <- struct{}{}:
	default:
	}
}

func (w *ActivityRelationshipWatch) Changes() <-chan struct{} {
	if w == nil {
		return nil
	}
	return w.changes
}

func (w *ActivityRelationshipWatch) Take() (ActivityRelationship, bool) {
	s := w.state
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, current := s.relationshipWatches[w]; !current || len(w.order) == 0 {
		return ActivityRelationship{}, false
	}
	id := w.order[0]
	if len(w.order) == 1 {
		w.order = w.order[:0]
	} else {
		w.order = w.order[1:]
		w.signal()
	}
	removed := w.pending[id]
	delete(w.pending, id)
	return s.activityRelationship(id, w.app, removed)
}

func (w *ActivityRelationshipWatch) Close() {
	w.state.mu.Lock()
	delete(w.state.relationshipWatches, w)
	w.state.mu.Unlock()
}
