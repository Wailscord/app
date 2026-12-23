package session

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/Wailscord/app/internal/games"
	"github.com/Wailscord/app/sdk/settingsproto"
)

func TestRegisteredGamePrivacy(t *testing.T) {
	s := statusSession(t.Context())
	game := games.Playing{Name: "Puzzle", Started: 12345}
	check := func(patch string, visible bool) {
		t.Helper()
		if err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(patch)); err != nil {
			t.Fatal(err)
		}
		presence, _ := s.localPresence(game)
		var activities []struct {
			Type       int              `json:"type"`
			Name       string           `json:"name"`
			State      string           `json:"state"`
			Timestamps map[string]int64 `json:"timestamps"`
		}
		if err := json.Unmarshal(presence.Activities, &activities); err != nil {
			t.Fatal(err)
		}
		if presence.Status == "invisible" {
			if len(activities) != 0 {
				t.Fatalf("shared activities while invisible: %s", presence.Activities)
			}
			return
		}
		if len(activities) == 0 || activities[0].Type != 4 || activities[0].State != "hello" {
			t.Fatalf("custom status lost after %s: %s", patch, presence.Activities)
		}
		if visible {
			if len(activities) != 2 || activities[1].Name != "Puzzle" || activities[1].Type != 0 || activities[1].Timestamps["start"] != 12345 {
				t.Fatalf("game missing after %s: %s", patch, presence.Activities)
			}
		} else if len(activities) != 1 {
			t.Fatalf("game shared after %s: %s", patch, presence.Activities)
		}
	}
	check(`{"status":{"customStatus":{"text":"hello"}}}`, false)
	check(`{"status":{"showCurrentGame":true}}`, true)
	check(`{"status":{"status":"invisible"}}`, false)
	check(`{"status":{"status":"offline"}}`, false)
	check(`{"status":{"status":"unknown"}}`, false)
	check(`{"status":{"status":"idle"}}`, true)
	check(`{"status":{"status":"dnd"}}`, true)
	check(`{"status":{"showCurrentGame":false}}`, false)
	game = games.Playing{}
	check(`{"status":{"showCurrentGame":true}}`, false)
}

func TestGameLibraryAccess(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	s := statusSession(ctx)
	s.userID = "42"
	library, err := games.Open(t.TempDir(), 42, ctx.Done())
	if err != nil {
		t.Fatal(err)
	}
	s.games = library
	if _, err := s.GameLibrary(42); !errors.Is(err, ErrNotLoggedIn) {
		t.Fatalf("picker before READY = %v", err)
	}
	s.ready.Store(true)
	if got, err := s.GameLibrary(42); got != library || err != nil {
		t.Fatalf("owner did not receive the registered library: %v", err)
	}
	if _, err := s.GameLibrary(24); !errors.Is(err, ErrNotLoggedIn) {
		t.Fatalf("picker for another account = %v", err)
	}
	cancel()
	if _, err := s.GameLibrary(42); !errors.Is(err, ErrNotLoggedIn) {
		t.Fatalf("picker after cancellation = %v", err)
	}
}
