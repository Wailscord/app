package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk"
)

const allDaySchedule = `{"rules":[
	{"rule_id":"am","enabled":true,"days":[1,2,3,4,5,6,7],"start_time":{"hours":0},"end_time":{"hours":12}},
	{"rule_id":"pm","enabled":true,"days":[1,2,3,4,5,6,7],"start_time":{"hours":12},"end_time":{"hours":0}}
]}`

func scheduleDowntime(t *testing.T, s *Session, start time.Time) {
	t.Helper()
	end := start.Add(time.Minute)
	raw := fmt.Sprintf(`{"user":{"id":"42","restricted_schedule":{"rules":[{
		"rule_id":"private","enabled":true,"days":[1,2,3,4,5,6,7],
		"start_time":{"hours":%d,"minutes":%d},"end_time":{"hours":%d,"minutes":%d}
	}]}}}`, start.Hour(), start.Minute(), end.Hour(), end.Minute())
	if err := s.st.Apply("READY", json.RawMessage(raw)); err != nil {
		t.Fatal(err)
	}
	s.refreshDelegation()
}

func TestExtensionDowntimeBoundary(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := statusSession(t.Context())
		defer s.Stop()
		s.userID = "42"
		s.ready.Store(true)
		d := s.ExtensionAccess()
		start := time.Now().Truncate(time.Minute).Add(time.Minute)
		scheduleDowntime(t, s, start)
		login := d.CurrentLogin()
		if login.AccountID != 42 {
			t.Fatal("future downtime disabled the login early")
		}
		var events []sdk.Login
		s.bus.Subscribe(delegationChanged, func(ev bus.Event) {
			if ev.Payload != nil {
				t.Error("delegation event exposed private account state")
			}
			events = append(events, d.CurrentLogin())
		})
		ctx := sdk.WithLogin(t.Context(), login)
		s.settingsWriter <- struct{}{}
		result := make(chan error, 1)
		go func() {
			result <- d.UpdateUserSettings(ctx, json.RawMessage(`{"status":{"status":"idle"}}`))
		}()
		synctest.Wait()
		time.Sleep(time.Until(start))
		synctest.Wait()
		if !s.Connected() || len(events) != 1 || events[0] != (sdk.Login{}) {
			t.Fatalf("expected a suspended grant on the live connection, events = %v", events)
		}
		<-s.settingsWriter
		if err := <-result; !errors.Is(err, sdk.ErrOffline) {
			t.Fatalf("queued settings edit crossed downtime: %v", err)
		}
		if err := d.GatewaySend(ctx, 8, nil); !errors.Is(err, sdk.ErrOffline) {
			t.Fatalf("member request during downtime: %v", err)
		}
		time.Sleep(time.Minute)
		synctest.Wait()
		if len(events) != 2 || events[1].AccountID != 42 || events[1] == login {
			t.Fatalf("expected a new grant at exclusive end, events = %v", events)
		}
		if _, err := d.Request(ctx, "POST", "/channels/1/messages", nil, nil); !errors.Is(err, sdk.ErrOffline) {
			t.Fatalf("a stale approval survived downtime: %v", err)
		}
	})
}

func TestExtensionDowntimeOnWake(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := statusSession(t.Context())
		defer s.Stop()
		s.userID = "42"
		s.ready.Store(true)
		d := s.ExtensionAccess()
		scheduleDowntime(t, s, time.Now().Add(time.Minute))
		old := d.CurrentLogin()
		s.SetPowerState(false, true)
		s.delegation.timer.Stop()
		time.Sleep(3 * time.Minute)
		if d.CurrentLogin() != (sdk.Login{}) {
			t.Fatal("access reopened before the wake handler ran")
		}
		s.SetPowerState(false, false)
		if next := d.CurrentLogin(); next.AccountID != 42 || next == old {
			t.Fatal("waking after a missed interval kept an old grant")
		}
	})
}

func TestExtensionDowntimeDuringRequest(t *testing.T) {
	s := statusSession(t.Context())
	defer s.Stop()
	s.userID = "42"
	s.ready.Store(true)
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"42"}}`)); err != nil {
		t.Fatal(err)
	}
	d := s.ExtensionAccess()
	ctx := sdk.WithLogin(t.Context(), d.CurrentLogin())
	const allDay = `{"id":"42","restricted_schedule":` + allDaySchedule + `}`
	calls := 0
	s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		calls++
		if calls == 1 {
			s.onDispatch(gateway.Dispatch{Type: "USER_UPDATE", Data: json.RawMessage(allDay)})
		}
		return nativeResponse(`{"id":"42"}`)
	}))
	if data, err := d.Request(ctx, "GET", "/users/@me", nil, nil); !errors.Is(err, sdk.ErrOffline) || data != nil || calls != 1 {
		t.Fatalf("late read returned %s, %v after %d requests", data, err, calls)
	}
	if d.CurrentLogin() != (sdk.Login{}) {
		t.Fatal("account update did not suspend delegated access")
	}
	s.onDispatch(gateway.Dispatch{Type: "USER_UPDATE", Data: json.RawMessage(`{"id":"42","restricted_schedule":null}`)})
	if _, err := d.Request(ctx, "POST", "/channels/1/messages", nil, nil); !errors.Is(err, sdk.ErrOffline) {
		t.Fatalf("schedule removal reactivated the old grant: %v", err)
	}
	if _, err := d.Request(sdk.WithLogin(t.Context(), d.CurrentLogin()), "GET", "/users/@me", nil, nil); err != nil || calls != 2 {
		t.Fatalf("fresh request after schedule removal: %v (%d calls)", err, calls)
	}
}
