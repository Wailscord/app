package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/internal/updates"
	"github.com/Wailscord/app/sdk/settingsproto"
)

type releases struct {
	calls   atomic.Int32
	offline bool
}

func (r *releases) Fetch(_ context.Context, _, url string, _ http.Header, _ io.Reader) (*http.Response, error) {
	r.calls.Add(1)
	if r.offline {
		return nil, errors.New("offline")
	}
	if !strings.Contains(url, "/manifests/") {
		return nil, fmt.Errorf("unexpected request %s", url)
	}
	body := `{"full":{"host_version":[0,0,428]},"metadata_version":101400}`
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
}

func TestSnapshotAfterSignInAndReconnect(t *testing.T) {
	sess, err := session.New(session.Options{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	app := AppService{c: &Core{sess: sess}}
	if _, err := app.Snapshot(); !errors.Is(err, session.ErrNotLoggedIn) {
		t.Fatalf("snapshot before READY = %v, want not logged in", err)
	}
	settings, err := settingsproto.Encode(&settingsproto.PreloadedUserSettings{
		Versions: &settingsproto.Versions{ClientVersion: 14},
	})
	if err != nil {
		t.Fatal(err)
	}
	ready := json.RawMessage(`{"user":{"id":"42"},"user_settings_proto":"` + settings + `"}`)
	st := sess.State()
	if err := st.ApplyGateway("READY", ready, 1); err != nil {
		t.Fatal(err)
	}
	if err := st.ApplyGateway("CALL_CREATE", json.RawMessage(`{"channel_id":"5","ringing":["42"]}`), 8); err != nil {
		t.Fatal(err)
	}
	if err := st.Apply("USER_UPDATE", json.RawMessage(`{"id":"42","username":"updated"}`)); err != nil {
		t.Fatal(err)
	}
	snap, err := app.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Seq   int64 `json:"gateway_seq"`
		Calls []struct {
			Incoming bool `json:"incoming"`
		} `json:"cached_calls"`
	}
	if err := json.Unmarshal(snap, &doc); err != nil {
		t.Fatal(err)
	}
	if doc.Seq != 8 || len(doc.Calls) != 1 || !doc.Calls[0].Incoming {
		t.Fatalf("snapshot lost the incoming call at sequence 8: %+v", doc)
	}
	if err := st.ApplyGateway("READY", ready, 1); err != nil {
		t.Fatal(err)
	}
	reconnected, err := app.c.withAccountSettings(ready)
	if err != nil {
		t.Fatal(err)
	}
	for _, data := range []json.RawMessage{snap, reconnected} {
		var prefs struct {
			Settings struct {
				Versions struct {
					Client int `json:"clientVersion"`
				} `json:"versions"`
			} `json:"user_settings"`
		}
		if err := json.Unmarshal(data, &prefs); err != nil || prefs.Settings.Versions.Client != 14 {
			t.Fatalf("missing decoded preferences: %+v, %v", prefs, err)
		}
	}
}

func TestStreamToolsAtBoot(t *testing.T) {
	b := &bus.Bus{}
	sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	core := NewCore(Options{Bus: b, Session: sess})
	core.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelHostChanged})
	app := AppService{c: core}
	first, err := app.Boot(t.Context())
	if err != nil || first.StreamTools.Revision != 0 {
		t.Fatalf("boot without an observer = %+v, %v", first.StreamTools, err)
	}
	core.SetStreamToolCount(1)
	active, err := app.Boot(t.Context())
	if err != nil || active.StreamTools.Count != 1 || active.StreamTools.Revision == 0 {
		t.Fatalf("boot with a running streaming app = %+v, %v", active.StreamTools, err)
	}
	core.SetStreamToolCount(0)
	stopped, err := app.Boot(t.Context())
	if err != nil || stopped.StreamTools.Count != 0 || stopped.StreamTools.Revision <= active.StreamTools.Revision {
		t.Fatalf("boot after exit = %+v, %v", stopped.StreamTools, err)
	}
}

func TestBootWaitsForExtensions(t *testing.T) {
	b := &bus.Bus{}
	sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	core := NewCore(Options{Bus: b, Session: sess})
	core.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelHostChanged})
	synctest.Test(t, func(t *testing.T) {
		started := make(chan struct{})
		core.extensions.Go(func() { <-started })
		booted := false
		go func() {
			if _, err := (&AppService{c: core}).Boot(t.Context()); err != nil {
				t.Error(err)
			}
			booted = true
		}()
		synctest.Wait()
		if booted {
			t.Fatal("sign-in began before the extensions had started")
		}
		close(started)
		synctest.Wait()
		if !booted {
			t.Fatal("sign-in did not continue after the extensions had started")
		}
	})
}

func TestReleaseGateBeforeKeychain(t *testing.T) {
	locked := errors.New("keychain locked")
	t.Cleanup(storage.MockKeychain(locked))
	for _, tc := range []struct {
		name    string
		offline bool
	}{
		{"new desktop client", false},
		{"release source unavailable", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			b := &bus.Bus{}
			sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
			if err != nil {
				t.Fatal(err)
			}
			upstream := &releases{offline: tc.offline}
			checker := updates.New(upstream, updates.Target{HostVersion: "0.0.427"}, updates.Options{SkipInstalled: true})
			core := NewCore(Options{Bus: b, Session: sess, Updates: checker})
			app := AppService{c: core}
			ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
			done := make(chan struct{})
			go func() {
				defer close(done)
				core.RunUpdateChecks(ctx)
			}()
			defer func() {
				cancel()
				<-done
			}()
			var checkedAt time.Time
			for range 2 {
				info, err := app.Boot(ctx)
				if err != nil || info.Stage != StageUpdateGate || info.Update == nil || sess.LoggedIn() {
					t.Fatalf("Boot before consent = %+v, %v", info, err)
				}
				checkedAt = info.Update.ReleaseSince
				if tc.offline != (len(info.Update.Errors) == 1) || !tc.offline && info.Update.Level != updates.LevelHostChanged {
					t.Fatalf("unexpected release status: %+v", info.Update)
				}
			}
			if got := upstream.calls.Load(); got != 1 {
				t.Errorf("release requests = %d, want one", got)
			}
			next := updates.Status{CheckedAt: checkedAt.Add(time.Hour), Level: updates.LevelHostChanged, LatestHost: "0.0.429"}
			core.recordUpdate(next)
			if info, err := app.AcknowledgeUpdate(ctx, checkedAt, false); err != nil || info.Stage != StageUpdateGate || info.Update.LatestHost != next.LatestHost {
				t.Fatalf("stale confirmation skipped the new release: %+v, %v", info, err)
			}
			if _, err := app.AcknowledgeUpdate(ctx, next.CheckedAt, false); !errors.Is(err, locked) {
				t.Errorf("AcknowledgeUpdate error = %v, want the keychain error", err)
			}
			next.CheckedAt = next.CheckedAt.Add(time.Hour)
			next.LatestHost = "0.0.430"
			core.recordUpdate(next)
			if info, err := app.Boot(ctx); err != nil || info.Stage != StageUpdateGate {
				t.Fatalf("previous consent covered another release: %+v, %v", info, err)
			}
		})
	}
}

func TestReleaseConsentFollowsInstalledAndRequiredVersions(t *testing.T) {
	locked := errors.New("keychain locked")
	t.Cleanup(storage.MockKeychain(locked))
	sess, err := session.New(session.Options{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	core := NewCore(Options{Bus: &bus.Bus{}, Session: sess})
	app := AppService{c: core}
	check := updates.Status{
		Level: updates.LevelHostChanged, CheckedAt: time.Now(), LatestHost: "0.0.428",
		LocalHostAhead: true,
		Installed:      &updates.Installed{HostVersion: "0.0.429"},
	}
	first := core.recordUpdate(check)
	check.CheckedAt = check.CheckedAt.Add(time.Hour)
	installed := *check.Installed
	installed.LatestHostVersion = "0.0.430"
	check.Installed = &installed
	core.recordUpdate(check)
	if _, err := app.AcknowledgeUpdate(t.Context(), first.ReleaseSince, false); !errors.Is(err, locked) {
		t.Fatalf("cached manifest invalidated the displayed release: %v", err)
	}
	for _, change := range []func(*updates.Status){
		func(s *updates.Status) { s.Installed.HostVersion = "0.0.430" },
		func(s *updates.Status) { s.LatestNativeBuild++ },
		func(s *updates.Status) { s.LatestHostSHA256 = strings.Repeat("a", 64) },
		func(s *updates.Status) { s.LatestHostSHA256 = strings.Repeat("b", 64) },
		func(s *updates.Status) { s.LatestModules = map[string]updates.Module{"discord_voice": {Version: 2}} },
		func(s *updates.Status) { s.LatestModules = map[string]updates.Module{"discord_voice": {Version: 3}} },
		func(s *updates.Status) { s.Installed.Modules = map[string]int{"discord_voice": 4} },
		func(s *updates.Status) { s.HostRequired = true },
		func(s *updates.Status) { s.Errors = []string{"offline"} },
	} {
		next := check
		next.Installed = new(*check.Installed)
		next.CheckedAt = check.CheckedAt.Add(time.Hour)
		change(&next)
		current := core.recordUpdate(next)
		info, err := app.AcknowledgeUpdate(t.Context(), first.ReleaseSince, false)
		if err != nil || info.Stage != StageUpdateGate || info.Update.ReleaseSince != current.CheckedAt {
			t.Fatalf("a stale acknowledgement accepted %+v: %+v, %v", next, info, err)
		}
		if _, err := app.AcknowledgeUpdate(t.Context(), current.ReleaseSince, false); !errors.Is(err, locked) {
			t.Fatalf("new release was not accepted: %v", err)
		}
		first, check = current, next
	}
}

func TestModulePatchRequiresFreshConsent(t *testing.T) {
	locked := errors.New("keychain locked")
	t.Cleanup(storage.MockKeychain(locked))
	sess, err := session.New(session.Options{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	core := NewCore(Options{Bus: &bus.Bus{}, Session: sess})
	app := AppService{c: core}
	patch := updates.Status{
		Level: updates.LevelHostChanged, CheckedAt: time.Now(), LatestHost: "0.0.427",
		Pinned:        updates.Target{HostVersion: "0.0.427"},
		ModuleChanges: []string{"discord_desktop_core"},
		Installed:     &updates.Installed{HostVersion: "0.0.427", Modules: map[string]int{"discord_desktop_core": 2}},
	}
	first := core.recordUpdate(patch)
	if info, err := app.Boot(t.Context()); err != nil || info.Stage != StageUpdateGate {
		t.Fatalf("Boot with an installed module patch = %+v, %v", info, err)
	}
	if _, err := app.AcknowledgeUpdate(t.Context(), first.ReleaseSince, false); !errors.Is(err, locked) {
		t.Fatalf("confirmed patch did not resume keychain lookup: %v", err)
	}
	patch.CheckedAt = patch.CheckedAt.Add(time.Hour)
	patch.Installed = &updates.Installed{HostVersion: "0.0.427", Modules: map[string]int{"discord_desktop_core": 2, "discord_rpc": 1}}
	core.recordUpdate(patch)
	if _, err := app.Boot(t.Context()); !errors.Is(err, locked) {
		t.Fatalf("installing an unchanged optional module revoked consent: %v", err)
	}
	patch.CheckedAt = patch.CheckedAt.Add(time.Hour)
	patch.Installed = &updates.Installed{HostVersion: "0.0.427", Modules: map[string]int{"discord_desktop_core": 3, "discord_rpc": 1}}
	core.recordUpdate(patch)
	info, err := app.AcknowledgeUpdate(t.Context(), first.ReleaseSince, false)
	if err != nil || info.Stage != StageUpdateGate || info.Update.ReleaseSince != patch.CheckedAt {
		t.Fatalf("prior consent accepted a different patch: %+v, %v", info, err)
	}
}

func TestUpdateInterruptsSignIn(t *testing.T) {
	locked := errors.New("keychain locked")
	t.Cleanup(storage.MockKeychain(locked))
	sess, err := session.New(session.Options{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	core := NewCore(Options{Bus: &bus.Bus{}, Session: sess})
	app := AppService{c: core}
	ctx := t.Context()
	if _, err := app.LoginWithToken(ctx, "pending", ""); !errors.Is(err, errUpdateGate) {
		t.Fatalf("login before the initial check: %v", err)
	}
	if _, err := app.SavedAccounts(); !errors.Is(err, errUpdateGate) {
		t.Fatalf("account picker before the initial check: %v", err)
	}
	now := time.Now()
	core.recordUpdate(updates.Status{CheckedAt: now, Level: updates.LevelNone})
	attempt, err := core.beginLogin("", "")
	if err != nil {
		t.Fatal(err)
	}
	qr, cancel := context.WithCancel(ctx)
	defer cancel()
	core.remoteCancel = cancel
	warning := core.recordUpdate(updates.Status{CheckedAt: now.Add(time.Hour), Level: updates.LevelHostChanged, LatestHost: "0.0.428"})
	if qr.Err() == nil {
		t.Fatal("the old QR sign-in remained active")
	}
	if err := app.SwitchAccount(ctx, "", "20"); !errors.Is(err, errUpdateGate) {
		t.Fatalf("account switch with an unconfirmed release: %v", err)
	}
	if _, err := app.BeginAddAccount(ctx, "10"); !errors.Is(err, errUpdateGate) {
		t.Fatalf("add account with an unconfirmed release: %v", err)
	}
	if err := app.StartRemoteAuth("", "panel"); !errors.Is(err, errUpdateGate) {
		t.Fatalf("QR login with an unconfirmed release: %v", err)
	}
	if _, err := app.LoginWithToken(ctx, "blocked", ""); !errors.Is(err, errUpdateGate) {
		t.Fatalf("token login with an unconfirmed release: %v", err)
	}
	if _, err := app.Login(ctx, "", "", nil, "", false); !errors.Is(err, errUpdateGate) {
		t.Fatalf("password login with an unconfirmed release: %v", err)
	}
	if _, err := app.SubmitMFA(ctx, "", "", "", "", nil); !errors.Is(err, errUpdateGate) {
		t.Fatalf("MFA with an unconfirmed release: %v", err)
	}
	if _, err := app.SendMFASMS(ctx, "", "", nil); !errors.Is(err, errUpdateGate) {
		t.Fatalf("SMS with an unconfirmed release: %v", err)
	}
	if _, err := app.AcknowledgeUpdate(ctx, warning.ReleaseSince, false); !errors.Is(err, locked) {
		t.Fatalf("confirmation did not resume keychain lookup: %v", err)
	}
	late := session.LoginResult{Token: "stale"}
	if _, err := core.finishLogin(ctx, attempt, late); !errors.Is(err, context.Canceled) {
		t.Fatalf("stale login: got %v, want context.Canceled", err)
	}
	if _, err := app.LoginWithToken(qr, "cancelled", ""); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled login: got %v, want context.Canceled", err)
	}
	if _, err := app.LoginWithToken(ctx, "fresh", ""); !errors.Is(err, locked) {
		t.Fatalf("fresh login: got %v, want %v", err, locked)
	}
	if _, err := app.LoginWithToken(ctx, "fresh", "closed dialog"); !errors.Is(err, context.Canceled) {
		t.Fatalf("login from a closed dialog: got %v, want context.Canceled", err)
	}
	for _, token := range []string{"", "a b", "a\r\nX-Other: b", "a\u00a0b"} {
		if r, err := app.LoginWithToken(ctx, token, ""); err != nil || r.Done || r.Error == "" {
			t.Fatalf("token %q = %+v, %v; want a message", token, r, err)
		}
	}
}

func TestQRPanelCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	app := AppService{c: &Core{addPrompt: "prompt", remotePanel: "current", remoteCancel: cancel}}
	app.CancelRemoteAuth("prompt", "previous")
	app.CancelRemoteAuth("previous", "current")
	if ctx.Err() != nil {
		t.Fatal("late cleanup cancelled a replacement QR panel")
	}
	app.CancelRemoteAuth("prompt", "current")
	if ctx.Err() == nil {
		t.Fatal("hidden QR panel kept its login active")
	}
}

func TestQRRetryAfterInterruption(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		var stages []string
		var starts []time.Duration
		start := time.Now()
		run := func(publish func(session.RemoteAuthEvent)) error {
			starts = append(starts, time.Since(start))
			switch len(starts) {
			case 7:
				publish(session.RemoteAuthEvent{Stage: "qr", URL: "private"})
				publish(session.RemoteAuthEvent{Stage: "scanned", User: &session.RemoteAuthUser{ID: "123"}})
			case 8:
				publish(session.RemoteAuthEvent{Stage: "cancelled"})
				return nil
			case 9:
				time.AfterFunc(time.Second, cancel)
			default:
				if len(starts) > 9 {
					t.Fatal("retry after closing the panel")
				}
			}
			return errors.New("private connection details")
		}
		watchRemoteAuth(ctx, run, func(event session.RemoteAuthEvent) {
			stages = append(stages, event.Stage)
			if event.Stage == "error" && event != (session.RemoteAuthEvent{Stage: "error"}) {
				t.Fatal("retry exposed the previous scan or connection details")
			}
		}, func() float64 { return 0.5 })
		if got := strings.Join(stages, " "); got != "error error error error error error qr scanned error cancelled error" {
			t.Fatalf("QR progress: %s", got)
		}
		for i, seconds := range []int{3, 6, 12, 24, 30, 30, 3, 0} {
			if d := starts[i+1] - starts[i]; d != time.Duration(seconds)*time.Second {
				t.Errorf("retry %d: waited %s, want %ds", i+1, d, seconds)
			}
		}
	})
}

func TestCancelledLoginChallenge(t *testing.T) {
	sess, err := session.New(session.Options{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	core := NewCore(Options{Bus: &bus.Bus{}, Session: sess})
	core.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	app := AppService{c: core}
	ctx := t.Context()
	attempt, err := core.beginLogin("", "")
	if err != nil {
		t.Fatal(err)
	}
	verify := func(ticket string) loginAttempt {
		t.Helper()
		challenge := &session.MFAChallenge{Ticket: ticket, LoginInstanceID: "private-instance", Methods: []string{"totp"}}
		reply, err := core.finishLogin(ctx, attempt, session.LoginResult{MFA: challenge})
		if err != nil || reply.MFA == nil || reply.MFA.Ticket != ticket {
			t.Fatalf("missing MFA ticket: %v", err)
		}
		raw, err := json.Marshal(reply)
		if err != nil || strings.Contains(string(raw), "private-instance") {
			t.Fatalf("MFA instance exposed to the renderer: %v", err)
		}
		a, err := core.beginLogin("", ticket)
		if err != nil {
			t.Fatal(err)
		}
		return a
	}
	qr, cancel := context.WithCancel(ctx)
	defer cancel()
	core.remoteCancel = cancel
	passwordGuard, err := core.loginCaptchaGuard("", "")
	if err != nil || !passwordGuard() {
		t.Fatalf("signed-out challenge denied: %v", err)
	}
	if _, err := core.loginCaptchaGuard("stale-account-dialog", ""); !errors.Is(err, context.Canceled) {
		t.Fatal("foreign add-account prompt could start verification")
	}
	old := verify("first")
	if qr.Err() == nil {
		t.Fatal("QR sign-in stayed active during verification")
	}
	if err := app.StartRemoteAuth("", "panel"); !errors.Is(err, context.Canceled) {
		t.Fatalf("QR sign-in restarted during verification: %v", err)
	}
	firstGuard, err := core.loginCaptchaGuard("", "first")
	if err != nil || !firstGuard() || passwordGuard() {
		t.Fatal("verification lease did not follow the MFA step")
	}
	current := verify("second")
	secondGuard, err := core.loginCaptchaGuard("", "second")
	if err != nil || !secondGuard() || firstGuard() {
		t.Fatal("MFA challenge replacement did not retire the previous lease")
	}
	app.CancelMFA("first", "")
	app.CancelMFA("second", "old dialog")
	if _, err := core.beginLogin("", "second"); err != nil {
		t.Fatalf("stale cancellation interrupted the new challenge: %v", err)
	}
	if _, err := app.SendMFASMS(ctx, "second", "", nil); !errors.Is(err, errChallengeExpired) {
		t.Fatalf("SMS was unavailable for this login: %v", err)
	}
	if _, err := app.SubmitMFA(ctx, "second", "backup", "12345678", "", nil); !errors.Is(err, errChallengeExpired) {
		t.Fatalf("backup codes were unavailable for this login: %v", err)
	}
	if _, err := app.SendMFASMS(ctx, "first", "", nil); !errors.Is(err, errChallengeExpired) {
		t.Fatalf("superseded challenge: %v", err)
	}
	if _, err := core.finishLogin(ctx, old, session.LoginResult{Token: "superseded"}); !errors.Is(err, context.Canceled) {
		t.Fatalf("late result after new challenge: %v", err)
	}
	if _, err := core.finishLogin(ctx, current, session.LoginResult{Captcha: json.RawMessage(`{"captcha_key":["required"]}`)}); err != nil {
		t.Fatal(err)
	}
	if retry, err := core.beginLogin("", "second"); err != nil || retry.challenge != current.challenge {
		t.Fatal("a CAPTCHA on MFA discarded the originating ticket")
	}
	app.CancelMFA("second", "")
	if secondGuard() {
		t.Fatal("verification stayed authorized after leaving the MFA step")
	}
	if _, err := core.beginLogin("", "second"); !errors.Is(err, errChallengeExpired) {
		t.Fatalf("challenge still valid after going back: %v", err)
	}
	if _, err := core.finishLogin(ctx, current, session.LoginResult{Token: "late"}); !errors.Is(err, context.Canceled) {
		t.Fatalf("late result after going back: %v", err)
	}
	next := verify("third")
	core.recordUpdate(updates.Status{CheckedAt: time.Now().Add(time.Hour), Level: updates.LevelHostChanged})
	if _, err := core.finishLogin(ctx, next, session.LoginResult{Token: "blocked"}); !errors.Is(err, context.Canceled) {
		t.Fatalf("late result after a new release: %v", err)
	}
}

func TestUpdateNoticeIgnoresLateResults(t *testing.T) {
	b := &bus.Bus{}
	sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	core := NewCore(Options{Bus: b, Session: sess})
	var notices []updates.Level
	b.Subscribe(TopicUpdate, func(e bus.Event) {
		notices = append(notices, e.Payload.(updates.Status).Level)
	})
	now := time.Now()
	core.recordUpdate(updates.Status{CheckedAt: now, Level: updates.LevelNone})
	core.recordUpdate(updates.Status{CheckedAt: now.Add(time.Hour), Level: updates.LevelHostChanged})
	late := core.recordUpdate(updates.Status{CheckedAt: now.Add(time.Second), Level: updates.LevelNone})
	if late.Level != updates.LevelHostChanged {
		t.Errorf("late result would clear the newer notice: %+v", late)
	}
	core.recordUpdate(late)
	if len(notices) != 1 || notices[0] != updates.LevelHostChanged {
		t.Fatalf("release notices = %v, want only the update", notices)
	}
}
