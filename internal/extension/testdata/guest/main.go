package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"time"

	"github.com/Wailscord/app/sdk"
	"github.com/Wailscord/app/sdk/snowflake"
)

func main() { sdk.Run(start) }

func start(_ context.Context, h *sdk.Host) error {
	if h.Setting("fail") == true {
		return errors.New("bad configuration")
	}
	if _, err := h.Subscribe(sdk.TopicDispatch+"*", func(ev sdk.Event) {
		if d, ok := ev.Dispatch(); ok {
			h.Emit("seen", d.Type)
		}
	}); err != nil {
		return err
	}
	h.OnSettingChange(func(key string, value any) { h.Emit("setting", []any{key, value, h.Setting(key)}) })
	h.HandleTools(func(ctx context.Context, call sdk.ToolCall) (any, error) {
		login, _ := sdk.LoginOf(ctx)
		return []any{call.Name, call.Arguments, call.Targets, login.AccountID}, nil
	})
	if err := h.Provide("guest.echo", sdk.ServiceFunc(func(_ context.Context, method string, args json.RawMessage) (any, error) {
		return []any{method, args}, nil
	})); err != nil {
		return err
	}
	h.OnStop(func(ctx context.Context) error {
		if err := h.Store(ctx, "stopping", true); err != nil {
			return err
		}
		return os.WriteFile(filepath.Join(h.DataDir(), "stopped"), []byte(h.ID()), 0o600)
	})
	handlers(h)
	return nil
}

func handlers(h *sdk.Host) {
	h.Handle("request", func(ctx context.Context, args json.RawMessage) (any, error) {
		var in struct{ Method, Path string }
		if err := json.Unmarshal(args, &in); err != nil {
			return nil, err
		}
		ctx = sdk.WithReason(sdk.WithLogin(ctx, h.Discord().CurrentLogin()), "because")
		out, err := h.Discord().Request(ctx, in.Method, in.Path, nil, nil)
		if api, ok := errors.AsType[*sdk.APIError](err); ok {
			return api.Code, nil
		}
		return out, err
	})
	h.Handle("settings", func(ctx context.Context, _ json.RawMessage) (any, error) {
		checked := false
		err := h.Discord().UpdateUserSettings(sdk.WithSettingsGuard(ctx, func() (*int, error) {
			checked = true
			return new(7), nil
		}), json.RawMessage(`{}`))
		return checked, err
	})
	h.Handle("channel", func(context.Context, json.RawMessage) (any, error) {
		info, ok := h.Discord().State().ChannelInfo(snowflake.ID(5))
		return []any{info.Name, ok}, nil
	})
	h.Handle("sleep", func(ctx context.Context, _ json.RawMessage) (any, error) {
		select {
		case <-ctx.Done():
			h.Emit("cancelled", nil)
			return nil, ctx.Err()
		case <-time.After(time.Minute):
			return nil, nil
		}
	})
	h.Handle("store", func(ctx context.Context, args json.RawMessage) (any, error) {
		if err := h.Store(ctx, "key", args); err != nil {
			return nil, err
		}
		var out any
		_, err := h.Load(ctx, "key", &out)
		return out, err
	})
	h.Handle("escape", func(context.Context, json.RawMessage) (any, error) {
		return os.Symlink("../..", filepath.Join(h.DataDir(), "up")) == nil, nil
	})
	h.Handle("exit", func(context.Context, json.RawMessage) (any, error) {
		os.Exit(3)
		return nil, nil
	})
	h.Handle("fetch", func(ctx context.Context, _ json.RawMessage) (any, error) {
		return h.Fetch(ctx, sdk.FetchRequest{URL: "https://example.com"})
	})
}
