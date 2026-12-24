package app

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/services/notifications"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/internal/updates"
)

type releaseCenter struct {
	notificationCenter
	denied      bool
	checkErr    error
	sendErr     error
	duringCheck func()
	duringSend  func()
	posted      []notifications.NotificationOptions
	delivered   map[string]bool
}

func (n *releaseCenter) CheckNotificationAuthorization() (bool, error) {
	if n.duringCheck != nil {
		n.duringCheck()
	}
	return !n.denied, n.checkErr
}

func (n *releaseCenter) SendNotification(o notifications.NotificationOptions) error {
	if n.duringSend != nil {
		n.duringSend()
	}
	if n.sendErr != nil {
		return n.sendErr
	}
	n.posted = append(n.posted, o)
	n.delivered[o.ID] = true
	return nil
}

func (n *releaseCenter) RemoveDeliveredNotification(id string) error {
	delete(n.delivered, id)
	return nil
}

func (n *releaseCenter) RemoveAllDeliveredNotifications() error {
	clear(n.delivered)
	return nil
}

func backgroundApp(t *testing.T) (*AppService, *releaseCenter) {
	t.Helper()
	b := &bus.Bus{}
	sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err := sess.State().Apply("READY", json.RawMessage(`{"user":{"id":"42"}}`)); err != nil {
		t.Fatal(err)
	}
	c := NewCore(Options{Bus: b, Session: sess})
	notes := &releaseCenter{delivered: make(map[string]bool)}
	c.desktop.notes = notes
	app := &AppService{c: c}
	app.SetFocused(false)
	app.SetReleaseAlerts(42, true, false)
	return app, notes
}

func TestReleaseAlertActivation(t *testing.T) {
	app, notes := backgroundApp(t)
	c := app.c
	start := time.Now()
	s := updates.Status{CheckedAt: start, Level: updates.LevelHostChanged, HostOutdated: true, LatestHost: "0.0.428"}
	c.recordUpdate(s)
	app.SetFocused(true)
	s.CheckedAt, s.LatestHost = start.Add(time.Minute), "0.0.429"
	c.recordUpdate(s)
	app.SetFocused(false)
	s.CheckedAt = start.Add(time.Hour)
	c.recordUpdate(s)
	if len(notes.posted) != 0 {
		t.Fatal("startup or a foreground change produced a background alert")
	}
	s.CheckedAt, s.LatestHost = start.Add(2*time.Hour), "0.0.430"
	current := c.recordUpdate(s)
	s.CheckedAt = start.Add(3 * time.Hour)
	c.recordUpdate(s)
	c.recordUpdate(updates.Status{CheckedAt: start.Add(90 * time.Minute), Level: updates.LevelNone})
	if len(notes.posted) != 1 {
		t.Fatalf("posted %d alerts, want one", len(notes.posted))
	}
	n := notes.posted[0]
	if n.Sound == nil || !n.Sound.Silent || len(n.Data) > 0 || !notes.delivered[n.ID] {
		t.Fatalf("expected a silent alert without account details, got %+v", n)
	}
	response := notifications.NotificationResponse{ID: n.ID, ActionIdentifier: "dismiss"}
	if c.releaseClick(response) != nil {
		t.Fatal("dismissal opened settings")
	}
	response.ActionIdentifier = notifications.DefaultActionIdentifier
	if st := c.releaseClick(response); st == nil || st.ReleaseSince != current.ReleaseSince || st.CheckedAt != s.CheckedAt {
		t.Fatalf("click did not open the latest comparison: %+v", st)
	}
	if c.releaseClick(response) != nil {
		t.Fatal("replayed activation opened settings")
	}
	if info, err := app.Boot(t.Context()); err != nil || info.Stage != StageUpdateGate {
		t.Fatalf("opening settings bypassed consent: %+v, %v", info, err)
	}
}

func TestReleaseAlertSources(t *testing.T) {
	app, notes := backgroundApp(t)
	pin := updates.Target{HostVersion: "0.0.427", Modules: map[string]updates.Module{"core": {Version: 1}}}
	s := updates.Status{Level: updates.LevelNone, Pinned: pin, LatestHost: pin.HostVersion, LatestModules: pin.Modules}
	now := time.Now()
	check := func(want int) {
		t.Helper()
		now = now.Add(time.Hour)
		s.CheckedAt = now
		app.c.recordUpdate(s)
		if len(notes.posted) != want || len(notes.delivered) > 1 {
			t.Fatalf("posted %d, want %d, active %v", len(notes.posted), want, notes.delivered)
		}
	}
	check(0)
	s.Level, s.ModuleChanges = updates.LevelHostChanged, []string{"core"}
	s.Installed = &updates.Installed{HostVersion: pin.HostVersion, Modules: map[string]int{"core": 2}}
	check(1)
	s.ModulesOutdated = true
	s.LatestModules = map[string]updates.Module{"core": {Version: 2, SHA256: "first"}}
	check(1)
	s.LatestModules = map[string]updates.Module{"core": {Version: 2, SHA256: "repack"}}
	check(2)
	s.HostRepacked, s.LatestHostSHA256 = true, "different"
	check(3)
	s.NativeOutdated, s.LatestNativeBuild = true, 101400
	check(4)
	s.LocalHostAhead = true
	s.Installed = &updates.Installed{HostVersion: "0.0.428"}
	check(5)
	s = updates.Status{Level: updates.LevelHostChanged, Pinned: pin, Installed: s.Installed, LocalHostAhead: true,
		LatestHost: "0.0.428", HostOutdated: true, NativeOutdated: true, LatestNativeBuild: 101500}
	check(5)
	s.LatestHost, s.LatestNativeBuild, s.Errors = "", 0, []string{"manifest offline"}
	s.HostOutdated, s.NativeOutdated = false, false
	check(5)
	s.LatestHost, s.LatestNativeBuild, s.Errors = "0.0.428", 101500, nil
	s.HostOutdated, s.NativeOutdated = true, true
	check(5)
	s.LatestHost = "0.0.429"
	check(6)
	s.Installed = &updates.Installed{HostVersion: "0.0.429"}
	check(6)
}

func TestReleaseRequirementChanges(t *testing.T) {
	app, notes := backgroundApp(t)
	s := updates.Status{Level: updates.LevelNone, LatestHost: "0.0.427", HostRequired: true}
	check := func(want int) updates.Status {
		t.Helper()
		s.CheckedAt = s.CheckedAt.Add(time.Hour)
		current := app.c.recordUpdate(s)
		if len(notes.posted) != want || len(notes.delivered) > 1 {
			t.Fatalf("got %d notifications, want %d, active %v", len(notes.posted), want, notes.delivered)
		}
		return current
	}
	check(0)
	s.Level, s.HostOutdated, s.HostRequired, s.LatestHost = updates.LevelHostChanged, true, false, "0.0.428"
	optional := check(1)
	s.HostRequired = true
	required := check(2)
	if notes.posted[1].Title != "Discord requires a desktop update" {
		t.Fatalf("desktop alert: %s", notes.posted[1].Title)
	}
	info, err := app.AcknowledgeUpdate(t.Context(), optional.ReleaseSince, false)
	if err != nil || info.Stage != StageUpdateGate || info.Update.ReleaseSince != required.ReleaseSince {
		t.Fatalf("old consent accepted a required update: %+v, %v", info, err)
	}
	check(2)
	s.Level, s.HostOutdated, s.HostRequired, s.LatestHost = updates.LevelNone, false, false, ""
	s.Errors = []string{"manifest unavailable"}
	check(2)
	s.Level, s.HostOutdated, s.HostRequired, s.LatestHost = updates.LevelHostChanged, true, true, "0.0.428"
	s.Errors = nil
	check(2)
	s.HostRequired = false
	check(2)
	s.HostRequired = true
	check(3)
	if notes.posted[2].Title != "Discord requires a desktop update" {
		t.Fatalf("desktop alert: %s", notes.posted[2].Title)
	}
}

func TestInstalledArchiveConsentAndAlerts(t *testing.T) {
	locked := errors.New("keychain locked")
	t.Cleanup(storage.MockKeychain(locked))
	app, notes := backgroundApp(t)
	ctx := t.Context()
	pin := updates.Target{HostVersion: "0.0.427", Archives: updates.PinnedArchives()}
	s := updates.Status{Pinned: pin, LatestHost: pin.HostVersion, CheckedAt: time.Now(), Level: updates.LevelNone}
	check := func(hash string) updates.Status {
		s.CheckedAt = s.CheckedAt.Add(time.Hour)
		s.Installed = &updates.Installed{HostVersion: pin.HostVersion, Archives: map[string]string{"app.asar": hash}}
		return app.c.recordUpdate(s)
	}
	check(pin.Archives["app.asar"])
	s.Level, s.ArchiveChanges = updates.LevelHostChanged, []string{"app.asar"}
	first := check("first")
	if info, err := app.Boot(ctx); err != nil || info.Stage != StageUpdateGate || len(notes.posted) != 1 {
		t.Fatalf("missed local change: %+v, %v, %d alerts", info, err, len(notes.posted))
	}
	if _, err := app.AcknowledgeUpdate(ctx, first.ReleaseSince, false); !errors.Is(err, locked) {
		t.Fatalf("confirmation did not resume keychain lookup: %v", err)
	}
	if repeat := check("first"); repeat.ReleaseSince != first.ReleaseSince || len(notes.posted) != 1 {
		t.Fatal("unchanged archive invalidated consent or repeated the alert")
	}
	next := check("second")
	info, err := app.AcknowledgeUpdate(ctx, first.ReleaseSince, false)
	if err != nil || info.Stage != StageUpdateGate || info.Update.ReleaseSince != next.CheckedAt || len(notes.posted) != 2 {
		t.Fatalf("second replacement reused consent: %+v, %v, %d alerts", info, err, len(notes.posted))
	}
	s.Level, s.ArchiveChanges = updates.LevelNone, nil
	check(pin.Archives["app.asar"])
	if _, err := app.Boot(ctx); !errors.Is(err, locked) || len(notes.delivered) != 0 {
		t.Fatalf("restoring the supported archive left a warning: %v, %v", err, notes.delivered)
	}
}

func TestArchiveReadRecoveryDoesNotRepeatAlert(t *testing.T) {
	app, notes := backgroundApp(t)
	pin := updates.Target{HostVersion: "0.0.427", Archives: updates.PinnedArchives()}
	s := updates.Status{Pinned: pin, LatestHost: pin.HostVersion, CheckedAt: time.Now(), Level: updates.LevelNone}
	app.c.recordUpdate(s)
	changed := &updates.Installed{HostVersion: pin.HostVersion, Archives: map[string]string{
		"app.asar": "changed", "core.asar": pin.Archives["core.asar"],
	}}
	check := func(in *updates.Installed) {
		s.CheckedAt = s.CheckedAt.Add(time.Hour)
		s.Installed, s.Errors = in, in.Problems
		app.c.recordUpdate(s)
	}
	s.Level, s.ArchiveChanges = updates.LevelHostChanged, []string{"app.asar"}
	check(changed)
	s.Level, s.ArchiveChanges = updates.LevelNone, nil
	check(&updates.Installed{HostVersion: pin.HostVersion, Problems: []string{"app.asar unavailable"},
		Archives: map[string]string{"core.asar": pin.Archives["core.asar"]}})
	s.Level, s.ArchiveChanges = updates.LevelHostChanged, []string{"app.asar"}
	check(changed)
	if len(notes.posted) != 1 {
		t.Fatalf("got %d alerts for one changed archive across a partial read", len(notes.posted))
	}
}

func TestInstalledFailureConsentAndAlerts(t *testing.T) {
	locked := errors.New("keychain locked")
	t.Cleanup(storage.MockKeychain(locked))
	app, notes := backgroundApp(t)
	ctx := t.Context()
	pin := updates.Target{HostVersion: "0.0.427"}
	s := updates.Status{Pinned: pin, LatestHost: pin.HostVersion, Level: updates.LevelNone, CheckedAt: time.Now()}
	check := func(problems ...string) updates.Status {
		s.CheckedAt = s.CheckedAt.Add(time.Hour)
		s.Errors = problems
		s.Installed = &updates.Installed{HostVersion: pin.HostVersion, Problems: problems}
		return app.c.recordUpdate(s)
	}
	clean := check()
	first := check("Chromium unavailable")
	if info, err := app.AcknowledgeUpdate(ctx, clean.ReleaseSince, false); err != nil || info.Stage != StageUpdateGate || info.Update.ReleaseSince != first.CheckedAt {
		t.Fatalf("old confirmation bypassed failed check: %+v, %v", info, err)
	}
	if _, err := app.AcknowledgeUpdate(ctx, first.ReleaseSince, false); !errors.Is(err, locked) {
		t.Fatalf("expected keychain lookup after accepting the failure: %v", err)
	}
	if repeat := check("Chromium unavailable"); repeat.ReleaseSince != first.ReleaseSince {
		t.Fatal("an identical failure invalidated consent")
	}
	if _, err := app.Boot(ctx); !errors.Is(err, locked) {
		t.Fatalf("repeat failure blocked an accepted login: %v", err)
	}
	next := check("app.asar unavailable")
	if info, err := app.AcknowledgeUpdate(ctx, first.ReleaseSince, false); err != nil || info.Stage != StageUpdateGate || info.Update.ReleaseSince != next.CheckedAt {
		t.Fatalf("stale confirmation accepted another failed source: %+v, %v", info, err)
	}
	check()
	if _, err := app.Boot(ctx); !errors.Is(err, locked) || len(notes.posted) != 0 {
		t.Fatalf("recovery left a warning or announced a release: %v, %v", err, notes.posted)
	}
}

func TestInstalledRuntimeConsentAndAlerts(t *testing.T) {
	locked := errors.New("keychain locked")
	t.Cleanup(storage.MockKeychain(locked))
	app, notes := backgroundApp(t)
	ctx := t.Context()
	pin := updates.Target{HostVersion: "0.0.427", Runtime: updates.RuntimeVersions{Electron: "44.12.1", Chromium: "152.0.7977.169"}}
	s := updates.Status{Pinned: pin, LatestHost: pin.HostVersion, CheckedAt: time.Now(), Level: updates.LevelNone}
	check := func(electron, chromium string) updates.Status {
		s.CheckedAt = s.CheckedAt.Add(time.Hour)
		s.Installed = &updates.Installed{HostVersion: pin.HostVersion, ElectronVersion: electron, ChromeVersion: chromium}
		return app.c.recordUpdate(s)
	}
	check(pin.Runtime.Electron, pin.Runtime.Chromium)
	s.Level, s.RuntimeChanges.Electron = updates.LevelHostChanged, "44.12.2"
	first := check("44.12.2", pin.Runtime.Chromium)
	if info, err := app.Boot(ctx); err != nil || info.Stage != StageUpdateGate || len(notes.posted) != 1 {
		t.Fatalf("missed framework replacement: %+v, %v, %d alerts", info, err, len(notes.posted))
	}
	if _, err := app.AcknowledgeUpdate(ctx, first.ReleaseSince, false); !errors.Is(err, locked) {
		t.Fatalf("expected keychain lookup after confirmation: %v", err)
	}
	if repeat := check("44.12.2", pin.Runtime.Chromium); repeat.ReleaseSince != first.ReleaseSince || len(notes.posted) != 1 {
		t.Fatal("same runtime invalidated consent or repeated the alert")
	}
	s.RuntimeChanges.Chromium = "152.0.7977.170"
	second := check("44.12.2", "152.0.7977.170")
	if info, err := app.AcknowledgeUpdate(ctx, first.ReleaseSince, false); err != nil || info.Stage != StageUpdateGate ||
		info.Update.ReleaseSince != second.CheckedAt || len(notes.posted) != 2 {
		t.Fatalf("stale confirmation accepted: %+v, %v, %d alerts", info, err, len(notes.posted))
	}
	s.RuntimeChanges.Electron = ""
	check(pin.Runtime.Electron, "152.0.7977.170")
	if len(notes.posted) != 2 {
		t.Fatal("restoring Electron announced the same Chromium change again")
	}
	s.Level, s.RuntimeChanges.Chromium = updates.LevelNone, ""
	check(pin.Runtime.Electron, pin.Runtime.Chromium)
	if _, err := app.Boot(ctx); !errors.Is(err, locked) || len(notes.delivered) > 0 {
		t.Fatalf("matching runtime left a warning: %v, %v", err, notes.delivered)
	}
}

func TestReleaseAlertRevocation(t *testing.T) {
	for _, reason := range []string{"superseded", "disabled", "changed account", "logout"} {
		t.Run(reason, func(t *testing.T) {
			app, notes := backgroundApp(t)
			c := app.c
			now := time.Now()
			c.recordUpdate(updates.Status{Level: updates.LevelNone, CheckedAt: now})
			app.SetReleaseAlerts(99, false, false)
			s := updates.Status{CheckedAt: now.Add(time.Hour), Level: updates.LevelHostChanged, HostOutdated: true, LatestHost: "0.0.428"}
			c.recordUpdate(s)
			if len(notes.posted) != 1 {
				t.Fatal("a stale preference disabled the current account")
			}
			id := notes.posted[0].ID
			s.CheckedAt, s.LatestHost = now.Add(2*time.Hour), "0.0.429"
			switch reason {
			case "disabled":
				app.SetReleaseAlerts(42, false, false)
			case "changed account":
				if err := c.sess.State().Apply("READY", json.RawMessage(`{"user":{"id":"99"}}`)); err != nil {
					t.Fatal(err)
				}
				app.SetReleaseAlerts(99, false, false)
				app.SetReleaseAlerts(42, true, false)
			case "logout":
				c.opts.Bus.Publish(session.TopicConnection, session.ConnectionEvent{State: "logged-out"})
			}
			c.recordUpdate(s)
			if notes.delivered[id] || c.releaseClick(notifications.NotificationResponse{ID: id, ActionIdentifier: notifications.DefaultActionIdentifier}) != nil {
				t.Fatal("stale notification remained actionable")
			}
			if (reason == "superseded") != (len(notes.delivered) == 1) {
				t.Fatalf("wrong replacement notifications: %v", notes.delivered)
			}
		})
	}
}

func TestReleaseAlertUnavailable(t *testing.T) {
	for _, reason := range []string{"no permission", "authorization error", "send error", "focused during check", "disabled during delivery", "no service"} {
		t.Run(reason, func(t *testing.T) {
			app, notes := backgroundApp(t)
			c := app.c
			switch reason {
			case "no permission":
				notes.denied = true
			case "authorization error":
				notes.checkErr = errors.New("unavailable")
			case "send error":
				notes.sendErr = errors.New("not sent")
			case "focused during check":
				notes.duringCheck = func() { app.SetFocused(true) }
			case "disabled during delivery":
				notes.duringSend = func() { app.SetReleaseAlerts(42, false, false) }
			case "no service":
				c.desktop.notes = nil
			}
			var notice updates.Status
			c.opts.Bus.Subscribe(TopicUpdate, func(e bus.Event) { notice = e.Payload.(updates.Status) })
			now := time.Now()
			c.recordUpdate(updates.Status{Level: updates.LevelNone, CheckedAt: now})
			c.recordUpdate(updates.Status{CheckedAt: now.Add(time.Hour), Level: updates.LevelHostChanged, HostOutdated: true, LatestHost: "0.0.428"})
			if len(notes.delivered) != 0 || notice.LatestHost != "0.0.428" {
				t.Fatalf("expected only the in-app notice, got %v, %v", notes.delivered, notice)
			}
			if info, err := app.Boot(t.Context()); err != nil || info.Stage != StageUpdateGate {
				t.Fatalf("delivery failure bypassed consent: %+v, %v", info, err)
			}
		})
	}
}
