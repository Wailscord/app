package extension

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"maps"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk"
)

const stopTimeout = 10 * time.Second

type Options struct {
	Bus        *bus.Bus
	DataDir    string
	Dir        string
	CacheDir   string
	AppVersion string
	Config     *storage.File
	Logger     *slog.Logger
	Discord    sdk.Discord
	Emit       func(ext, event string, payload any)
	Activity   func(ext string, activity json.RawMessage) error
}

type config struct {
	Enabled  map[string]bool           `json:"enabled"`
	Settings map[string]map[string]any `json:"settings"`
	Repos    map[string]string         `json:"repos,omitempty"`
}

type entry struct {
	run    runner
	m      sdk.Manifest
	dir    string
	status Status
	err    error
	host   *Host
	loaded int64
	size   int64
}

type service struct {
	owner *Host
	impl  callable
}

type watcher struct {
	host    *Host
	name    string
	fn      func(available bool)
	pending []service
}

type Registry struct {
	opts Options
	log  *slog.Logger

	lifecycle sync.Mutex
	mu        sync.Mutex
	entries   map[string]*entry
	ordered   []string
	cfg       config
	services  map[string]service
	watchers  []*watcher
	window    windowCalls

	toolWatchers []toolWatcher
}

func NewRegistry(o Options) (*Registry, error) {
	if o.Bus == nil {
		o.Bus = &bus.Bus{}
	}
	log := cmp.Or(o.Logger, slog.Default()).With("component", "extensions")
	r := &Registry{
		opts:     o,
		log:      log,
		entries:  map[string]*entry{},
		services: map[string]service{},
		cfg:      config{Enabled: map[string]bool{}, Settings: map[string]map[string]any{}},
	}
	if o.Config != nil {
		if err := o.Config.Load(&r.cfg); err != nil {
			return nil, err
		}
		if r.cfg.Enabled == nil {
			r.cfg.Enabled = map[string]bool{}
		}
		if r.cfg.Settings == nil {
			r.cfg.Settings = map[string]map[string]any{}
		}
	}
	return r, nil
}

func (r *Registry) add(m sdk.Manifest, dir string, run runner) error {
	if err := m.Validate(); err != nil {
		return fmt.Errorf("extension %q: %w", m.ID, err)
	}
	e := newEntry(m, dir, run)
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.entries[m.ID]; ok {
		return fmt.Errorf("extension %q is already installed", m.ID)
	}
	if err := supported(m); err != nil {
		e.status, e.err = StatusUnsupported, err
	} else if !r.cfg.Enabled[m.ID] {
		e.status = StatusDisabled
	}
	r.entries[m.ID] = e
	r.ordered = nil
	return nil
}

func supported(m sdk.Manifest) error {
	if m.API > sdk.APIVersion {
		return fmt.Errorf("%w: update Wailscord to use it", ErrUnsupported)
	}
	if !m.Supports(sdk.PlatformOf(runtime.GOOS)) {
		return fmt.Errorf("%w: it doesn't support this system", ErrUnsupported)
	}
	return nil
}

func (r *Registry) discord() sdk.Discord {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.opts.Discord
}

func (r *Registry) StartAll(ctx context.Context) {
	r.lifecycle.Lock()
	defer r.lifecycle.Unlock()
	r.startEnabled(ctx)
}

func (r *Registry) startEnabled(ctx context.Context) {
	for _, id := range r.order() {
		if r.isEnabled(id) {
			if err := r.start(ctx, id); err != nil {
				r.log.Warn("extension did not start", "id", id, "err", err)
			}
		}
	}
}

func (r *Registry) StopAll(ctx context.Context) {
	r.lifecycle.Lock()
	defer r.lifecycle.Unlock()
	for _, id := range slices.Backward(r.order()) {
		r.stop(ctx, id, StatusStopped, nil)
	}
}

func (r *Registry) Enable(ctx context.Context, id string, withDeps bool) error {
	r.lifecycle.Lock()
	defer r.lifecycle.Unlock()

	r.mu.Lock()
	plan, err := r.enablePlanLocked(id, withDeps)
	if err == nil {
		err = r.setEnabledLocked(plan, true)
	}
	r.mu.Unlock()
	if err != nil {
		return err
	}
	return r.startPlan(ctx, plan)
}

func (r *Registry) startPlan(ctx context.Context, plan map[string]bool) error {
	var firstErr error
	for _, id := range r.order() {
		if !plan[id] && r.status(id) != StatusBlocked {
			continue
		}
		if err := r.start(ctx, id); err != nil {
			if !plan[id] {
				r.log.Debug("could not resume extension", "id", id, "err", err)
			} else if firstErr == nil {
				firstErr = err
			}
		}
	}
	return firstErr
}

func (r *Registry) Disable(ctx context.Context, id string) ([]string, error) {
	r.lifecycle.Lock()
	defer r.lifecycle.Unlock()
	r.mu.Lock()
	err := r.setEnabledLocked(map[string]bool{id: true}, false)
	r.mu.Unlock()
	if err != nil {
		return nil, err
	}
	stopped := r.stopDependents(ctx, id)
	r.stop(ctx, id, StatusDisabled, nil)
	return stopped, nil
}

func (r *Registry) setEnabledLocked(ids map[string]bool, enabled bool) error {
	var next map[string]bool
	for id := range ids {
		e := r.entries[id]
		if e == nil {
			return fmt.Errorf("%w: %s", ErrUnknownExtension, id)
		}
		if enabled && e.status == StatusUnsupported {
			return e.err
		}
		if r.cfg.Enabled[id] != enabled {
			if next == nil {
				next = maps.Clone(r.cfg.Enabled)
			}
			next[id] = enabled
		}
	}
	if next == nil {
		return nil
	}
	cfg := r.cfg
	cfg.Enabled = next
	if err := r.saveConfigLocked(cfg); err != nil {
		return err
	}
	for id := range ids {
		if enabled && r.entries[id].status == StatusDisabled {
			r.entries[id].status = StatusStopped
		}
	}
	return nil
}

func (r *Registry) Restart(ctx context.Context, id string) error {
	r.lifecycle.Lock()
	defer r.lifecycle.Unlock()
	switch r.status(id) {
	case "":
		return fmt.Errorf("%w: %s", ErrUnknownExtension, id)
	case StatusDisabled:
		return nil
	}
	r.stopDependents(ctx, id)
	r.stop(ctx, id, StatusStopped, nil)
	return r.startPlan(ctx, map[string]bool{id: true})
}

func (r *Registry) backendFailed(h *Host, err error) {
	r.lifecycle.Lock()
	defer r.lifecycle.Unlock()
	id := h.ID()
	r.mu.Lock()
	e := r.entries[id]
	current := e != nil && e.host == h
	r.mu.Unlock()
	if !current {
		return
	}
	r.stopDependents(h.ctx, id)
	r.stop(h.ctx, id, StatusFailed, err)
}

func (r *Registry) runningDependents(id string) []string {
	order := r.order()
	r.mu.Lock()
	defer r.mu.Unlock()
	affected := map[string]bool{id: true}
	var stopped []string
	for _, other := range order {
		e := r.entries[other]
		if e.status != StatusRunning {
			continue
		}
		for _, d := range e.m.Requires {
			if !d.Optional && affected[d.ID] {
				affected[other] = true
				stopped = append(stopped, other)
				break
			}
		}
	}
	slices.Reverse(stopped)
	return stopped
}

func (r *Registry) stopDependents(ctx context.Context, id string) []string {
	stopped := r.runningDependents(id)
	for _, dep := range stopped {
		r.stop(ctx, dep, StatusBlocked, nil)
	}
	return stopped
}

func (r *Registry) start(ctx context.Context, id string) error {
	r.mu.Lock()
	e := r.entries[id]
	if e.status == StatusRunning {
		r.mu.Unlock()
		return nil
	}
	if e.status == StatusUnsupported {
		r.mu.Unlock()
		return e.err
	}
	var missing []DependencyState
	for _, d := range e.m.Requires {
		if d.Optional {
			continue
		}
		if st := r.dependencyStateLocked(d); !st.Satisfied() {
			missing = append(missing, st)
		}
	}
	if len(missing) > 0 {
		err := &MissingDependenciesError{ID: id, Missing: missing}
		e.status, e.err = StatusBlocked, err
		r.mu.Unlock()
		r.publishChange(id)
		return err
	}
	hctx, cancel := context.WithCancel(context.WithoutCancel(ctx))
	h := &Host{reg: r, m: e.m, dir: e.dir, ctx: hctx, cancel: cancel, log: r.log.With("ext", id), unsubs: map[int64]func(){}}
	e.host = h
	r.mu.Unlock()

	dir, err := r.ensureDataDir(id)
	if err == nil {
		h.dataDir = dir
		err = safeCall(func() error { return e.run.start(hctx, h) })
	}
	r.mu.Lock()
	if err != nil {
		e.status, e.err, e.host = StatusFailed, err, nil
		h.cancel()
		r.mu.Unlock()
		h.release()
		r.publishChange(id)
		return fmt.Errorf("start %s: %w", id, err)
	}
	e.status, e.err = StatusRunning, nil
	h.started = true
	var ready []*watcher
	for _, name := range e.m.Provides {
		if s := r.services[name]; s.owner == h {
			ready = r.enqueueLocked(ready, name, h, s)
		}
	}
	r.mu.Unlock()
	r.deliver(ready)
	r.log.Info("extension started", "id", id, "version", e.m.Version)
	r.publishChange(id)
	r.toolsChanged(e.m)
	return nil
}

func (r *Registry) stop(ctx context.Context, id string, next Status, cause error) {
	r.mu.Lock()
	e := r.entries[id]
	if e.status != StatusRunning {
		changed := next == StatusDisabled && e.status != next && e.status != StatusUnsupported
		if changed {
			e.status, e.err = next, nil
		}
		r.mu.Unlock()
		if changed {
			r.publishChange(id)
		}
		return
	}
	h := e.host
	e.host, e.status, e.err = nil, next, cause
	r.mu.Unlock()

	sctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), stopTimeout)
	defer cancel()
	if err := safeCall(func() error { return e.run.stop(sctx) }); err != nil {
		r.log.Warn("extension stop", "id", id, "err", err)
	}
	h.cancel()
	h.release()
	r.log.Info("extension stopped", "id", id)
	r.publishChange(id)
	r.toolsChanged(e.m)
}

func safeCall(fn func() error) (err error) {
	defer func() {
		if p := recover(); p != nil {
			err = fmt.Errorf("panic: %v", p)
		}
	}()
	return fn()
}

func (r *Registry) order() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.ordered == nil {
		r.ordered = dependencyOrder(r.entries)
	}
	return r.ordered
}

func (r *Registry) dependencyStateLocked(d sdk.Dependency) DependencyState {
	st := DependencyState{Dependency: d}
	e, ok := r.entries[d.ID]
	if !ok {
		st.Reason = "not installed"
		return st
	}
	st.Installed = true
	st.Enabled = r.cfg.Enabled[d.ID]
	st.Running = e.status == StatusRunning
	c, err := sdk.ParseConstraint(d.Version)
	v, verr := sdk.ParseVersion(e.m.Version)
	st.VersionMatches = err == nil && verr == nil && c.Match(v)
	switch {
	case !st.VersionMatches:
		st.Reason = "version " + e.m.Version + " does not match " + d.Version
	case !st.Enabled:
		st.Reason = "disabled"
	case !st.Running:
		st.Reason = string(e.status)
	}
	return st
}

func (r *Registry) isEnabled(id string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.cfg.Enabled[id]
}

func (r *Registry) status(id string) Status {
	r.mu.Lock()
	defer r.mu.Unlock()
	if e, ok := r.entries[id]; ok {
		return e.status
	}
	return ""
}

func (r *Registry) List() []Info {
	order := r.order()
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]Info, 0, len(order))
	for _, id := range order {
		if r.entries[id] != nil {
			out = append(out, r.infoLocked(id))
		}
	}
	return out
}

func (r *Registry) Get(id string) (Info, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.entries[id]; !ok {
		return Info{}, false
	}
	return r.infoLocked(id), true
}

func (r *Registry) infoLocked(id string) Info {
	e := r.entries[id]
	info := Info{
		Manifest:     e.m,
		Repo:         r.cfg.Repos[id],
		Size:         e.size,
		Enabled:      r.cfg.Enabled[id],
		Status:       e.status,
		Dependencies: []DependencyState{},
		Dependents:   []string{},
		Settings:     r.settingsLocked(id, true),
	}
	if e.err != nil {
		info.Error = e.err.Error()
	}
	for i, setting := range e.m.Settings {
		if setting.Type == sdk.SettingSecret && setting.Default != nil {
			if &info.Manifest.Settings[i] == &e.m.Settings[i] {
				info.Manifest.Settings = slices.Clone(e.m.Settings)
			}
			info.Manifest.Settings[i].Default = nil
		}
	}
	for _, d := range e.m.Requires {
		info.Dependencies = append(info.Dependencies, r.dependencyStateLocked(d))
	}
	for _, other := range slices.Sorted(maps.Keys(r.entries)) {
		if _, ok := r.entries[other].m.Dependency(id); ok {
			info.Dependents = append(info.Dependents, other)
		}
	}
	if e.m.Frontend != "" {
		file := func(name string) string { return "/extensions/" + id + "/" + e.revision() + "/" + name }
		info.FrontendURL = file(e.m.Frontend)
		for _, style := range e.m.Styles {
			info.StyleURLs = append(info.StyleURLs, file(style))
		}
	}
	return info
}

func (r *Registry) settingsLocked(id string, mask bool) map[string]any {
	e := r.entries[id]
	out := map[string]any{}
	stored := r.cfg.Settings[id]
	for _, s := range e.m.Settings {
		v, ok := stored[s.Key]
		if !ok {
			v = s.Default
		}
		if mask && s.Type == sdk.SettingSecret {
			v = v != nil && v != ""
		}
		out[s.Key] = v
	}
	return out
}

func (r *Registry) SetSetting(id, key string, value any) error {
	r.lifecycle.Lock()
	defer r.lifecycle.Unlock()
	r.mu.Lock()
	e, ok := r.entries[id]
	if !ok {
		r.mu.Unlock()
		return fmt.Errorf("%w: %s", ErrUnknownExtension, id)
	}
	i := slices.IndexFunc(e.m.Settings, func(s sdk.Setting) bool { return s.Key == key })
	if i < 0 {
		r.mu.Unlock()
		return fmt.Errorf("extension %s has no setting %q", id, key)
	}
	v, err := coerceSetting(e.m.Settings[i], value)
	if err != nil {
		r.mu.Unlock()
		return err
	}
	cfg := r.cfg
	cfg.Settings = maps.Clone(cfg.Settings)
	settings := make(map[string]any, len(cfg.Settings[id])+1)
	maps.Copy(settings, cfg.Settings[id])
	settings[key] = v
	cfg.Settings[id] = settings
	err = r.saveConfigLocked(cfg)
	h := e.host
	r.mu.Unlock()
	if err != nil {
		return err
	}
	if h != nil {
		err = safeCall(func() error {
			h.settingChanged(key, v)
			return nil
		})
	}
	r.publishChange(id)
	return err
}

func coerceSetting(s sdk.Setting, v any) (any, error) {
	bad := fmt.Errorf("setting %q expects %s, got %T", s.Key, s.Type, v)
	switch s.Type {
	case sdk.SettingBool:
		if b, ok := v.(bool); ok {
			return b, nil
		}
		return nil, bad
	case sdk.SettingNumber:
		switch n := v.(type) {
		case float64:
			return n, nil
		case int:
			return float64(n), nil
		case json.Number:
			return n.Float64()
		}
		return nil, bad
	case sdk.SettingString, sdk.SettingSecret:
		if str, ok := v.(string); ok {
			return str, nil
		}
		return nil, bad
	case sdk.SettingSelect:
		str, ok := v.(string)
		if !ok || !slices.ContainsFunc(s.Options, func(o sdk.SelectOption) bool { return o.Value == str }) {
			return nil, fmt.Errorf("setting %q: %v is not one of its options", s.Key, v)
		}
		return str, nil
	}
	return nil, bad
}

func (r *Registry) Call(ctx context.Context, id, method string, args json.RawMessage) (any, error) {
	r.mu.Lock()
	e, ok := r.entries[id]
	if !ok {
		r.mu.Unlock()
		return nil, fmt.Errorf("%w: %s", ErrUnknownExtension, id)
	}
	if e.status != StatusRunning {
		r.mu.Unlock()
		return nil, fmt.Errorf("%w: %s", sdk.ErrNotRunning, id)
	}
	h := e.host
	r.mu.Unlock()
	fn := h.handler()
	if fn == nil {
		return nil, fmt.Errorf("%w: %s has no backend", sdk.ErrUnknownMethod, id)
	}
	return h.invoke(ctx, h, func(ctx context.Context) (any, error) {
		return fn(ctx, method, args)
	})
}

func (r *Registry) running(id string) (*Host, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	e := r.entries[id]
	if e == nil || e.status != StatusRunning {
		return nil, fmt.Errorf("%w: %s", sdk.ErrNotRunning, id)
	}
	return e.host, nil
}

func (r *Registry) CallHost(ctx context.Context, id, method string, params json.RawMessage) (any, error) {
	h, err := r.running(id)
	if err != nil {
		return nil, err
	}
	return h.invoke(ctx, h, func(ctx context.Context) (any, error) { return h.serve(ctx, nil, method, params) })
}

func (r *Registry) serviceLocked(name string) service {
	s := r.services[name]
	if s.owner == nil || r.entries[s.owner.ID()] == nil || r.entries[s.owner.ID()].status != StatusRunning {
		return service{}
	}
	return s
}

func (r *Registry) provide(h *Host, name string, impl callable) error {
	r.mu.Lock()
	e := r.entries[h.ID()]
	if e == nil || e.host != h {
		r.mu.Unlock()
		return sdk.ErrNotRunning
	}
	if s, ok := r.services[name]; ok && s.owner != h {
		r.mu.Unlock()
		return fmt.Errorf("%w: %s (%s)", ErrServiceTaken, name, s.owner.ID())
	}
	s := service{owner: h, impl: impl}
	r.services[name] = s
	var ready []*watcher
	if e.status == StatusRunning {
		ready = r.enqueueLocked(nil, name, h, s)
	}
	r.mu.Unlock()
	r.deliver(ready)
	return nil
}

func (r *Registry) withdraw(h *Host) {
	r.mu.Lock()
	r.watchers = slices.DeleteFunc(r.watchers, func(w *watcher) bool { return w.host == h })
	r.toolWatchers = slices.DeleteFunc(r.toolWatchers, func(w toolWatcher) bool { return w.host == h })
	var ready []*watcher
	for _, name := range h.m.Provides {
		if r.services[name].owner == h {
			delete(r.services, name)
			if h.started {
				ready = r.enqueueLocked(ready, name, h, service{})
			}
		}
	}
	r.mu.Unlock()
	r.deliver(ready)
}

func (r *Registry) enqueueLocked(ready []*watcher, name string, provider *Host, s service) []*watcher {
	for _, w := range r.watchers {
		if w.name == name && w.host.acceptsLocked(provider) {
			if len(w.pending) == 0 {
				ready = append(ready, w)
			}
			w.pending = append(w.pending, s)
		}
	}
	return ready
}

func (r *Registry) deliver(ready []*watcher) {
	for _, w := range ready {
		r.mu.Lock()
		for len(w.pending) != 0 && w.host.ctx.Err() == nil {
			s := w.pending[0]
			r.mu.Unlock()
			err := safeCall(func() error {
				w.fn(s.owner != nil)
				return nil
			})
			if err != nil {
				w.host.log.Error("service watcher failed", "service", w.name, "err", err)
			}
			r.mu.Lock()
			w.pending[0] = service{}
			w.pending = w.pending[1:]
		}
		r.mu.Unlock()
	}
}

func (r *Registry) ensureDataDir(id string) (string, error) {
	if r.opts.DataDir == "" {
		return "", nil
	}
	dir := filepath.Join(r.opts.DataDir, id)
	return dir, os.MkdirAll(dir, 0o700)
}

func (r *Registry) saveConfigLocked(cfg config) error {
	if r.opts.Config != nil {
		if err := r.opts.Config.Save(cfg); err != nil {
			return err
		}
	}
	r.cfg = cfg
	return nil
}

func (r *Registry) publishChange(id string) {
	info, ok := r.Get(id)
	if ok && r.opts.Emit != nil {
		r.opts.Emit("", "status", info)
	}
}

func (r *Registry) emit(id, event string, payload any) {
	if r.opts.Emit != nil {
		r.opts.Emit(id, event, payload)
	}
}
