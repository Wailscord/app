package session

import (
	"cmp"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"time"
)

type ClientOptions struct {
	IdleAfter      int  `json:"idleAfter"`
	StayIdle       bool `json:"stayIdle"`
	AccountLimit   int  `json:"accountLimit"`
	StreamUnlocked bool `json:"streamUnlocked"`
}

var defaultOptions = ClientOptions{IdleAfter: int(idleAfter / time.Second), AccountLimit: 5}

func (s *Session) SetClientOptions(o ClientOptions) error {
	if o.IdleAfter < 0 || o.AccountLimit < defaultOptions.AccountLimit {
		return errors.New("invalid client options")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.options = o
	signalPresence(s.activity.wake)
	return nil
}

func (s *Session) clientOptions() ClientOptions {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.optionsLocked()
}

func (s *Session) optionsLocked() ClientOptions { return cmp.Or(s.options, defaultOptions) }

func (s *Session) EndIdle() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if a := &s.activity; a.since != 0 {
		a.returned = true
		signalPresence(a.wake)
	}
}

func (s *Session) SetExtensionActivity(id string, activity json.RawMessage) error {
	if string(activity) == "null" {
		activity = nil
	}
	if len(activity) > 0 {
		var head struct {
			Name string `json:"name"`
			Type *int   `json:"type"`
		}
		if err := json.Unmarshal(activity, &head); err != nil || head.Name == "" || head.Type == nil || *head.Type == 4 {
			return errors.New("an activity needs a name and a type other than custom status")
		}
	}
	s.mu.Lock()
	switch {
	case len(activity) == 0:
		delete(s.extensionActivities, id)
	case s.extensionActivities == nil:
		s.extensionActivities = map[string]json.RawMessage{id: activity}
	default:
		s.extensionActivities[id] = activity
	}
	s.mu.Unlock()
	s.bus.Publish(localActivityTopic, nil)
	return nil
}

func (s *Session) localExtensionActivities() []json.RawMessage {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]json.RawMessage, 0, len(s.extensionActivities))
	for _, id := range slices.Sorted(maps.Keys(s.extensionActivities)) {
		out = append(out, s.extensionActivities[id])
	}
	return out
}
