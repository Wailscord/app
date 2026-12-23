package extension

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/sdk"
	"github.com/Wailscord/app/sdk/hostrpc"
	"github.com/Wailscord/app/sdk/jsonrpc"
)

const maxFetchBody = 32 << 20

func (h *Host) need(perm sdk.Permission) error {
	if perm != "" && !h.m.Allows(perm) {
		return fmt.Errorf("%w: %s", sdk.ErrPermission, perm)
	}
	return nil
}

type hostMethod struct {
	permission sdk.Permission
	call       func(h *Host, ctx context.Context, params json.RawMessage) (any, error)
}

func takes[T any](fn func(h *Host, ctx context.Context, in T) (any, error)) func(*Host, context.Context, json.RawMessage) (any, error) {
	return func(h *Host, ctx context.Context, params json.RawMessage) (any, error) {
		var in T
		if err := json.Unmarshal(params, &in); err != nil {
			return nil, err
		}
		return fn(h, ctx, in)
	}
}

var hostMethods = map[string]hostMethod{
	"service.call": {sdk.PermServices, takes(func(h *Host, ctx context.Context, in sdk.ServiceParams) (any, error) {
		return h.CallService(in.Login.Context(ctx), in.Service, in.Method, in.Args)
	})},
	"tools.list": {sdk.PermTools, func(h *Host, _ context.Context, _ json.RawMessage) (any, error) { return h.Tools(), nil }},
	"tools.call": {sdk.PermTools, takes(func(h *Host, ctx context.Context, in sdk.ToolCallParams) (any, error) {
		return h.CallTool(ctx, in.Extension, in.Call)
	})},
	"storage.get": {sdk.PermStorage, takes(func(h *Host, _ context.Context, in sdk.StorageParams) (any, error) {
		return h.KV().Get(in.Key)
	})},
	"storage.set": {sdk.PermStorage, takes(func(h *Host, _ context.Context, in sdk.StorageParams) (any, error) {
		return nil, h.KV().Set(in.Key, in.Value)
	})},
	"storage.delete": {sdk.PermStorage, takes(func(h *Host, _ context.Context, in sdk.StorageParams) (any, error) {
		return nil, h.KV().Delete(in.Key)
	})},
	"fetch": {sdk.PermNetwork, takes(func(_ *Host, ctx context.Context, in sdk.FetchRequest) (any, error) { return fetch(ctx, in) })},
}

func (h *Host) serve(ctx context.Context, guard hostrpc.Guard, method string, params json.RawMessage) (any, error) {
	if hostrpc.Handles(method) {
		if err := h.need(hostrpc.Permission(method, params)); err != nil {
			return nil, err
		}
		return hostrpc.Call(ctx, h.Discord(), guard, method, params)
	}
	m, ok := hostMethods[method]
	if !ok {
		return nil, fmt.Errorf("%w: %s", sdk.ErrUnknownMethod, method)
	}
	if err := h.need(m.permission); err != nil {
		return nil, err
	}
	return m.call(h, ctx, params)
}

var fetchClient = &http.Client{Timeout: 2 * time.Minute}

func fetch(ctx context.Context, in sdk.FetchRequest) (*sdk.FetchResponse, error) {
	u, err := url.Parse(in.URL)
	if err != nil || u.Scheme != "https" && u.Scheme != "http" || u.Host == "" {
		return nil, fmt.Errorf("invalid address %q", in.URL)
	}
	req, err := http.NewRequestWithContext(ctx, in.Method, u.String(), bytes.NewReader(in.Body))
	if err != nil {
		return nil, err
	}
	for name, values := range in.Headers {
		for _, v := range values {
			req.Header.Add(name, v)
		}
	}
	res, err := fetchClient.Do(req)
	if err != nil {
		return nil, &sdk.NetworkError{Message: err.Error()}
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, maxFetchBody+1))
	if err != nil {
		return nil, &sdk.NetworkError{Message: err.Error()}
	}
	if len(body) > maxFetchBody {
		return nil, errors.New("the answer is larger than 32 MB")
	}
	return &sdk.FetchResponse{Status: res.StatusCode, Headers: res.Header, Body: body}, nil
}

func (b *backend) answer(ctx context.Context, method string, params json.RawMessage) (any, error) {
	h := b.host
	switch method {
	case "subscribe":
		var in sdk.SubscribeParams
		if err := json.Unmarshal(params, &in); err != nil {
			return nil, err
		}
		if err := h.need(sdk.PermEvents); err != nil {
			return nil, err
		}
		if !strings.HasPrefix(in.Topic, "discord.") {
			return nil, fmt.Errorf("unknown topic %q", in.Topic)
		}
		h.Subscribe(in.ID, in.Topic, func(ev bus.Event) { b.event(in.ID, ev) })
		return nil, nil
	case "provide", "service.watch":
		var in sdk.ServiceParams
		if err := json.Unmarshal(params, &in); err != nil {
			return nil, err
		}
		if method == "provide" {
			return nil, h.Provide(in.Service, serviceProxy{conn: b.conn, name: in.Service})
		}
		if err := h.need(sdk.PermServices); err != nil {
			return nil, err
		}
		h.WatchService(in.Service, func(available bool) {
			b.notify("serviceChanged", sdk.ServiceChange{Service: in.Service, Available: available})
		})
		return nil, nil
	case "tools.watch":
		if err := h.need(sdk.PermTools); err != nil {
			return nil, err
		}
		h.WatchTools(func() { b.notify("toolsChanged", struct{}{}) })
		return nil, nil
	}
	return h.serve(ctx, hostrpc.AskGuard(b.conn), method, params)
}

func (b *backend) event(id int64, ev bus.Event) {
	raw, err := jsonrpc.Marshal(ev.Payload)
	if err != nil {
		b.host.log.Warn("encode event", "topic", ev.Topic, "err", err)
		return
	}
	b.notify("event", sdk.EventParams{ID: id, Event: sdk.Event{Topic: ev.Topic, Payload: raw}})
}

func (b *backend) notified(_ context.Context, method string, params json.RawMessage) error {
	switch method {
	case "log":
		var in sdk.LogParams
		if err := json.Unmarshal(params, &in); err != nil {
			return err
		}
		args := make([]any, 0, 2*len(in.Attrs))
		for k, v := range in.Attrs {
			args = append(args, k, v)
		}
		level := map[string]slog.Level{"debug": slog.LevelDebug, "warn": slog.LevelWarn, "error": slog.LevelError}[in.Level]
		b.host.log.Log(context.Background(), level, in.Message, args...)
	case "emit":
		var in sdk.EmitParams
		if err := json.Unmarshal(params, &in); err != nil {
			return err
		}
		b.host.Emit(in.Event, in.Payload)
	case "unsubscribe":
		var in sdk.SubscribeParams
		if err := json.Unmarshal(params, &in); err != nil {
			return err
		}
		b.host.Unsubscribe(in.ID)
	default:
		return fmt.Errorf("%w: %s", sdk.ErrUnknownMethod, method)
	}
	return nil
}
