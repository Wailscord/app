package state

import (
	"encoding/json"
	"time"
)

const weekMinutes = 7 * 24 * 60

type downtimeInterval struct{ start, duration int }

type wallTime struct {
	Hours   int `json:"hours"`
	Minutes int `json:"minutes"`
}

func (t wallTime) minute() int { return t.Hours*60 + t.Minutes }

func (t wallTime) valid() bool {
	return t.Hours >= 0 && t.Hours < 24 && t.Minutes >= 0 && t.Minutes < 60
}

func decodeDowntime(raw json.RawMessage) []downtimeInterval {
	var schedule struct {
		Rules []struct {
			Enabled bool      `json:"enabled"`
			Days    []int     `json:"days"`
			Start   *wallTime `json:"start_time"`
			End     *wallTime `json:"end_time"`
		} `json:"rules"`
	}
	if json.Unmarshal(raw, &schedule) != nil {
		return []downtimeInterval{{duration: weekMinutes}}
	}
	var intervals []downtimeInterval
	for _, rule := range schedule.Rules {
		if !rule.Enabled || rule.Start == nil || rule.End == nil {
			continue
		}
		if !rule.Start.valid() || !rule.End.valid() {
			return []downtimeInterval{{duration: weekMinutes}}
		}
		start := rule.Start.minute()
		duration := (rule.End.minute() - start + 1440) % 1440
		if duration == 0 {
			continue
		}
		for _, day := range rule.Days {
			if day < 1 || day > 7 {
				return []downtimeInterval{{duration: weekMinutes}}
			}
			intervals = append(intervals, downtimeInterval{day%7*1440 + start, duration})
		}
	}
	return intervals
}

func (s *State) Downtime(now time.Time) (bool, time.Time) {
	s.mu.RLock()
	intervals := s.family.downtime
	s.mu.RUnlock()
	if len(intervals) == 0 {
		return false, time.Time{}
	}
	blocked, boundary := wallBoundary(intervals, now)
	for {
		_, change := now.ZoneBounds()
		if !change.After(now) || change.After(boundary) {
			return blocked, boundary
		}
		active, next := wallBoundary(intervals, change)
		if active != blocked {
			return blocked, change
		}
		now, boundary = change, next
	}
}

func wallBoundary(intervals []downtimeInterval, now time.Time) (bool, time.Time) {
	minute := int(now.Weekday())*1440 + now.Hour()*60 + now.Minute()
	blocked, next := false, weekMinutes
	for _, interval := range intervals {
		elapsed := (minute - interval.start + weekMinutes) % weekMinutes
		if elapsed < interval.duration {
			blocked = true
			next = min(next, interval.duration-elapsed)
		} else {
			next = min(next, weekMinutes-elapsed)
		}
	}
	return blocked, now.Truncate(time.Minute).Add(time.Duration(next) * time.Minute)
}
