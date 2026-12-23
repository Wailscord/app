package state

import (
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"net/url"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

type ActivityQuestInfo struct {
	ID          snowflake.ID
	EnrolledAt  string
	CompletedAt string
	Link        string
}

type activityQuestStore struct {
	rows     []activityQuest
	revision uint64
	fetched  uint64
	watches  map[*ActivityQuestWatch]struct{}
}

type activityQuest struct {
	ActivityQuestInfo
	application snowflake.ID
	expires     time.Time
	enrolled    time.Time
	updated     uint64
}

type questStatus struct {
	Account     snowflake.ID `json:"user_id"`
	Quest       snowflake.ID `json:"quest_id"`
	EnrolledAt  string       `json:"enrolled_at"`
	CompletedAt string       `json:"completed_at"`
	ClaimedAt   string       `json:"claimed_at"`
}

func (q *activityQuest) setStatus(status questStatus, account snowflake.ID, revision uint64) bool {
	if status.Account != account || status.Quest != q.ID {
		return false
	}
	var enrolled time.Time
	if status.EnrolledAt != "" {
		var err error
		enrolled, err = time.Parse(time.RFC3339Nano, status.EnrolledAt)
		if err != nil {
			return false
		}
	}
	if status.CompletedAt != "" {
		if _, err := time.Parse(time.RFC3339Nano, status.CompletedAt); err != nil {
			return false
		}
	}
	q.EnrolledAt, q.CompletedAt = status.EnrolledAt, status.CompletedAt
	q.enrolled, q.updated = enrolled, revision
	return true
}

type questActivityTask struct {
	Type string `json:"type"`
	Apps []struct {
		ID snowflake.ID `json:"id"`
	} `json:"applications"`
}

type questActivityTasks struct {
	Play        questActivityTask `json:"PLAY_ACTIVITY"`
	Achievement questActivityTask `json:"ACHIEVEMENT_IN_ACTIVITY"`
}

func (t *questActivityTasks) owner() snowflake.ID {
	if len(t.Play.Apps) != 0 {
		if t.Play.Type != "PLAY_ACTIVITY" {
			return 0
		}
		return t.Play.Apps[0].ID
	}
	if t.Achievement.Type == "ACHIEVEMENT_IN_ACTIVITY" && len(t.Achievement.Apps) != 0 {
		return t.Achievement.Apps[0].ID
	}
	return 0
}

func decodeActivityQuests(raw json.RawMessage, account snowflake.ID) ([]activityQuest, bool) {
	var list struct {
		Quests []struct {
			ID      snowflake.ID `json:"id"`
			Preview bool         `json:"preview"`
			Status  *questStatus `json:"user_status"`
			Config  struct {
				ID      snowflake.ID `json:"id"`
				Version int          `json:"config_version"`
				Expires string       `json:"expires_at"`
				CTA     struct {
					Link string `json:"link"`
				} `json:"cta_config"`
				Rewards struct {
					Platforms []int `json:"platforms"`
				} `json:"rewards_config"`
				Tasks struct {
					Tasks questActivityTasks `json:"tasks"`
				} `json:"task_config_v2"`
			} `json:"config"`
		} `json:"quests"`
		Excluded []struct {
			ID snowflake.ID `json:"id"`
		} `json:"excluded_quests"`
	}
	if jsonv2.Unmarshal(raw, &list) != nil || list.Quests == nil {
		return nil, false
	}
	var rows []activityQuest
next:
	for i := range list.Quests {
		entry := &list.Quests[i]
		config := &entry.Config
		app := config.Tasks.Tasks.owner()
		if app == 0 || entry.ID == 0 || config.ID != entry.ID || entry.Preview || config.Version != 2 ||
			len(config.Rewards.Platforms) == 0 && (entry.Status == nil || entry.Status.ClaimedAt == "") {
			continue
		}
		for _, excluded := range list.Excluded {
			if excluded.ID == entry.ID {
				continue next
			}
		}
		q := activityQuest{application: app}
		q.ID = entry.ID
		if entry.Status != nil && !q.setStatus(*entry.Status, account, 0) {
			continue
		}
		if u, err := url.Parse(config.CTA.Link); err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil {
			q.Link = config.CTA.Link
		}
		q.expires, _ = time.Parse(time.RFC3339Nano, config.Expires)
		rows = append(rows, q)
	}
	return rows, true
}

func (store *activityQuestStore) find(id snowflake.ID) *activityQuest {
	for i := range store.rows {
		if store.rows[i].ID == id {
			return &store.rows[i]
		}
	}
	return nil
}

func (s *State) BeginActivityQuestRequest(id snowflake.ID) func(json.RawMessage) {
	s.mu.Lock()
	s.quests.revision++
	ready, account, started := s.readySeq, s.me.ID, s.quests.revision
	s.mu.Unlock()
	return func(raw json.RawMessage) {
		var status questStatus
		var rows []activityQuest
		if id == 0 {
			var ok bool
			rows, ok = decodeActivityQuests(raw, account)
			if !ok {
				return
			}
		} else if jsonv2.Unmarshal(raw, &status) != nil || status.Quest != id {
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		store := &s.quests
		if account == 0 || account != s.me.ID || ready != s.readySeq || started < store.fetched {
			return
		}
		if id != 0 {
			q := store.find(id)
			if q == nil || status.Account != account {
				return
			}
			if q.updated < started && !q.setStatus(status, account, started) {
				return
			}
			if q.EnrolledAt == status.EnrolledAt {
				for w := range store.watches {
					if w.id == id && w.app == q.application {
						w.notify(q.EnrolledAt)
					}
				}
			}
			return
		}
		for i := range rows {
			q := &rows[i]
			if prev := store.find(q.ID); prev != nil && prev.application == q.application && prev.updated > started {
				q.EnrolledAt, q.CompletedAt = prev.EnrolledAt, prev.CompletedAt
				q.enrolled, q.updated = prev.enrolled, prev.updated
			}
		}
		store.rows, store.fetched = rows, started
	}
}

func (s *State) onQuestStatus(raw json.RawMessage) error {
	if len(s.quests.rows) == 0 {
		return nil
	}
	var event struct {
		Status questStatus `json:"user_status"`
	}
	if err := jsonv2.Unmarshal(raw, &event); err != nil {
		return err
	}
	if q := s.quests.find(event.Status.Quest); q != nil {
		s.quests.revision++
		q.setStatus(event.Status, s.me.ID, s.quests.revision)
	}
	return nil
}

func (s *State) ActivityQuest(account, app, id snowflake.ID) ActivityQuestInfo {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if account == 0 || account != s.me.ID || app == 0 {
		return ActivityQuestInfo{}
	}
	if id != 0 {
		if q := s.quests.find(id); q != nil && q.application == app {
			return ActivityQuestInfo{ID: id, EnrolledAt: q.EnrolledAt}
		}
		return ActivityQuestInfo{}
	}
	const excludedApplication = 545364944258990091
	if app == excludedApplication {
		return ActivityQuestInfo{}
	}
	now := s.now()
	var best *activityQuest
	for i := range s.quests.rows {
		q := &s.quests.rows[i]
		if q.application == app && q.Link != "" && q.expires.After(now) && (best == nil || q.enrolled.After(best.enrolled)) {
			best = q
		}
	}
	if best == nil {
		return ActivityQuestInfo{}
	}
	return best.ActivityQuestInfo
}
