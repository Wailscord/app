// Package sdk is the Go side of the Wailscord extension API. A backend calls [Run] with a function that sets the
// extension up. The same code builds as a native program and as a WebAssembly module.
package sdk

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"os"
	"slices"
	"sync"

	"github.com/Wailscord/app/sdk/jsonrpc"
)

// StartFunc sets an extension up. Register handlers and services before it returns, because the frontend starts right
// after it. The context ends when the extension stops.
type StartFunc func(ctx context.Context, h *Host) error

// Run connects the backend with Wailscord and returns when Wailscord stops the extension.
func Run(start StartFunc) {
	if err := Serve(context.Background(), stdin(), os.Stdout, start); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

// Serve runs an extension over any pair of streams. Programs use [Run].
func Serve(ctx context.Context, r io.Reader, w io.Writer, start StartFunc) error {
	running, cancel := context.WithCancel(ctx)
	defer cancel()
	h := &Host{ctx: running, cancel: cancel, start: start, handlers: map[string]HandlerFunc{}, services: map[string]Service{},
		watchers: map[string][]func(bool){}, available: map[string]bool{}, events: map[int64]func(Event){}, guards: map[int64]guardEntry{}}
	h.log = slog.New(&logHandler{h: h})
	h.conn = jsonrpc.New(w, jsonrpc.Options{Call: h.answer, Notify: h.notified, Encode: EncodeError, Decode: DecodeError, Log: slog.New(slog.NewTextHandler(os.Stderr, nil))})
	h.conn.Serve(ctx, r)
	h.shutdown(context.WithoutCancel(ctx))
	if err := h.conn.Err(); !errors.Is(err, io.EOF) {
		return err
	}
	return nil
}

// HandlerFunc answers a call from the frontend.
type HandlerFunc func(ctx context.Context, args json.RawMessage) (any, error)

// Service is something an extension offers to others, which call its methods by name.
type Service interface {
	Call(ctx context.Context, method string, args json.RawMessage) (any, error)
}

// ServiceFunc is a function that works as a [Service].
type ServiceFunc func(ctx context.Context, method string, args json.RawMessage) (any, error)

// Call implements [Service].
func (f ServiceFunc) Call(ctx context.Context, method string, args json.RawMessage) (any, error) {
	return f(ctx, method, args)
}

type guardEntry struct {
	ctx   context.Context
	check SettingsGuard
}

// Host is an extension's handle on Wailscord. Its methods are safe for use by several goroutines.
type Host struct {
	conn   *jsonrpc.Conn
	ctx    context.Context
	cancel context.CancelFunc
	log    *slog.Logger
	start  StartFunc
	init   InitializeParams

	mu        sync.Mutex
	settings  map[string]any
	handlers  map[string]HandlerFunc
	services  map[string]Service
	watchers  map[string][]func(bool)
	available map[string]bool
	events    map[int64]func(Event)
	guards    map[int64]guardEntry
	nextID    int64
	onSetting []func(string, any)
	onTools   []func()
	onStop    []func(context.Context) error
	tools     ToolFunc
	stopped   bool
}

// ID returns the extension's ID.
func (h *Host) ID() string { return h.init.Manifest.ID }

// Manifest returns the extension's manifest.
func (h *Host) Manifest() Manifest { return h.init.Manifest }

// Platform returns the system Wailscord runs on.
func (h *Host) Platform() Platform { return h.init.Platform }

// AppVersion returns the version of Wailscord.
func (h *Host) AppVersion() string { return h.init.AppVersion }

// DataDir returns a folder that only this extension uses. Updates keep it, and removing the extension deletes it.
func (h *Host) DataDir() string { return h.init.DataDir }

// Context ends when the extension stops.
func (h *Host) Context() context.Context { return h.ctx }

// Logger writes to Wailscord's log.
func (h *Host) Logger() *slog.Logger { return h.log }

// Discord returns access to the signed-in Discord account.
func (h *Host) Discord() Discord { return remoteDiscord{h} }

// Handle registers a method that the frontend calls with ctx.backend.call.
func (h *Host) Handle(method string, fn HandlerFunc) {
	h.mu.Lock()
	h.handlers[method] = fn
	h.mu.Unlock()
}

// Emit sends an event to the frontend, which receives it with ctx.backend.on.
func (h *Host) Emit(event string, payload any) {
	raw, err := jsonrpc.Marshal(payload)
	if err == nil {
		err = h.conn.Notify("emit", EmitParams{Event: event, Payload: raw})
	}
	if err != nil && h.ctx.Err() == nil {
		h.log.Warn("emit event", "event", event, "err", err)
	}
}

// Subscribe calls fn for every event whose topic matches, in the order they happen, so a slow fn delays later events.
// The returned function ends the subscription. It needs [PermEvents].
func (h *Host) Subscribe(topic string, fn func(Event)) (func(), error) {
	h.mu.Lock()
	h.nextID++
	id := h.nextID
	h.events[id] = fn
	h.mu.Unlock()
	remove := func() {
		h.mu.Lock()
		delete(h.events, id)
		h.mu.Unlock()
	}
	if err := h.call(h.ctx, "subscribe", SubscribeParams{ID: id, Topic: topic}, nil); err != nil {
		remove()
		return nil, err
	}
	return func() {
		remove()
		if err := h.conn.Notify("unsubscribe", SubscribeParams{ID: id}); err != nil && h.ctx.Err() == nil {
			h.log.Warn("unsubscribe", "topic", topic, "err", err)
		}
	}, nil
}

// Setting returns the value of a setting, or its default if the user never changed it. Numbers are float64.
func (h *Host) Setting(key string) any {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.settings[key]
}

// OnSettingChange calls fn after the user changed a setting.
func (h *Host) OnSettingChange(fn func(key string, value any)) {
	h.mu.Lock()
	h.onSetting = append(h.onSetting, fn)
	h.mu.Unlock()
}

// OnStop calls fn when the extension stops, starting with the function registered last. The host still answers calls
// then, but Wailscord ends the backend after 3 seconds.
func (h *Host) OnStop(fn func(ctx context.Context) error) {
	h.mu.Lock()
	h.onStop = append(h.onStop, fn)
	h.mu.Unlock()
}

// Provide offers a service whose name the manifest lists in provides.
func (h *Host) Provide(name string, s Service) error {
	h.mu.Lock()
	h.services[name] = s
	h.mu.Unlock()
	return h.call(h.ctx, "provide", ServiceParams{Service: name}, nil)
}

// CallService calls a method of another extension's service and decodes the answer into out, unless out is nil.
// It needs [PermServices].
func (h *Host) CallService(ctx context.Context, name, method string, args, out any) error {
	raw, err := jsonrpc.Marshal(args)
	if err != nil {
		return err
	}
	return h.call(ctx, "service.call", ServiceParams{Service: name, Method: method, Args: raw, Login: loginParam(ctx)}, out)
}

// WatchService calls fn with whether a service is available, now and after every change. Use it for optional dependencies.
// It needs [PermServices].
func (h *Host) WatchService(name string, fn func(available bool)) error {
	h.mu.Lock()
	_, watching := h.watchers[name]
	h.watchers[name] = append(h.watchers[name], fn)
	available, known := h.available[name]
	h.mu.Unlock()
	if watching {
		if known {
			fn(available)
		}
		return nil
	}
	return h.call(h.ctx, "service.watch", ServiceParams{Service: name}, nil)
}

// HandleTools registers the function that runs the tools of the manifest.
func (h *Host) HandleTools(fn ToolFunc) {
	h.mu.Lock()
	h.tools = fn
	h.mu.Unlock()
}

// Extensions lists the other installed extensions. It needs [PermExtensions].
func (h *Host) Extensions(ctx context.Context) ([]InstalledExtension, error) {
	var out []InstalledExtension
	err := h.call(ctx, "extensions.list", nil, &out)
	return out, err
}

// EnableExtension turns another extension on or off. Turning it off also turns off the extensions that need it. The call
// needs [PermExtensions] and fails until your extension has started.
func (h *Host) EnableExtension(ctx context.Context, id string, enabled bool) error {
	return h.call(ctx, "extensions.enable", EnableParams{Extension: id, Enabled: enabled}, nil)
}

// ChangeExtension changes a setting of another extension. It needs [PermExtensions] and fails until your extension has
// started.
func (h *Host) ChangeExtension(ctx context.Context, id, key string, value any) error {
	raw, err := jsonrpc.Marshal(value)
	if err != nil {
		return err
	}
	return h.call(ctx, "extensions.change", ChangeParams{Extension: id, Key: key, Value: raw}, nil)
}

// Tools lists the running extensions that offer tools. It needs [PermTools].
func (h *Host) Tools(ctx context.Context) ([]ToolProvider, error) {
	var out []ToolProvider
	err := h.call(ctx, "tools.list", struct{}{}, &out)
	return out, err
}

// WatchTools calls fn after an extension with tools started or stopped. It needs [PermTools].
func (h *Host) WatchTools(fn func()) error {
	h.mu.Lock()
	h.onTools = append(h.onTools, fn)
	h.mu.Unlock()
	return h.call(h.ctx, "tools.watch", struct{}{}, nil)
}

// CallTool runs a tool of another extension. Before you call it, check what the agent may use. It needs [PermTools].
func (h *Host) CallTool(ctx context.Context, extension string, call ToolCall) (json.RawMessage, error) {
	call.Login = loginParam(ctx)
	return h.conn.Call(ctx, "tools.call", ToolCallParams{Extension: extension, Call: call})
}

// Load decodes the stored value under key into out and reports whether there was one. It needs [PermStorage].
func (h *Host) Load(ctx context.Context, key string, out any) (bool, error) {
	raw, err := h.conn.Call(ctx, "storage.get", StorageParams{Key: key})
	if err != nil || len(raw) == 0 || string(raw) == "null" {
		return false, err
	}
	return true, json.Unmarshal(raw, out)
}

// Store keeps value under key. It needs [PermStorage].
func (h *Host) Store(ctx context.Context, key string, value any) error {
	raw, err := jsonrpc.Marshal(value)
	if err != nil {
		return err
	}
	return h.call(ctx, "storage.set", StorageParams{Key: key, Value: raw}, nil)
}

// Delete removes the stored value under key. It needs [PermStorage].
func (h *Host) Delete(ctx context.Context, key string) error {
	return h.call(ctx, "storage.delete", StorageParams{Key: key}, nil)
}

// Fetch sends an HTTP request, which is the only way for a WebAssembly backend to use the network. It needs
// [PermNetwork].
func (h *Host) Fetch(ctx context.Context, r FetchRequest) (*FetchResponse, error) {
	var out FetchResponse
	if err := h.call(ctx, "fetch", r, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// SetActivity shows an activity in the user's status, or removes it if activity is nil. Each extension can show one. It
// has the form Discord expects from a client, with at least a name and a type. The call needs [PermGateway].
func (h *Host) SetActivity(ctx context.Context, activity any) error {
	raw, err := jsonrpc.Marshal(activity)
	if err != nil {
		return err
	}
	return h.call(ctx, "presence.setActivity", ActivityParams{Activity: raw}, nil)
}

func (h *Host) call(ctx context.Context, method string, params, out any) error {
	raw, err := h.conn.Call(ctx, method, params)
	if err != nil || out == nil {
		return err
	}
	return json.Unmarshal(raw, out)
}

func (h *Host) answer(ctx context.Context, method string, params json.RawMessage) (any, error) {
	switch method {
	case "initialize":
		if err := json.Unmarshal(params, &h.init); err != nil {
			return nil, err
		}
		h.mu.Lock()
		h.settings = h.init.Settings
		h.mu.Unlock()
		return struct{}{}, h.start(h.ctx, h)
	case "shutdown":
		h.shutdown(ctx)
		return struct{}{}, nil
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	defer context.AfterFunc(h.ctx, cancel)()
	switch method {
	case "call":
		in, err := decode[MethodParams](params)
		if err != nil {
			return nil, err
		}
		fn, err := registered(h, h.handlers, in.Method)
		if err != nil {
			return nil, err
		}
		return fn(ctx, in.Args)
	case "serviceCall":
		in, err := decode[ServiceParams](params)
		if err != nil {
			return nil, err
		}
		s, err := registered(h, h.services, in.Service)
		if err != nil {
			return nil, err
		}
		return s.Call(in.Login.Context(ctx), in.Method, in.Args)
	case "tool":
		in, err := decode[ToolCall](params)
		if err != nil {
			return nil, err
		}
		h.mu.Lock()
		fn := h.tools
		h.mu.Unlock()
		if fn == nil {
			return nil, errors.New("the extension does not handle its tools")
		}
		return fn(in.Login.Context(ctx), in)
	case "guard":
		in, err := decode[GuardParams](params)
		if err != nil {
			return nil, err
		}
		return h.guard(in.ID)
	}
	return nil, fmt.Errorf("%w: %s", ErrUnknownMethod, method)
}

func registered[T any](h *Host, from map[string]T, name string) (T, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	v, ok := from[name]
	if !ok {
		return v, fmt.Errorf("%w: %s", ErrUnknownMethod, name)
	}
	return v, nil
}

func (h *Host) guard(id int64) (any, error) {
	h.mu.Lock()
	g, ok := h.guards[id]
	h.mu.Unlock()
	if !ok || g.ctx.Err() != nil {
		return nil, context.Canceled
	}
	version, err := g.check()
	return GuardResult{Version: version}, err
}

func (h *Host) notified(_ context.Context, method string, params json.RawMessage) error {
	switch method {
	case "event":
		in, err := decode[EventParams](params)
		if err != nil {
			return err
		}
		h.mu.Lock()
		fn := h.events[in.ID]
		h.mu.Unlock()
		if fn != nil {
			fn(in.Event)
		}
	case "settingChanged":
		in, err := decode[SettingChange](params)
		if err != nil {
			return err
		}
		h.mu.Lock()
		h.settings = maps.Clone(h.settings)
		h.settings[in.Key] = in.Value
		fns := slices.Clone(h.onSetting)
		h.mu.Unlock()
		for _, fn := range fns {
			fn(in.Key, in.Value)
		}
	case "serviceChanged":
		in, err := decode[ServiceChange](params)
		if err != nil {
			return err
		}
		h.mu.Lock()
		h.available[in.Service] = in.Available
		fns := slices.Clone(h.watchers[in.Service])
		h.mu.Unlock()
		for _, fn := range fns {
			fn(in.Available)
		}
	case "toolsChanged":
		h.mu.Lock()
		fns := slices.Clone(h.onTools)
		h.mu.Unlock()
		for _, fn := range fns {
			fn()
		}
	}
	return nil
}

func (h *Host) shutdown(ctx context.Context) {
	h.mu.Lock()
	stopped, fns := h.stopped, h.onStop
	h.stopped = true
	h.mu.Unlock()
	if stopped {
		return
	}
	h.cancel()
	for _, fn := range slices.Backward(fns) {
		if err := fn(ctx); err != nil {
			h.log.Warn("stop extension", "err", err)
		}
	}
}

func decode[T any](params json.RawMessage) (T, error) {
	var v T
	err := json.Unmarshal(params, &v)
	return v, err
}

type logHandler struct {
	h     *Host
	attrs []slog.Attr
	group string
}

func (l *logHandler) Enabled(context.Context, slog.Level) bool { return true }

func (l *logHandler) Handle(_ context.Context, r slog.Record) error {
	attrs := make(map[string]any, len(l.attrs)+r.NumAttrs())
	add := func(a slog.Attr) bool {
		v := a.Value.Resolve().Any()
		if err, ok := v.(error); ok {
			v = err.Error()
		}
		attrs[l.group+a.Key] = v
		return true
	}
	for _, a := range l.attrs {
		add(a)
	}
	r.Attrs(add)
	level := "debug"
	switch {
	case r.Level >= slog.LevelError:
		level = "error"
	case r.Level >= slog.LevelWarn:
		level = "warn"
	case r.Level >= slog.LevelInfo:
		level = "info"
	}
	return l.h.conn.Notify("log", LogParams{Level: level, Message: r.Message, Attrs: attrs})
}

func (l *logHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	next := *l
	next.attrs = append(slices.Clone(l.attrs), attrs...)
	return &next
}

func (l *logHandler) WithGroup(name string) slog.Handler {
	next := *l
	next.group += name + "."
	return &next
}
