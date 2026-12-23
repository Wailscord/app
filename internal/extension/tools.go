package extension

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/Wailscord/app/sdk"
)

func (h *Host) HandleTools(fn sdk.ToolFunc) {
	h.mu.Lock()
	if h.ctx.Err() == nil {
		h.tools = fn
	}
	h.mu.Unlock()
}

func (h *Host) Tools() []sdk.ToolProvider {
	r := h.reg
	out := []sdk.ToolProvider{}
	for _, id := range r.order() {
		r.mu.Lock()
		if e := r.entries[id]; e != nil && e.status == StatusRunning && len(e.m.Tools) > 0 {
			out = append(out, sdk.ToolProvider{ID: id, Name: e.m.Name, Tools: e.m.Tools})
		}
		r.mu.Unlock()
	}
	return out
}

func (h *Host) WatchTools(fn func()) {
	r := h.reg
	r.mu.Lock()
	defer r.mu.Unlock()
	if h.ctx.Err() == nil {
		r.toolWatchers = append(r.toolWatchers, toolWatcher{h, fn})
	}
}

type toolWatcher struct {
	host *Host
	fn   func()
}

func (r *Registry) toolsChanged(m sdk.Manifest) {
	if len(m.Tools) == 0 {
		return
	}
	r.mu.Lock()
	watchers := slices.Clone(r.toolWatchers)
	r.mu.Unlock()
	for _, w := range watchers {
		if w.host.ctx.Err() == nil {
			w.fn()
		}
	}
}

func (h *Host) CallTool(ctx context.Context, provider string, call sdk.ToolCall) (any, error) {
	owner, err := h.reg.running(provider)
	if err != nil {
		return nil, err
	}
	if !slices.ContainsFunc(owner.m.Tools, func(t sdk.Tool) bool { return t.Name == call.Name }) {
		return nil, fmt.Errorf("%w: %s", sdk.ErrUnknownMethod, call.Name)
	}
	owner.mu.Lock()
	fn := owner.tools
	owner.mu.Unlock()
	if fn == nil {
		return nil, errors.New("the extension does not handle its tools")
	}
	return h.invoke(ctx, owner, func(ctx context.Context) (any, error) { return fn(ctx, call) })
}
