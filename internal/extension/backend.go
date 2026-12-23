package extension

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"runtime"
	"strings"
	"sync/atomic"
	"time"

	"github.com/Wailscord/app/sdk"
	"github.com/Wailscord/app/sdk/jsonrpc"
)

const (
	startTimeout = 30 * time.Second
	exitTimeout  = 3 * time.Second
	drainTimeout = 250 * time.Millisecond
)

type program struct {
	stdin  io.WriteCloser
	stdout io.ReadCloser
	kill   func()
	wait   func() error
}

type backendRunner struct {
	backend *backend
	launch  func(ctx context.Context, h *Host) (*program, error)
}

type backend struct {
	host     *Host
	program  *program
	conn     *jsonrpc.Conn
	stopping atomic.Bool
	done     chan struct{}
	waitErr  error
}

func newRunner(m sdk.Manifest, dir, cache string) runner {
	switch {
	case m.Backend == nil:
		return &backendRunner{}
	case m.Backend.WASM != "":
		return &backendRunner{launch: wasmLauncher{dir, m.Backend.WASM, cache}.launch}
	default:
		return &backendRunner{launch: processLauncher{dir, m.Backend.Native}.launch}
	}
}

func (r *backendRunner) start(ctx context.Context, h *Host) error {
	if r.launch == nil {
		return nil
	}
	p, err := r.launch(ctx, h)
	if err != nil {
		return fmt.Errorf("run backend: %w", err)
	}
	b := &backend{host: h, program: p, done: make(chan struct{})}
	b.conn = jsonrpc.New(p.stdin, jsonrpc.Options{Call: b.answer, Notify: b.notified, Encode: sdk.EncodeError, Decode: sdk.DecodeError, Log: h.log})
	go b.conn.Serve(h.Context(), p.stdout)
	go b.wait()
	defer func() {
		if r.backend == nil {
			p.kill()
			p.stdin.Close()
			<-b.done
		}
	}()

	ictx, cancel := context.WithTimeout(ctx, startTimeout)
	defer cancel()
	h.OnSettingChange(func(key string, value any) { b.notify("settingChanged", sdk.SettingChange{Key: key, Value: value}) })
	_, err = b.conn.Call(ictx, "initialize", sdk.InitializeParams{
		API: sdk.APIVersion, AppVersion: h.reg.opts.AppVersion, Platform: sdk.PlatformOf(runtime.GOOS), Arch: runtime.GOARCH,
		Manifest: h.m, Settings: h.Settings(), DataDir: h.guestDataDir(),
	})
	if err != nil {
		return fmt.Errorf("initialize backend: %w", err)
	}
	h.HandleCalls(func(ctx context.Context, method string, args json.RawMessage) (any, error) {
		return b.conn.Call(ctx, "call", sdk.MethodParams{Method: method, Args: args})
	})
	if len(h.m.Tools) > 0 {
		h.HandleTools(func(ctx context.Context, call sdk.ToolCall) (any, error) { return b.conn.Call(ctx, "tool", call) })
	}
	r.backend = b
	go b.watch()
	return nil
}

func (h *Host) guestDataDir() string {
	if h.m.Backend != nil && h.m.Backend.WASM != "" {
		return wasmDataDir
	}
	return h.dataDir
}

func (b *backend) wait() {
	b.waitErr = b.program.wait()
	select {
	case <-b.conn.Done():
	case <-time.After(drainTimeout):
		b.conn.Close(errors.New("backend exited without closing its output"))
	}
	b.program.stdout.Close()
	b.program.stdin.Close()
	close(b.done)
}

func (b *backend) watch() {
	<-b.conn.Done()
	if b.stopping.Load() {
		return
	}
	err := fmt.Errorf("backend connection lost: %w", b.conn.Err())
	select {
	case <-b.done:
		if b.waitErr != nil {
			err = fmt.Errorf("backend exited: %w", b.waitErr)
		}
	case <-time.After(drainTimeout):
		b.program.kill()
	}
	if !b.stopping.Load() && b.host.ctx.Err() == nil {
		b.host.reg.backendFailed(b.host, err)
	}
}

func (r *backendRunner) stop(ctx context.Context) error {
	b := r.backend
	if b == nil {
		return nil
	}
	b.stopping.Store(true)
	r.backend = nil
	ctx, cancel := context.WithTimeout(ctx, exitTimeout)
	defer cancel()
	stopKill := context.AfterFunc(ctx, b.program.kill)
	defer stopKill()
	if _, err := b.conn.Call(ctx, "shutdown", struct{}{}); err != nil {
		b.program.kill()
	}
	b.program.stdin.Close()
	<-b.done
	return nil
}

func (b *backend) notify(method string, params any) {
	if err := b.conn.Notify(method, params); err != nil && !b.stopping.Load() {
		b.host.log.Debug("notify backend", "method", method, "err", err)
	}
}

type serviceProxy struct {
	conn *jsonrpc.Conn
	name string
}

func (s serviceProxy) Call(ctx context.Context, method string, args json.RawMessage) (any, error) {
	in := sdk.ServiceParams{Service: s.name, Method: method, Args: args}
	if login, ok := sdk.LoginOf(ctx); ok {
		in.Login = &login
	}
	return s.conn.Call(ctx, "serviceCall", in)
}

type logWriter struct{ h *Host }

func (l logWriter) Write(b []byte) (int, error) {
	for line := range strings.SplitSeq(strings.TrimRight(string(b), "\n"), "\n") {
		if line != "" {
			l.h.log.Info("stderr", "line", line)
		}
	}
	return len(b), nil
}
