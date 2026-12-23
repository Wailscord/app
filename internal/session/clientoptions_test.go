package session

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
)

func TestClientOptionsChangeIdle(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		s.focused.Store(true)
		start := time.Now()
		check := observePresence(t, s, func() time.Duration { return -1 })
		check(1, "online", 0, false)
		set := func(o ClientOptions) {
			t.Helper()
			if err := s.SetClientOptions(o); err != nil {
				t.Fatal(err)
			}
		}
		set(ClientOptions{IdleAfter: 0, AccountLimit: 5})
		time.Sleep(11 * time.Minute)
		check(2, "online", 0, true)
		set(ClientOptions{IdleAfter: 60, StayIdle: true, AccountLimit: 5})
		check(3, "idle", start.UnixMilli(), true)
		s.RecordActivity()
		time.Sleep(11 * time.Second)
		check(4, "idle", start.UnixMilli(), false)
		s.EndIdle()
		check(5, "online", 0, false)
		cancel()
		synctest.Wait()
	})
	if err := new(Session).SetClientOptions(ClientOptions{AccountLimit: 4}); err == nil {
		t.Fatal("accepted a lower account limit")
	}
}

func TestExtensionActivities(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		savePresenceSettings(t, s, `{"status":{"status":"online","showCurrentGame":true}}`)
		var last gateway.Presence
		s.watchPresence(ctx, nil, func() time.Duration { return 0 }, func(_ context.Context, p gateway.Presence) error {
			last = p
			return nil
		})
		s.ready.Store(true)
		for _, step := range []struct{ id, activity, want string }{
			{"b", `{"name":"B","type":0}`, `[{"name":"B","type":0}]`},
			{"a", `{"name":"A","type":2}`, `[{"name":"A","type":2},{"name":"B","type":0}]`},
			{"b", "null", `[{"name":"A","type":2}]`},
			{"a", "", `[]`},
		} {
			if err := s.SetExtensionActivity(step.id, json.RawMessage(step.activity)); err != nil {
				t.Fatal(err)
			}
			time.Sleep(25 * time.Second)
			synctest.Wait()
			if string(last.Activities) != step.want {
				t.Fatalf("after %s = %s: %s, want %s", step.id, step.activity, last.Activities, step.want)
			}
		}
		cancel()
		synctest.Wait()
	})
	for _, bad := range []string{`{"type":0}`, `{"name":"x"}`, `{"name":"x","type":4}`, `[]`} {
		if err := new(Session).SetExtensionActivity("a", json.RawMessage(bad)); err == nil || !strings.Contains(err.Error(), "needs a name") {
			t.Errorf("%s: %v", bad, err)
		}
	}
}
