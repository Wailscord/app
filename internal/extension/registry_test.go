package extension

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"slices"
	"sync"
	"testing"

	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk"
)

type fakeExt struct {
	m       sdk.Manifest
	off     bool
	startFn func(h *Host) error

	mu      sync.Mutex
	started int
	stopped int
}

func (f *fakeExt) start(_ context.Context, h *Host) error {
	f.mu.Lock()
	f.started++
	f.mu.Unlock()
	if f.startFn != nil {
		return f.startFn(h)
	}
	return nil
}

func (f *fakeExt) stop(context.Context) error {
	f.mu.Lock()
	f.stopped++
	f.mu.Unlock()
	return nil
}

func ext(id, version string, deps ...sdk.Dependency) *fakeExt {
	return &fakeExt{m: sdk.Manifest{API: sdk.APIVersion, ID: id, Name: id, Version: version, Requires: deps}}
}

func newTestRegistry(t *testing.T, exts ...*fakeExt) *Registry {
	t.Helper()
	dir := t.TempDir()
	r, err := NewRegistry(Options{DataDir: dir, Config: storage.NewFile(filepath.Join(dir, "extensions.json"))})
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range exts {
		if _, known := r.cfg.Enabled[e.m.ID]; !known {
			r.cfg.Enabled[e.m.ID] = !e.off
		}
		if err := r.add(e.m, "", e); err != nil {
			t.Fatal(err)
		}
	}
	return r
}

func statuses(r *Registry) map[string]Status {
	out := map[string]Status{}
	for _, i := range r.List() {
		out[i.Manifest.ID] = i.Status
	}
	return out
}

func TestStartOrderFollowsDependencies(t *testing.T) {
	var order []string
	rec := func(id string) func(*Host) error {
		return func(*Host) error { order = append(order, id); return nil }
	}
	a := ext("a", "1.0.0", sdk.Dependency{ID: "b"}, sdk.Dependency{ID: "c", Optional: true})
	b := ext("b", "1.0.0", sdk.Dependency{ID: "c"})
	c := ext("c", "1.0.0")
	a.startFn, b.startFn, c.startFn = rec("a"), rec("b"), rec("c")
	r := newTestRegistry(t, a, b, c)
	r.StartAll(t.Context())
	if want := []string{"c", "b", "a"}; !slices.Equal(order, want) {
		t.Fatalf("start order = %v; want %v", order, want)
	}
}

func TestMissingRequiredBlocksOptionalDoesNot(t *testing.T) {
	needsGone := ext("needs", "1.0.0", sdk.Dependency{ID: "gone"})
	optional := ext("optional", "1.0.0", sdk.Dependency{ID: "gone", Optional: true})
	r := newTestRegistry(t, needsGone, optional)
	r.StartAll(t.Context())
	got := statuses(r)
	if got["needs"] != StatusBlocked || got["optional"] != StatusRunning {
		t.Fatalf("statuses = %v; want needs blocked, optional running", got)
	}
}

func TestVersionConstraintBlocks(t *testing.T) {
	dep := ext("dep", "1.4.0")
	user := ext("user", "1.0.0", sdk.Dependency{ID: "dep", Version: "^2.0.0"})
	r := newTestRegistry(t, dep, user)
	r.StartAll(t.Context())
	if s := statuses(r)["user"]; s != StatusBlocked {
		t.Fatalf("user status = %s; want blocked", s)
	}
	info, _ := r.Get("user")
	if info.Dependencies[0].VersionMatches {
		t.Fatal("dependency reported as matching ^2.0.0 at 1.4.0")
	}
}

func TestDisableCascadesToRequiredDependents(t *testing.T) {
	base := ext("base", "1.0.0")
	mid := ext("mid", "1.0.0", sdk.Dependency{ID: "base"})
	top := ext("top", "1.0.0", sdk.Dependency{ID: "mid"})
	soft := ext("soft", "1.0.0", sdk.Dependency{ID: "base", Optional: true})
	r := newTestRegistry(t, base, mid, top, soft)
	r.StartAll(t.Context())
	stopped, err := r.Disable(t.Context(), "base")
	if err != nil {
		t.Fatal(err)
	}
	slices.Sort(stopped)
	if want := []string{"mid", "top"}; !slices.Equal(stopped, want) {
		t.Fatalf("Disable stopped %v; want %v", stopped, want)
	}
	got := statuses(r)
	want := map[string]Status{"base": StatusDisabled, "mid": StatusBlocked, "top": StatusBlocked, "soft": StatusRunning}
	for id, s := range want {
		if got[id] != s {
			t.Errorf("status[%s] = %s; want %s", id, got[id], s)
		}
	}
	if err := r.Enable(t.Context(), "base", false); err != nil {
		t.Fatal(err)
	}
	got = statuses(r)
	for _, id := range []string{"base", "mid", "top"} {
		if got[id] != StatusRunning {
			t.Errorf("after re-enable status[%s] = %s; want running", id, got[id])
		}
	}
}

func TestEnableReportsDisabledDependency(t *testing.T) {
	base := ext("base", "1.0.0")
	base.off = true
	user := ext("user", "1.0.0", sdk.Dependency{ID: "base"})
	user.off = true
	r := newTestRegistry(t, base, user)
	r.StartAll(t.Context())

	err := r.Enable(t.Context(), "user", false)
	var missing *MissingDependenciesError
	if !errors.As(err, &missing) || len(missing.Missing) != 1 || missing.Missing[0].ID != "base" {
		t.Fatalf("Enable(user, false) error = %v; want missing base", err)
	}
	if err := r.Enable(t.Context(), "user", true); err != nil {
		t.Fatalf("Enable(user, true) = %v", err)
	}
	if got := statuses(r); got["base"] != StatusRunning || got["user"] != StatusRunning {
		t.Fatalf("statuses = %v; want both running", got)
	}
}

type inspector struct{}

func (inspector) Call(_ context.Context, method string, _ json.RawMessage) (any, error) {
	return "inspected:" + method, nil
}

func TestOptionalServiceWatch(t *testing.T) {
	provider := ext("provider", "1.0.0")
	provider.m.Provides = []string{"provider.inspect"}
	provider.startFn = func(h *Host) error { return h.Provide("provider.inspect", inspector{}) }

	var mu sync.Mutex
	var seen []bool
	consumer := ext("consumer", "1.0.0", sdk.Dependency{ID: "provider", Optional: true})
	consumer.startFn = func(h *Host) error {
		h.WatchService("provider.inspect", func(ok bool) {
			mu.Lock()
			seen = append(seen, ok)
			mu.Unlock()
		})
		out, err := h.CallService(h.Context(), "provider.inspect", "user", nil)
		if err != nil || out != "inspected:user" {
			t.Errorf("CallService = %v, %v", out, err)
		}
		return nil
	}
	r := newTestRegistry(t, provider, consumer)
	r.StartAll(t.Context())
	if _, err := r.Disable(t.Context(), "provider"); err != nil {
		t.Fatal(err)
	}
	if s := statuses(r)["consumer"]; s != StatusRunning {
		t.Fatalf("consumer status = %s; want running after optional dependency stopped", s)
	}
	if err := r.Enable(t.Context(), "provider", false); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if want := []bool{true, false, true}; !slices.Equal(seen, want) {
		t.Fatalf("watch saw %v; want %v", seen, want)
	}
}

func TestProvideRequiresDeclaration(t *testing.T) {
	e := ext("e", "1.0.0")
	e.startFn = func(h *Host) error { return h.Provide("undeclared", inspector{}) }
	r := newTestRegistry(t, e)
	r.StartAll(t.Context())
	info, _ := r.Get("e")
	if info.Status != StatusFailed {
		t.Fatalf("status = %s; want failed", info.Status)
	}
}

func TestStopRemovesRegistrations(t *testing.T) {
	e := ext("e", "1.0.0")
	e.m.Provides = []string{"svc"}
	e.startFn = func(h *Host) error {
		h.HandleCalls(func(context.Context, string, json.RawMessage) (any, error) { return "pong", nil })
		return h.Provide("svc", inspector{})
	}
	r := newTestRegistry(t, e)
	r.StartAll(t.Context())
	if out, err := r.Call(t.Context(), "e", "ping", nil); err != nil || out != "pong" {
		t.Fatalf("Call = %v, %v", out, err)
	}
	if _, err := r.Disable(t.Context(), "e"); err != nil {
		t.Fatal(err)
	}
	if r.services["svc"].owner != nil {
		t.Fatal("service still registered after stop")
	}
	if _, err := r.Call(t.Context(), "e", "ping", nil); !errors.Is(err, sdk.ErrNotRunning) {
		t.Fatalf("Call after stop error = %v; want sdk.ErrNotRunning", err)
	}
}

func TestSettings(t *testing.T) {
	e := ext("e", "1.0.0")
	e.m.Settings = []sdk.Setting{
		{Key: "on", Label: "On", Type: sdk.SettingBool, Default: true},
		{Key: "mode", Label: "Mode", Type: sdk.SettingSelect, Default: "a", Options: []sdk.SelectOption{{Value: "a"}, {Value: "b"}}},
		{Key: "secret", Label: "Secret", Type: sdk.SettingSecret},
	}
	var changed []string
	e.startFn = func(h *Host) error {
		h.OnSettingChange(func(key string, _ any) { changed = append(changed, key) })
		return nil
	}
	r := newTestRegistry(t, e)
	r.StartAll(t.Context())
	if err := r.SetSetting("e", "mode", "c"); err == nil {
		t.Fatal("SetSetting accepted a value outside the options")
	}
	if err := r.SetSetting("e", "on", "yes"); err == nil {
		t.Fatal("SetSetting accepted a string for a bool")
	}
	if err := r.SetSetting("e", "secret", "hunter2"); err != nil {
		t.Fatal(err)
	}
	info, _ := r.Get("e")
	if info.Settings["secret"] != true || info.Settings["on"] != true || info.Settings["mode"] != "a" {
		t.Fatalf("settings = %v; want masked secret and defaults", info.Settings)
	}
	if !slices.Equal(changed, []string{"secret"}) {
		t.Fatalf("change callbacks = %v", changed)
	}
}

func TestEnabledStatePersists(t *testing.T) {
	dir := t.TempDir()
	cfg := storage.NewFile(filepath.Join(dir, "extensions.json"))
	open := func() *Registry {
		r, err := NewRegistry(Options{Config: cfg})
		if err != nil {
			t.Fatal(err)
		}
		e := ext("e", "1.0.0")
		if err := r.add(e.m, "", e); err != nil {
			t.Fatal(err)
		}
		return r
	}
	r1 := open()
	if err := r1.Enable(t.Context(), "e", false); err != nil {
		t.Fatal(err)
	}
	if s := statuses(open())["e"]; s != StatusStopped {
		t.Fatalf("status after reload = %s; want stopped", s)
	}
	if _, err := r1.Disable(t.Context(), "e"); err != nil {
		t.Fatal(err)
	}
	r2 := open()
	r2.StartAll(t.Context())
	if s := statuses(r2)["e"]; s != StatusDisabled {
		t.Fatalf("status after reload = %s; want disabled", s)
	}
}
