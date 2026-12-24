package app

import (
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/internal/updates"
)

func TestIgnoredReleaseStaysQuietAfterARestart(t *testing.T) {
	locked := errors.New("keychain locked")
	t.Cleanup(storage.MockKeychain(locked))
	file := storage.NewFile(filepath.Join(t.TempDir(), "ignored-update.json"))
	start := func() *AppService {
		b := &bus.Bus{}
		sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
		if err != nil {
			t.Fatal(err)
		}
		return &AppService{c: NewCore(Options{Bus: b, Session: sess, IgnoredUpdate: file})}
	}
	release := updates.Status{
		Pinned: updates.Target{HostVersion: "0.0.429"}, CheckedAt: time.Now(), Level: updates.LevelHostChanged,
		HostOutdated: true, LatestHost: "0.0.430", NativeOutdated: true, LatestNativeBuild: 102050,
	}
	app := start()
	shown := app.c.recordUpdate(release)
	if info, err := app.AcknowledgeUpdate(t.Context(), shown.ReleaseSince.Add(-time.Hour), true); err != nil || info.Stage != StageUpdateGate {
		t.Fatalf("a stale answer ignored the release: %+v, %v", info, err)
	}
	if _, err := app.AcknowledgeUpdate(t.Context(), shown.ReleaseSince, true); !errors.Is(err, locked) {
		t.Fatalf("ignoring the release did not continue: %v", err)
	}
	for _, tc := range []struct {
		name   string
		change func(*updates.Status)
		quiet  bool
	}{
		{"same version", func(*updates.Status) {}, true},
		{"new native build of the version", func(s *updates.Status) { s.LatestNativeBuild++ }, true},
		{"Discord's app installed the version", func(s *updates.Status) {
			s.LocalHostAhead, s.Installed = true, &updates.Installed{HostVersion: "0.0.430"}
		}, true},
		{"next version", func(s *updates.Status) { s.LatestHost = "0.0.431" }, false},
		{"Discord's app is newer still", func(s *updates.Status) {
			s.LocalHostAhead, s.Installed = true, &updates.Installed{HostVersion: "0.0.431"}
		}, false},
		{"now required", func(s *updates.Status) { s.HostRequired = true }, false},
		{"failed check of the installed app", func(s *updates.Status) { s.Errors = []string{"unreadable"} }, false},
		{"offline", func(s *updates.Status) {
			*s = updates.Status{Pinned: s.Pinned, CheckedAt: s.CheckedAt, Level: updates.LevelNone, Errors: []string{"offline"}}
		}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app, s := start(), release
			tc.change(&s)
			got := app.c.recordUpdate(s)
			info, err := app.Boot(t.Context())
			if quiet := errors.Is(err, locked); quiet != tc.quiet || got.Ignored != tc.quiet || !quiet && info.Stage != StageUpdateGate {
				t.Fatalf("ignored %t, boot = %s, %v, want quiet %t", got.Ignored, info.Stage, err, tc.quiet)
			}
		})
	}
}

func TestIgnoringAnOutageKeepsTheIgnoredVersion(t *testing.T) {
	t.Cleanup(storage.MockKeychain(errors.New("keychain locked")))
	b := &bus.Bus{}
	sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	app := &AppService{c: NewCore(Options{Bus: b, Session: sess, IgnoredUpdate: storage.NewFile(filepath.Join(t.TempDir(), "ignored-update.json"))})}
	now := time.Now()
	check := func(change func(*updates.Status)) updates.Status {
		now = now.Add(time.Hour)
		s := updates.Status{
			Pinned: updates.Target{HostVersion: "0.0.429"}, CheckedAt: now, Level: updates.LevelHostChanged,
			HostOutdated: true, HostRequired: true, LatestHost: "0.0.430",
			LocalHostAhead: true, Installed: &updates.Installed{HostVersion: "0.0.430"},
		}
		change(&s)
		return app.c.recordUpdate(s)
	}
	for _, change := range []func(*updates.Status){
		func(*updates.Status) {},
		func(s *updates.Status) {
			s.HostOutdated, s.HostRequired, s.LatestHost, s.Errors = false, false, "", []string{"offline"}
		},
	} {
		st := check(change)
		if st.Ignored {
			t.Fatalf("ignored before the user said so: %+v", st)
		}
		if err := app.c.ignoreRelease(st.ReleaseSince); err != nil {
			t.Fatal(err)
		}
	}
	if st := check(func(*updates.Status) {}); !st.Ignored {
		t.Fatalf("the ignored version warns again after the outage: %+v", st)
	}
}

func TestIgnoredReleaseNeedsToBeSaved(t *testing.T) {
	b := &bus.Bus{}
	sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	blocked := storage.NewFile(filepath.Join(t.TempDir(), "file"))
	if err := blocked.Save(1); err != nil {
		t.Fatal(err)
	}
	app := &AppService{c: NewCore(Options{Bus: b, Session: sess, IgnoredUpdate: storage.NewFile(filepath.Join(blocked.Path(), "ignored.json"))})}
	st := app.c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelHostChanged, HostOutdated: true, LatestHost: "0.0.430"})
	if _, err := app.AcknowledgeUpdate(t.Context(), st.ReleaseSince, true); err == nil {
		t.Fatal("the failed save went unnoticed")
	}
	if info, err := app.Boot(t.Context()); err != nil || info.Stage != StageUpdateGate {
		t.Fatalf("boot after the failed save = %+v, %v", info, err)
	}
}

func TestReleaseCheckCanBeTurnedOff(t *testing.T) {
	c, file := preferenceCore(t)
	if err := file.Save(Preferences{}); err != nil {
		t.Fatal(err)
	}
	c.findRelease(t.Context())
	if c.release != nil {
		t.Fatalf("found %+v", c.release)
	}
}
