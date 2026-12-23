package bus

import (
	"log/slog"
	"sync"

	"github.com/Wailscord/app/sdk"
)

type Event struct {
	Topic   string
	Payload any
}

type Handler func(Event)

type subscription struct {
	id      uint64
	pattern string
	fn      Handler
}

type Bus struct {
	mu   sync.RWMutex
	next uint64
	subs []subscription
}

func (b *Bus) Subscribe(pattern string, fn Handler) (unsubscribe func()) {
	b.mu.Lock()
	b.next++
	id := b.next
	b.subs = append(b.subs, subscription{id: id, pattern: pattern, fn: fn})
	b.mu.Unlock()
	var once sync.Once
	return func() {
		once.Do(func() {
			b.mu.Lock()
			defer b.mu.Unlock()
			for i, s := range b.subs {
				if s.id == id {
					b.subs = append(b.subs[:i:i], b.subs[i+1:]...)
					return
				}
			}
		})
	}
}

func (b *Bus) Publish(topic string, payload any) {
	b.mu.RLock()
	subs := b.subs
	b.mu.RUnlock()
	ev := Event{Topic: topic, Payload: payload}
	for _, s := range subs {
		if Match(s.pattern, topic) {
			deliver(s.fn, ev)
		}
	}
}

func deliver(fn Handler, ev Event) {
	defer func() {
		if r := recover(); r != nil {
			slog.Error("bus handler panicked", "topic", ev.Topic, "panic", r)
		}
	}()
	fn(ev)
}

func Match(pattern, topic string) bool {
	return pattern == "*" || sdk.MatchTopic(pattern, topic)
}
