package session

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/sdk/settingsproto"
)

func observePresence(t *testing.T, s *Session, sample func() time.Duration) func(int, string, int64, bool) {
	t.Helper()
	var mu sync.Mutex
	var sent int
	var last gateway.Presence
	s.watchPresence(s.runCtx, nil, sample, func(_ context.Context, p gateway.Presence) error {
		mu.Lock()
		sent++
		last = p
		mu.Unlock()
		return nil
	})
	s.ready.Store(true)
	s.bus.Publish(TopicDispatchPrefix+"READY", nil)
	synctest.Wait()
	return func(count int, status string, since int64, afk bool) {
		t.Helper()
		synctest.Wait()
		mu.Lock()
		defer mu.Unlock()
		if sent != count {
			t.Fatalf("got %d updates, want %d, last presence: %+v", sent, count, last)
		}
		if last.Status != status || last.Since != since || last.AFK != afk {
			t.Fatalf("presence = %+v, want status %q since %d afk %t", last, status, since, afk)
		}
	}
}

func savePresenceSettings(t *testing.T, s *Session, patch string) {
	t.Helper()
	if err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(patch)); err != nil {
		t.Fatal(err)
	}
	synctest.Wait()
}

func TestDesktopIdleThresholds(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		s.focused.Store(true)
		start := time.Now()
		events := make(chan IdleStatus, 2)
		defer s.bus.Subscribe(TopicDesktopIdle, func(e bus.Event) { events <- e.Payload.(IdleStatus) })()
		check := observePresence(t, s, func() time.Duration {
			elapsed := time.Since(start)
			if elapsed > 15*time.Minute {
				return 0
			}
			return elapsed
		})
		time.Sleep(time.Minute)
		check(1, "online", 0, false)
		time.Sleep(10 * time.Second)
		check(2, "online", 0, true)
		savePresenceSettings(t, s, `{"voiceAndVideo":{"afkTimeout":600}}`)
		check(3, "online", 0, false)
		time.Sleep(530 * time.Second)
		check(3, "online", 0, false)
		if len(events) != 0 {
			t.Fatalf("mobile delay changed the account badge: %+v", <-events)
		}
		time.Sleep(10 * time.Second)
		check(4, "idle", start.UnixMilli(), true)
		idle := s.DesktopIdle()
		if !idle.Idle || len(events) != 1 || <-events != idle {
			t.Fatalf("missing idle event for snapshot %+v", idle)
		}
		time.Sleep(290 * time.Second)
		if !s.inventoryActive() {
			t.Fatal("paused inventory at exactly 15 minutes")
		}
		time.Sleep(time.Second)
		if s.inventoryActive() {
			t.Fatal("inventory still active after 15 minutes without input")
		}
		time.Sleep(9 * time.Second)
		check(5, "online", 0, false)
		active := s.DesktopIdle()
		if !s.inventoryActive() || active.Idle || active.Revision <= idle.Revision || len(events) != 1 || <-events != active {
			t.Fatalf("system input did not restore activity: %+v", active)
		}
	})
}

func TestDesktopPowerStateAndManualStatus(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		start := time.Now().UnixMilli()
		check := observePresence(t, s, func() time.Duration { return -1 })
		savePresenceSettings(t, s, fmt.Sprintf(`{"status":{"status":"dnd","statusExpiresAtMs":"%d"}}`, start+30000))
		time.Sleep(time.Second)
		s.SetPowerState(true, false)
		check(3, "dnd", start, true)
		s.SetPowerState(true, true)
		s.SetPowerState(true, false)
		s.RecordActivity()
		time.Sleep(29 * time.Second)
		check(4, "idle", start, true)
		s.SetPowerState(false, false)
		check(5, "online", 0, true)
		s.RecordActivity()
		check(6, "online", 0, false)
		savePresenceSettings(t, s, `{"status":{"status":"invisible","statusExpiresAtMs":"0"}}`)
		check(7, "invisible", 0, false)
		time.Sleep(time.Minute)
		s.SetPowerState(false, true)
		check(8, "invisible", start+30000, true)
		s.SetPowerState(false, false)
		s.RecordActivity()
		check(9, "invisible", 0, false)
		savePresenceSettings(t, s, `{"status":{"status":"idle"},"voiceAndVideo":{"afkTimeout":0}}`)
		s.RecordActivity()
		check(10, "idle", 0, true)
	})
}

func TestDesktopIdleAcrossConnections(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		start := time.Now().UnixMilli()
		check := observePresence(t, s, func() time.Duration { return -1 })
		s.onState(gateway.StateChange{State: gateway.StateDisconnected})
		time.Sleep(11 * time.Minute)
		check(1, "online", 0, false)
		s.onState(gateway.StateChange{State: gateway.StateResumed})
		s.bus.Publish(TopicDispatchPrefix+"RESUMED", nil)
		check(2, "idle", start, true)
		s.bus.Publish(TopicDispatchPrefix+"READY", nil)
		check(3, "idle", start, true)
		previous := s.DesktopIdle()
		s.cancel, s.done = cancel, ctx.Done()
		s.Stop()
		s.RecordActivity()
		s.bus.Publish(TopicDispatchPrefix+"READY", nil)
		check(3, "idle", start, true)
		if next := s.DesktopIdle(); next.Idle || next.Revision <= previous.Revision {
			t.Fatalf("logout retained the previous idle status: %+v -> %+v", previous, next)
		}
	})
}

func TestPresenceBurstCoalescesAndExpires(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		check := observePresence(t, s, func() time.Duration { return 0 })
		for _, status := range []string{"idle", "online", "idle", "dnd", "online"} {
			savePresenceSettings(t, s, fmt.Sprintf(`{"status":{"status":%q}}`, status))
		}
		check(5, "dnd", 0, false)
		deadline := time.Now().Add(5 * time.Second).UnixMilli()
		savePresenceSettings(t, s, fmt.Sprintf(`{"status":{"status":"invisible","statusExpiresAtMs":"%d"}}`, deadline))
		time.Sleep(20*time.Second - time.Millisecond)
		check(5, "dnd", 0, false)
		time.Sleep(time.Millisecond)
		check(6, "online", 0, false)
		time.Sleep(time.Minute)
		check(6, "online", 0, false)
	})
}
