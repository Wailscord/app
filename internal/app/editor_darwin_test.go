//go:build darwin && !ios && cgo && !server

package app

import (
	"strings"
	"testing"
)

func TestSpellingSuggestionsRejectsInvalidInput(t *testing.T) {
	s := &AppService{}
	for _, word := range []string{strings.Repeat("é", 128) + "a", "\xff"} {
		if got, err := s.SpellingSuggestions(word); err == nil || got != nil {
			t.Error("invalid or oversized UTF-8 input should return nil and an error")
		}
	}
	for _, word := range []string{"", "wrong\x00tail", "two\u00a0words", "word\n"} {
		if got, err := s.SpellingSuggestions(word); err != nil || got != nil {
			t.Error("non-word input should return nil without an error")
		}
	}
}
