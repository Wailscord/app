package extension

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"path/filepath"
	"slices"
	"sync"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk"
)

type Host struct {
	reg     *Registry
	m       sdk.Manifest
	dir     string
	ctx     context.Context
	cancel  context.CancelFunc
	log     *slog.Logger
	dataDir string
	started bool

	mu        sync.Mutex
	unsubs    map[int64]func()
	call      CallFunc
	onSetting []func(key string, value any)
	tools     sdk.ToolFunc
	active    bool
	kv        *KV
}

func (h *Host) ID() string { return h.m.ID }

func (h *Host) Context() context.Context { return h.ctx }

func (h *Host) Discord() sdk.Discord {
	if h.ctx.Err() == nil {
		if d := h.reg.discord(); d != nil {
			return d
		}
	}
	return offline{}
}

func (h *Host) Subscribe(id int64, topic string, fn bus.Handler) {
	un := h.reg.opts.Bus.Subscribe(topic, func(ev bus.Event) {
		if h.ctx.Err() == nil {
			fn(ev)
		}
	})
	h.mu.Lock()
	previous := h.unsubs[id]
	if h.ctx.Err() == nil {
		h.unsubs[id] = un
	} else {
		previous = un
	}
	h.mu.Unlock()
	if previous != nil {
		previous()
	}
}

func (h *Host) Unsubscribe(id int64) {
	h.mu.Lock()
	un := h.unsubs[id]
	delete(h.unsubs, id)
	h.mu.Unlock()
	if un != nil {
		un()
	}
}

func (h *Host) Emit(event string, payload any) {
	if h.ctx.Err() == nil {
		h.reg.emit(h.m.ID, event, payload)
	}
}

type CallFunc func(ctx context.Context, method string, args json.RawMessage) (any, error)

func (h *Host) HandleCalls(fn CallFunc) {
	h.mu.Lock()
	if h.ctx.Err() == nil {
		h.call = fn
	}
	h.mu.Unlock()
}

func (h *Host) handler() CallFunc {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.call
}

func (h *Host) invoke(ctx context.Context, provider *Host, call func(context.Context) (any, error)) (any, error) {
	if h.ctx.Err() != nil || provider.ctx.Err() != nil {
		return nil, sdk.ErrNotRunning
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(h.ctx, cancel)
	defer stop()
	if provider != h {
		stopProvider := context.AfterFunc(provider.ctx, cancel)
		defer stopProvider()
	}
	var out any
	err := safeCall(func() error {
		var err error
		out, err = call(ctx)
		return err
	})
	if h.ctx.Err() != nil || provider.ctx.Err() != nil || provider.stopped() {
		return nil, sdk.ErrNotRunning
	}
	return out, err
}

func (h *Host) stopped() bool {
	h.reg.mu.Lock()
	defer h.reg.mu.Unlock()
	e := h.reg.entries[h.m.ID]
	return e == nil || e.host != h
}

func (h *Host) Provide(name string, impl callable) error {
	if !slices.Contains(h.m.Provides, name) {
		return fmt.Errorf("%w: %s", ErrUndeclared, name)
	}
	return h.reg.provide(h, name, impl)
}

func (h *Host) service(name string) service {
	h.reg.mu.Lock()
	defer h.reg.mu.Unlock()
	if h.ctx.Err() != nil {
		return service{}
	}
	return h.serviceLocked(name)
}

func (h *Host) serviceLocked(name string) service {
	s := h.reg.serviceLocked(name)
	if s.owner != nil && !h.acceptsLocked(s.owner) {
		return service{}
	}
	return s
}

func (h *Host) acceptsLocked(provider *Host) bool {
	d, ok := h.m.Dependency(provider.ID())
	return !ok || !d.Optional || d.Version == "" || h.reg.dependencyStateLocked(d).VersionMatches
}

func (h *Host) WatchService(name string, fn func(available bool)) {
	r := h.reg
	r.mu.Lock()
	if h.ctx.Err() != nil {
		r.mu.Unlock()
		return
	}
	w := &watcher{host: h, name: name, fn: fn, pending: []service{h.serviceLocked(name)}}
	r.watchers = append(r.watchers, w)
	r.mu.Unlock()
	r.deliver([]*watcher{w})
}

func (h *Host) CallService(ctx context.Context, name, method string, args json.RawMessage) (any, error) {
	s := h.service(name)
	if s.owner == nil {
		return nil, fmt.Errorf("%w: no extension provides %s", sdk.ErrNotRunning, name)
	}
	return h.invoke(ctx, s.owner, func(ctx context.Context) (any, error) {
		return s.impl.Call(ctx, method, args)
	})
}

func (h *Host) Setting(key string) any { return h.Settings()[key] }

func (h *Host) Settings() map[string]any {
	h.reg.mu.Lock()
	defer h.reg.mu.Unlock()
	if h.reg.entries[h.m.ID] == nil {
		return map[string]any{}
	}
	return h.reg.settingsLocked(h.m.ID, false)
}

func (h *Host) OnSettingChange(fn func(key string, value any)) {
	h.mu.Lock()
	if h.ctx.Err() == nil {
		h.onSetting = append(h.onSetting, fn)
	}
	h.mu.Unlock()
}

func (h *Host) settingChanged(key string, value any) {
	h.mu.Lock()
	fns := slices.Clone(h.onSetting)
	h.mu.Unlock()
	for _, fn := range fns {
		fn(key, value)
	}
}

func (h *Host) KV() *KV {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.kv == nil {
		h.kv = &KV{file: storage.NewFile(filepath.Join(h.dataDir, "storage.json"))}
	}
	return h.kv
}

func (h *Host) setActivity(activity json.RawMessage) error {
	set := h.reg.opts.Activity
	if set == nil {
		return sdk.ErrOffline
	}
	h.mu.Lock()
	h.active = string(activity) != "null"
	h.mu.Unlock()
	return set(h.m.ID, activity)
}

func (h *Host) release() {
	h.mu.Lock()
	unsubs, active := h.unsubs, h.active
	h.unsubs, h.call, h.onSetting, h.tools, h.active = nil, nil, nil, nil, false
	h.mu.Unlock()
	if active {
		if err := h.reg.opts.Activity(h.m.ID, nil); err != nil {
			h.log.Warn("remove activity", "err", err)
		}
	}
	for _, un := range unsubs {
		un()
	}
	h.reg.withdraw(h)
}

type KV struct {
	file *storage.File
}

func (k *KV) Get(key string) (json.RawMessage, error) {
	var m map[string]json.RawMessage
	err := k.file.Load(&m)
	return m[key], err
}

func (k *KV) Set(key string, value json.RawMessage) error {
	m := map[string]json.RawMessage{}
	return k.file.Update(&m, func() error {
		m[key] = value
		return nil
	})
}

func (k *KV) Delete(key string) error {
	m := map[string]json.RawMessage{}
	return k.file.Update(&m, func() error {
		delete(m, key)
		return nil
	})
}
