// Package sdktest runs extensions in tests, without Wailscord. The extension uses the real protocol over a pipe.
package sdktest

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"os"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/Wailscord/app/sdk"
	"github.com/Wailscord/app/sdk/hostrpc"
	"github.com/Wailscord/app/sdk/jsonrpc"
)

// Client stands in for Wailscord. Several extensions can run in it and use each other.
type Client struct {
	t testing.TB
	// Discord answers the extensions' requests. Tests usually pass their own implementation of [sdk.Discord].
	Discord sdk.Discord

	mu         sync.Mutex
	extensions []*Extension
}

// New returns a client without extensions.
func New(t testing.TB, d sdk.Discord) *Client { return &Client{t: t, Discord: d} }

// Emitted is an event an extension sent to its frontend.
type Emitted struct {
	Event   string
	Payload json.RawMessage
}

// Extension is a running extension.
type Extension struct {
	Manifest sdk.Manifest
	DataDir  string

	c      *Client
	conn   *jsonrpc.Conn
	cancel context.CancelFunc

	mu       sync.Mutex
	settings map[string]any
	emitted  []Emitted
	onEmit   func(Emitted)
	topics   map[int64]string
	storage  map[string]json.RawMessage
	services []string
	watched  []string
	tools    bool
	running  bool
}

// ReadManifest loads and checks a manifest.json.
func ReadManifest(t testing.TB, file string) sdk.Manifest {
	t.Helper()
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	var m sdk.Manifest
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatal(err)
	}
	if err := m.Validate(); err != nil {
		t.Fatal(err)
	}
	return m
}

// Option changes how an extension starts.
type Option func(*Extension)

// WithDataDir uses an existing data folder in place of a new temporary one.
func WithDataDir(dir string) Option { return func(e *Extension) { e.DataDir = dir } }

// WithSetting sets a setting before the start.
func WithSetting(key string, value any) Option {
	return func(e *Extension) { e.settings[key] = value }
}

// Start runs an extension until the test ends.
func (c *Client) Start(m sdk.Manifest, start sdk.StartFunc, options ...Option) *Extension {
	c.t.Helper()
	e, err := c.TryStart(m, start, options...)
	if err != nil {
		c.t.Fatal(err)
	}
	return e
}

// TryStart is [Client.Start] for tests that expect the start to fail.
func (c *Client) TryStart(m sdk.Manifest, start sdk.StartFunc, options ...Option) (*Extension, error) {
	ctx, cancel := context.WithCancel(context.Background())
	e := &Extension{Manifest: m, c: c, cancel: cancel, settings: map[string]any{},
		topics: map[int64]string{}, storage: map[string]json.RawMessage{}}
	for _, s := range m.Settings {
		e.settings[s.Key] = s.Default
	}
	for _, option := range options {
		option(e)
	}
	if e.DataDir == "" {
		e.DataDir = c.t.TempDir()
	}
	toExtension, fromHost := io.Pipe()
	toHost, fromExtension := io.Pipe()
	e.conn = jsonrpc.New(fromHost, jsonrpc.Options{Call: e.answer, Notify: e.notified, Encode: sdk.EncodeError, Decode: sdk.DecodeError, Log: slog.New(slog.DiscardHandler)})
	go func() {
		if err := sdk.Serve(ctx, toExtension, fromExtension, start); err != nil && !errors.Is(err, io.ErrClosedPipe) {
			c.t.Errorf("extension %s: %v", m.ID, err)
		}
	}()
	go e.conn.Serve(ctx, toHost)
	c.t.Cleanup(e.Stop)
	params := sdk.InitializeParams{API: sdk.APIVersion, AppVersion: "0.0.0-test", Platform: sdk.PlatformOf(runtime.GOOS), Arch: runtime.GOARCH,
		Manifest: m, Settings: e.settings, DataDir: e.DataDir}
	if _, err := e.conn.Call(ctx, "initialize", params); err != nil {
		cancel()
		return nil, err
	}
	e.mu.Lock()
	e.running = true
	e.mu.Unlock()
	c.mu.Lock()
	c.extensions = append(c.extensions, e)
	c.mu.Unlock()
	c.changed(e)
	return e, nil
}

// Stop stops the extension like switching it off does. Stopping it twice does nothing.
func (e *Extension) Stop() {
	e.mu.Lock()
	running := e.running
	e.running = false
	e.mu.Unlock()
	if running {
		e.c.mu.Lock()
		e.c.extensions = slices.DeleteFunc(e.c.extensions, func(other *Extension) bool { return other == e })
		e.c.mu.Unlock()
		if _, err := e.conn.Call(context.Background(), "shutdown", struct{}{}); err != nil {
			e.c.t.Errorf("stop %s: %v", e.Manifest.ID, err)
		}
		e.c.changed(e)
	}
	e.cancel()
	e.conn.Close(io.EOF)
}

func (c *Client) running() []*Extension {
	c.mu.Lock()
	defer c.mu.Unlock()
	return slices.Clone(c.extensions)
}

func (e *Extension) provided() []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	return slices.Clone(e.services)
}

func (c *Client) changed(e *Extension) {
	services := e.provided()
	for _, other := range c.running() {
		other.mu.Lock()
		tools := other.tools && len(e.Manifest.Tools) > 0
		var changes []sdk.ServiceChange
		for _, name := range services {
			if slices.Contains(other.watched, name) {
				changes = append(changes, sdk.ServiceChange{Service: name})
			}
		}
		other.mu.Unlock()
		for _, change := range changes {
			change.Available = c.provider(change.Service) != nil
			other.notify("serviceChanged", change)
		}
		if tools {
			other.notify("toolsChanged", struct{}{})
		}
	}
}

func (c *Client) provider(service string) *Extension {
	for _, e := range c.running() {
		if slices.Contains(e.provided(), service) {
			return e
		}
	}
	return nil
}

func (e *Extension) notify(method string, params any) {
	if err := e.conn.Notify(method, params); err != nil {
		e.c.t.Errorf("%s: %v", method, err)
	}
}

// Publish sends an event to every extension that subscribed to its topic.
func (c *Client) Publish(topic string, payload any) {
	raw, err := jsonrpc.Marshal(payload)
	if err != nil {
		c.t.Fatal(err)
	}
	for _, e := range c.running() {
		e.mu.Lock()
		var ids []int64
		for id, pattern := range e.topics {
			if sdk.MatchTopic(pattern, topic) {
				ids = append(ids, id)
			}
		}
		e.mu.Unlock()
		for _, id := range ids {
			e.notify("event", sdk.EventParams{ID: id, Event: sdk.Event{Topic: topic, Payload: raw}})
		}
	}
}

// Dispatch publishes a gateway event.
func (c *Client) Dispatch(name string, data any) {
	raw, err := jsonrpc.Marshal(data)
	if err != nil {
		c.t.Fatal(err)
	}
	c.Publish(sdk.TopicDispatch+name, sdk.Dispatch{Type: name, Data: raw})
}

// Call calls a method the way the frontend does and decodes the answer into out, unless out is nil.
func (e *Extension) Call(ctx context.Context, method string, args, out any) error {
	raw, err := jsonrpc.Marshal(args)
	if err != nil {
		return err
	}
	answer, err := e.conn.Call(ctx, "call", sdk.MethodParams{Method: method, Args: raw})
	if err != nil || out == nil {
		return err
	}
	return json.Unmarshal(answer, out)
}

// CallTool runs a tool of the extension.
func (e *Extension) CallTool(ctx context.Context, call sdk.ToolCall) (json.RawMessage, error) {
	return e.conn.Call(ctx, "tool", call)
}

// SetSetting changes a setting while the extension runs.
func (e *Extension) SetSetting(key string, value any) {
	e.mu.Lock()
	e.settings[key] = value
	e.mu.Unlock()
	e.notify("settingChanged", sdk.SettingChange{Key: key, Value: value})
}

// Emitted returns the events the extension sent to its frontend so far.
func (e *Extension) Emitted() []Emitted {
	e.mu.Lock()
	defer e.mu.Unlock()
	return slices.Clone(e.emitted)
}

// OnEmit calls fn for each event the extension sends to its frontend from now on.
func (e *Extension) OnEmit(fn func(Emitted)) {
	e.mu.Lock()
	e.onEmit = fn
	e.mu.Unlock()
}

func (e *Extension) need(p sdk.Permission) error {
	if p != "" && !e.Manifest.Allows(p) {
		return fmt.Errorf("%w: %s", sdk.ErrPermission, p)
	}
	return nil
}

func (e *Extension) answer(ctx context.Context, method string, params json.RawMessage) (any, error) {
	if hostrpc.Handles(method) {
		if err := e.need(hostrpc.Permission(method, params)); err != nil {
			return nil, err
		}
		return hostrpc.Call(ctx, e.c.Discord, hostrpc.AskGuard(e.conn), method, params)
	}
	group, _, _ := strings.Cut(method, ".")
	need := map[string]sdk.Permission{"subscribe": sdk.PermEvents, "service": sdk.PermServices, "tools": sdk.PermTools, "extensions": sdk.PermExtensions, "storage": sdk.PermStorage, "fetch": sdk.PermNetwork, "presence": sdk.PermGateway}
	if err := e.need(need[group]); err != nil {
		return nil, err
	}
	switch group {
	case "service", "provide":
		return e.answerService(ctx, method, params)
	case "tools":
		return e.answerTools(ctx, method, params)
	case "presence":
		return nil, nil
	case "extensions":
		return e.answerExtensions(method, params)
	case "storage":
		return e.answerStorage(method, params)
	case "subscribe":
		var in sdk.SubscribeParams
		if err := json.Unmarshal(params, &in); err != nil {
			return nil, err
		}
		e.mu.Lock()
		e.topics[in.ID] = in.Topic
		e.mu.Unlock()
		return nil, nil
	}
	return nil, fmt.Errorf("%w: %s", sdk.ErrUnknownMethod, method)
}

func (e *Extension) answerService(ctx context.Context, method string, params json.RawMessage) (any, error) {
	var in sdk.ServiceParams
	if err := json.Unmarshal(params, &in); err != nil {
		return nil, err
	}
	switch method {
	case "provide":
		if !slices.Contains(e.Manifest.Provides, in.Service) {
			return nil, fmt.Errorf("service %s is not in the manifest's provides", in.Service)
		}
		e.mu.Lock()
		e.services = append(e.services, in.Service)
		e.mu.Unlock()
		return nil, nil
	case "service.watch":
		e.mu.Lock()
		e.watched = append(e.watched, in.Service)
		e.mu.Unlock()
		e.notify("serviceChanged", sdk.ServiceChange{Service: in.Service, Available: e.c.provider(in.Service) != nil})
		return nil, nil
	}
	provider := e.c.provider(in.Service)
	if provider == nil {
		return nil, fmt.Errorf("%w: %s", sdk.ErrNotRunning, in.Service)
	}
	return provider.conn.Call(ctx, "serviceCall", in)
}

func (e *Extension) answerExtensions(method string, params json.RawMessage) (any, error) {
	others := slices.DeleteFunc(e.c.running(), func(other *Extension) bool { return other == e })
	if method == "extensions.list" {
		out := []sdk.InstalledExtension{}
		for _, other := range others {
			m := other.Manifest
			other.mu.Lock()
			out = append(out, sdk.InstalledExtension{ID: m.ID, Name: m.Name, Version: m.Version, Description: m.Description,
				Enabled: true, Status: "running", Settings: m.Settings, Values: maps.Clone(other.settings)})
			other.mu.Unlock()
		}
		return out, nil
	}
	var in struct {
		sdk.ChangeParams
		Enabled bool `json:"enabled"`
	}
	if err := json.Unmarshal(params, &in); err != nil {
		return nil, err
	}
	i := slices.IndexFunc(others, func(other *Extension) bool { return other.Manifest.ID == in.Extension })
	if i < 0 {
		return nil, fmt.Errorf("unknown extension %s", in.Extension)
	}
	switch method {
	case "extensions.enable":
		if !in.Enabled {
			others[i].Stop()
		}
		return nil, nil
	case "extensions.change":
		var value any
		if err := json.Unmarshal(in.Value, &value); err != nil {
			return nil, err
		}
		others[i].SetSetting(in.Key, value)
		return nil, nil
	}
	return nil, fmt.Errorf("%w: %s", sdk.ErrUnknownMethod, method)
}

func (e *Extension) answerTools(ctx context.Context, method string, params json.RawMessage) (any, error) {
	switch method {
	case "tools.watch":
		e.mu.Lock()
		e.tools = true
		e.mu.Unlock()
		return nil, nil
	case "tools.list":
		out := []sdk.ToolProvider{}
		for _, other := range e.c.running() {
			if len(other.Manifest.Tools) > 0 {
				out = append(out, sdk.ToolProvider{ID: other.Manifest.ID, Name: other.Manifest.Name, Tools: other.Manifest.Tools})
			}
		}
		return out, nil
	}
	var in sdk.ToolCallParams
	if err := json.Unmarshal(params, &in); err != nil {
		return nil, err
	}
	for _, other := range e.c.running() {
		if other.Manifest.ID == in.Extension {
			return other.CallTool(ctx, in.Call)
		}
	}
	return nil, fmt.Errorf("%w: %s", sdk.ErrNotRunning, in.Extension)
}

func (e *Extension) answerStorage(method string, params json.RawMessage) (any, error) {
	var in sdk.StorageParams
	if err := json.Unmarshal(params, &in); err != nil {
		return nil, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	switch method {
	case "storage.get":
		return e.storage[in.Key], nil
	case "storage.set":
		e.storage[in.Key] = in.Value
	case "storage.delete":
		delete(e.storage, in.Key)
	}
	return nil, nil
}

func (e *Extension) notified(_ context.Context, method string, params json.RawMessage) error {
	switch method {
	case "emit":
		var in sdk.EmitParams
		if err := json.Unmarshal(params, &in); err != nil {
			return err
		}
		ev := Emitted{in.Event, in.Payload}
		e.mu.Lock()
		e.emitted = append(e.emitted, ev)
		fn := e.onEmit
		e.mu.Unlock()
		if fn != nil {
			fn(ev)
		}
	case "unsubscribe":
		var in sdk.SubscribeParams
		if err := json.Unmarshal(params, &in); err != nil {
			return err
		}
		e.mu.Lock()
		delete(e.topics, in.ID)
		e.mu.Unlock()
	}
	return nil
}
