package bus

import (
	"slices"
	"testing"
)

func TestMatch(t *testing.T) {
	tests := []struct {
		pattern, topic string
		want           bool
	}{
		{"*", "a.b", true},
		{"a.b", "a.b", true},
		{"a.*", "a.b.c", true},
		{"a.*", "ab.c", false},
		{"a.*", "a", false},
		{"a.b", "a.bc", false},
	}
	for _, tt := range tests {
		if got := Match(tt.pattern, tt.topic); got != tt.want {
			t.Errorf("Match(%q, %q) = %v; want %v", tt.pattern, tt.topic, got, tt.want)
		}
	}
}

func TestPublishOrderAndUnsubscribe(t *testing.T) {
	var b Bus
	var got []string
	un := b.Subscribe("discord.dispatch.*", func(e Event) { got = append(got, e.Topic) })
	b.Subscribe("discord.dispatch.READY", func(Event) { panic("boom") })
	b.Publish("discord.dispatch.READY", nil)
	b.Publish("discord.connection", nil)
	b.Publish("discord.dispatch.MESSAGE_CREATE", nil)
	un()
	un()
	b.Publish("discord.dispatch.TYPING_START", nil)
	if want := []string{"discord.dispatch.READY", "discord.dispatch.MESSAGE_CREATE"}; !slices.Equal(got, want) {
		t.Fatalf("got %v; want %v", got, want)
	}
}
