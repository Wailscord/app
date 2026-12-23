package extension

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"sync"
	"time"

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
	i := slices.IndexFunc(owner.m.Tools, func(t sdk.Tool) bool { return t.Name == call.Name })
	if i < 0 {
		return nil, fmt.Errorf("%w: %s", sdk.ErrUnknownMethod, call.Name)
	}
	if owner.m.Tools[i].Frontend {
		return h.invoke(ctx, owner, func(ctx context.Context) (any, error) { return h.reg.callWindow(ctx, provider, call) })
	}
	owner.mu.Lock()
	fn := owner.tools
	owner.mu.Unlock()
	if fn == nil {
		return nil, errors.New("the extension does not handle its tools")
	}
	return h.invoke(ctx, owner, func(ctx context.Context) (any, error) { return fn(ctx, call) })
}

const windowTimeout = 2 * time.Minute

type windowCalls struct {
	mu      sync.Mutex
	waiting map[string]chan windowResult
}

type windowCall struct {
	ID   string       `json:"id"`
	Ext  string       `json:"ext"`
	Call sdk.ToolCall `json:"call"`
}

type windowResult struct {
	value json.RawMessage
	err   error
}

func (c *windowCalls) begin() (string, <-chan windowResult) {
	id, done := rand.Text(), make(chan windowResult, 1)
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.waiting == nil {
		c.waiting = map[string]chan windowResult{}
	}
	c.waiting[id] = done
	return id, done
}

func (c *windowCalls) finish(id string, result windowResult) {
	c.mu.Lock()
	done := c.waiting[id]
	delete(c.waiting, id)
	c.mu.Unlock()
	if done != nil {
		done <- result
	}
}

func (r *Registry) callWindow(ctx context.Context, provider string, call sdk.ToolCall) (any, error) {
	id, done := r.window.begin()
	defer r.window.finish(id, windowResult{})
	r.emit("", "tool", windowCall{ID: id, Ext: provider, Call: call})
	ctx, cancel := context.WithTimeout(ctx, windowTimeout)
	defer cancel()
	select {
	case result := <-done:
		return result.value, result.err
	case <-ctx.Done():
		return nil, errors.New("the Wailscord window did not answer")
	}
}

func (r *Registry) FinishTool(id string, value json.RawMessage, problem string) {
	result := windowResult{value: value}
	if problem != "" {
		result = windowResult{err: errors.New(problem)}
	}
	r.window.finish(id, result)
}
