package session

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/games"
	"github.com/Wailscord/app/sdk/settingsproto"
)

func TestMainActivityGrantExpiresWhileGuestIsIdle(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, _ := activityTestSession(t)
		p, err := s.NewMainActivityPresence(t.Context(), 10, "gateway-session", 42, "Game", time.Now().Add(time.Minute))
		if err != nil {
			t.Fatal(err)
		}
		defer p.Close()
		status := json.RawMessage(`{"details":"Playing"}`)
		if _, err := p.Publish(status); err != nil {
			t.Fatal(err)
		}
		if !slices.Contains(activityDetails(t, s), "Playing") {
			t.Fatal("active status missing")
		}
		time.Sleep(time.Minute)
		synctest.Wait()
		if _, err := p.Publish(status); err == nil || len(s.localEmbeddedActivities()) != 0 {
			t.Fatal("idle guest retained expired publishing rights")
		}
	})
}

func TestMainActivityPresenceHasNoChannelAuthority(t *testing.T) {
	s, board := activityTestSession(t)
	publishTestActivity(t, s, board, "Drawing")
	open := func() *MainActivityPresence {
		p, err := s.NewMainActivityPresence(t.Context(), 10, "gateway-session", 42, "Game", time.Now().Add(time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(p.Close)
		return p
	}
	first := open()
	if _, err := s.activityRequest(t.Context(), 10, first.owner.id); err == nil {
		t.Fatal("status granted a channel lease")
	}
	if _, err := s.NewMainActivityPresence(t.Context(), 10, "previous-session", 42, "Game", time.Now().Add(time.Hour)); err == nil {
		t.Fatal("previous session obtained publishing authority")
	}
	wire, err := first.Publish(json.RawMessage(`{"details":"Playing","name":"Other","application_id":"99","secrets":{"join":"foreign"},"buttons":["Go"],"url":"https://example.test/"}`))
	if err != nil || !strings.Contains(string(wire), `"application_id":"42"`) || !strings.Contains(string(wire), `"name":"Game"`) || strings.Contains(string(wire), "foreign") || strings.Contains(string(wire), "buttons") || strings.Contains(string(wire), "example.test") {
		t.Fatalf("status %s: %v", wire, err)
	}
	if got := activityDetails(t, s); !slices.Contains(got, "Drawing") || !slices.Contains(got, "Playing") {
		t.Fatalf("playing status replaced unrelated board: %v", got)
	}
	second := open()
	if _, err := second.Publish(json.RawMessage(`{"type":0,"details":"New frame"}`)); err != nil {
		t.Fatal(err)
	}
	first.Close()
	if !slices.Contains(activityDetails(t, s), "New frame") {
		t.Fatal("old teardown erased the replacement")
	}
	if _, err := first.Publish(json.RawMessage(`{"details":"Revoked"}`)); err == nil {
		t.Fatal("reused a revoked status")
	}
	if err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"status":{"status":"online","showCurrentGame":false}}`)); err != nil {
		t.Fatal(err)
	}
	presence, _ := s.localPresence(games.Playing{})
	if strings.Contains(string(presence.Activities), "New frame") {
		t.Fatal("published private activity")
	}
	s.beginEmbeddedActivityReady(json.RawMessage(activityReadyFixture))
	if _, err := second.Publish(json.RawMessage(`{"details":"Stale"}`)); err == nil || len(s.localEmbeddedActivities()) != 0 {
		t.Fatal("status survived repeat READY")
	}
}
