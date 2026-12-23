package app

import (
	"errors"
	"slices"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

type shownNotes struct {
	mu      sync.Mutex
	threads map[string]*shownThread
}

type shownThread struct {
	ids     []string
	message string
}

func newestMessage(o notifications.NotificationOptions) string {
	if kind, _ := o.Data["kind"].(string); kind != "" {
		return ""
	}
	message, _ := o.Data["messageId"].(string)
	return message
}

func (s *shownNotes) add(o notifications.NotificationOptions) {
	if o.ThreadID == "" {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.threads == nil {
		s.threads = map[string]*shownThread{}
	}
	t := s.threads[o.ThreadID]
	if t == nil {
		t = &shownThread{}
		s.threads[o.ThreadID] = t
	}
	if !slices.Contains(t.ids, o.ID) {
		t.ids = append(t.ids, o.ID)
	}
	if message := newestMessage(o); message != "" {
		t.message = message
	}
}

func (s *shownNotes) forget(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for thread, t := range s.threads {
		if i := slices.Index(t.ids, id); i >= 0 {
			if t.ids = slices.Delete(t.ids, i, i+1); len(t.ids) == 0 {
				delete(s.threads, thread)
			}
			return
		}
	}
}

func (s *shownNotes) take(thread string) []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	t := s.threads[thread]
	if t == nil {
		return nil
	}
	delete(s.threads, thread)
	return t.ids
}

type systemNotes interface {
	CheckNotificationAuthorization() (bool, error)
	RequestNotificationAuthorization() (bool, error)
	SendNotification(notifications.NotificationOptions) error
	RemoveDeliveredNotification(string) error
	RemoveAllDeliveredNotifications() error
	OnNotificationResponse(func(notifications.NotificationResult))
	ServiceShutdown() error
}

type threadedNotes struct {
	systemNotes
	shown shownNotes
}

func (n *threadedNotes) SendNotification(o notifications.NotificationOptions) error {
	if err := n.systemNotes.SendNotification(o); err != nil {
		return err
	}
	n.shown.add(o)
	return nil
}

func (n *threadedNotes) RemoveDeliveredNotification(id string) error {
	n.shown.forget(id)
	return n.systemNotes.RemoveDeliveredNotification(id)
}

func (n *threadedNotes) RemoveAllDeliveredNotifications() error {
	n.shown.mu.Lock()
	n.shown.threads = nil
	n.shown.mu.Unlock()
	return n.systemNotes.RemoveAllDeliveredNotifications()
}

func (n *threadedNotes) Conversations() (map[string]string, error) {
	n.shown.mu.Lock()
	defer n.shown.mu.Unlock()
	threads := make(map[string]string, len(n.shown.threads))
	for thread, t := range n.shown.threads {
		threads[thread] = t.message
	}
	return threads, nil
}

func (n *threadedNotes) RemoveConversation(thread string) error {
	var err error
	for _, id := range n.shown.take(thread) {
		err = errors.Join(err, n.systemNotes.RemoveDeliveredNotification(id))
	}
	return err
}
