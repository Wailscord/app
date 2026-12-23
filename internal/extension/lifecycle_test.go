package extension

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk"
)

func TestRequiredOrderWinsOverOptionalCycle(t *testing.T) {
	a := ext("a", "1.0.0", sdk.Dependency{ID: "c", Optional: true})
	b := ext("b", "1.0.0", sdk.Dependency{ID: "a"})
	c := ext("c", "1.0.0", sdk.Dependency{ID: "b"})
	var events []string
	r := newTestRegistry(t, c, b, a)
	r.opts.Emit = func(_, _ string, payload any) {
		info := payload.(Info)
		events = append(events, info.Manifest.ID+":"+string(info.Status))
	}
	r.StartAll(t.Context())
	if !slices.Equal(events, []string{"a:running", "b:running", "c:running"}) {
		t.Fatalf("startup = %v", events)
	}
	events = nil
	if err := r.Restart(t.Context(), "a"); err != nil {
		t.Fatal(err)
	}
	want := []string{"c:blocked", "b:blocked", "a:stopped", "a:running", "b:running", "c:running"}
	if !slices.Equal(events, want) {
		t.Fatalf("restart = %v, want %v", events, want)
	}
	stopped, err := r.Disable(t.Context(), "a")
	if err != nil || !slices.Equal(stopped, []string{"c", "b"}) {
		t.Fatalf("disable = %v, %v", stopped, err)
	}
}

func TestEnablePreflightsEveryRequiredEdge(t *testing.T) {
	for _, cycle := range []bool{false, true} {
		shared := ext("shared", "1.0.0")
		left := ext("left", "1.0.0", sdk.Dependency{ID: "shared", Version: "^1"})
		right := ext("right", "1.0.0", sdk.Dependency{ID: "shared", Version: "^2"})
		root := ext("root", "1.0.0", sdk.Dependency{ID: "left"}, sdk.Dependency{ID: "right"})
		problem := "shared ^2"
		if cycle {
			right.m.Requires = []sdk.Dependency{{ID: "root"}}
			problem = "root -> right -> root"
		}
		for _, e := range []*fakeExt{root, left, right, shared} {
			e.off = true
		}
		r := newTestRegistry(t, shared, root, left, right)
		err := r.Enable(t.Context(), "root", true)
		if err == nil || !strings.Contains(err.Error(), problem) {
			t.Fatalf("Enable error = %v, want %q", err, problem)
		}
		for _, info := range r.List() {
			if info.Enabled || info.Status != StatusDisabled {
				t.Errorf("invalid plan partially enabled %s", info.Manifest.ID)
			}
		}
	}
}

func TestFailedProviderNeverPublishesService(t *testing.T) {
	provider := ext("source", "1.0.0")
	provider.m.Provides = []string{"source.read"}
	provider.off = true
	var host *Host
	provider.startFn = func(h *Host) error {
		host = h
		if err := h.Provide("source.read", inspector{}); err != nil {
			t.Fatal(err)
		}
		if provider.started == 1 {
			return errors.New("bad configuration")
		}
		return nil
	}
	var seen []bool
	optional := ext("optional", "1.0.0", sdk.Dependency{ID: "source", Optional: true})
	optional.startFn = func(h *Host) error {
		h.WatchService("source.read", func(available bool) { seen = append(seen, available) })
		return nil
	}
	required := ext("required", "1.0.0", sdk.Dependency{ID: "source"})
	r := newTestRegistry(t, provider, optional, required)
	r.StartAll(t.Context())
	if err := r.Enable(t.Context(), "source", false); err == nil {
		t.Fatal("initial start should fail")
	}
	failed := host
	if err := r.Restart(t.Context(), "source"); err != nil {
		t.Fatal(err)
	}
	if got := statuses(r); got["required"] != StatusRunning || optional.started != 1 || !slices.Equal(seen, []bool{false, true}) {
		t.Fatalf("recovery = %v, optional starts = %d, service events = %v", got, optional.started, seen)
	}
	if err := failed.Provide("source.read", inspector{}); !errors.Is(err, sdk.ErrNotRunning) {
		t.Fatalf("retired provider replaced service: %v", err)
	}
	r.backendFailed(failed, errors.New("late exit"))
	if r.services["source.read"].owner == nil || statuses(r)["required"] != StatusRunning {
		t.Fatal("late failure stopped the new provider")
	}
}

func TestOptionalVersionMismatchHidesIncompatibleService(t *testing.T) {
	provider := ext("source", "2.1.0")
	provider.m.Provides = []string{"source.read"}
	provider.startFn = func(h *Host) error { return h.Provide("source.read", inspector{}) }
	consumer := ext("reader", "1.0.0", sdk.Dependency{ID: "source", Version: "^1", Optional: true})
	var events []bool
	consumer.startFn = func(h *Host) error {
		h.WatchService("source.read", func(available bool) { events = append(events, available) })
		if h.service("source.read").owner != nil {
			t.Error("incompatible service available to reader")
		}
		if _, err := h.CallService(t.Context(), "source.read", "inspect", nil); err == nil {
			t.Error("called incompatible service")
		}
		return nil
	}
	r := newTestRegistry(t, provider, consumer)
	r.StartAll(t.Context())
	if err := r.Restart(t.Context(), "source"); err != nil {
		t.Fatal(err)
	}
	if statuses(r)["reader"] != StatusRunning || !slices.Equal(events, []bool{false}) {
		t.Fatalf("reader state = %s, events = %v", statuses(r)["reader"], events)
	}
}

func TestStopRetiresInflightCallsAndQueuedEvents(t *testing.T) {
	e := ext("worker", "1.0.0")
	entered := make(chan struct{})
	e.startFn = func(h *Host) error {
		h.HandleCalls(func(ctx context.Context, _ string, _ json.RawMessage) (any, error) {
			close(entered)
			<-ctx.Done()
			return "old result", nil
		})
		h.Subscribe(1, "queued", func(bus.Event) { t.Error("retired subscription received a queued event") })
		return nil
	}
	r := newTestRegistry(t, e)
	r.opts.Bus.Subscribe("queued", func(bus.Event) {
		if err := r.Restart(t.Context(), "worker"); err != nil {
			t.Fatal(err)
		}
	})
	r.StartAll(t.Context())
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		out, err := r.Call(ctx, "worker", "wait", nil)
		if out != nil {
			t.Errorf("stale result = %v", out)
		}
		done <- err
	}()
	select {
	case <-entered:
	case err := <-done:
		t.Fatalf("failed to start call: %v", err)
	}
	r.opts.Bus.Publish("queued", nil)
	if err := <-done; !errors.Is(err, sdk.ErrNotRunning) || ctx.Err() != nil {
		t.Fatalf("call after restart = %v, caller context = %v", err, ctx.Err())
	}
}

func TestFailedConfigWriteLeavesRunningStateIntact(t *testing.T) {
	e := ext("worker", "1.0.0")
	e.m.Settings = []sdk.Setting{{Key: "active", Label: "Active", Type: sdk.SettingBool, Default: true}}
	r := newTestRegistry(t, e)
	r.StartAll(t.Context())
	file := filepath.Join(t.TempDir(), "file")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	r.opts.Config = storage.NewFile(filepath.Join(file, "settings.json"))
	if _, err := r.Disable(t.Context(), "worker"); err == nil {
		t.Fatal("disable succeeded without saving")
	}
	if err := r.SetSetting("worker", "active", false); err == nil {
		t.Fatal("setting changed without saving")
	}
	info, _ := r.Get("worker")
	if !info.Enabled || info.Status != StatusRunning || info.Settings["active"] != true {
		t.Fatalf("after write failure: %+v", info)
	}
}
