// Package hostrpc answers the "discord" and "state" requests of an extension with an implementation of
// [sdk.Discord]. Wailscord and the test host in package sdktest both use it.
package hostrpc

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/Wailscord/app/sdk"
	"github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/jsonrpc"
)

// Guard asks the extension about a settings change right before it is saved.
type Guard func(ctx context.Context, id int64) (*int, error)

// AskGuard returns a [Guard] that sends the question over conn.
func AskGuard(conn *jsonrpc.Conn) Guard {
	return func(ctx context.Context, id int64) (*int, error) {
		raw, err := conn.Call(ctx, "guard", sdk.GuardParams{ID: id})
		if err != nil {
			return nil, err
		}
		var out sdk.GuardResult
		err = json.Unmarshal(raw, &out)
		return out.Version, err
	}
}

type request struct {
	discord sdk.Discord
	params  json.RawMessage
	guard   Guard
}

type method struct {
	permission sdk.Permission
	call       func(ctx context.Context, r request) (any, error)
}

func with[T any](fn func(ctx context.Context, r request, in T) (any, error)) func(context.Context, request) (any, error) {
	return func(ctx context.Context, r request) (any, error) {
		var in T
		if err := json.Unmarshal(r.params, &in); err != nil {
			return nil, err
		}
		return fn(ctx, r, in)
	}
}

func state(fn func(s sdk.State, in sdk.StateParams) any) method {
	return method{sdk.PermDiscordRead, with(func(_ context.Context, r request, in sdk.StateParams) (any, error) {
		return fn(r.discord.State(), in), nil
	})}
}

func found[T any](v T, ok bool) any {
	if !ok {
		return nil
	}
	return v
}

var methods = map[string]method{
	"discord.connected": {"", func(_ context.Context, r request) (any, error) { return r.discord.Connected(), nil }},
	"discord.login": {sdk.PermDiscordRead, func(_ context.Context, r request) (any, error) {
		return r.discord.CurrentLogin(), nil
	}},
	"discord.sessionId": {sdk.PermDiscordRead, func(_ context.Context, r request) (any, error) {
		return r.discord.SessionID(), nil
	}},
	"discord.request": {"", with(func(ctx context.Context, r request, in sdk.RequestParams) (any, error) {
		out, err := r.discord.Request(sdk.WithReason(in.Login.Context(ctx), in.Reason), requestMethod(in), in.Path, in.Query, in.Body)
		if len(out) == 0 {
			out = json.RawMessage("null")
		}
		return out, err
	})},
	"discord.updateUserSettings": {sdk.PermDiscordWrite, with(func(ctx context.Context, r request, in sdk.SettingsParams) (any, error) {
		ctx = in.Login.Context(ctx)
		if in.Guard != 0 {
			ctx = sdk.WithSettingsGuard(ctx, func() (*int, error) { return r.guard(ctx, in.Guard) })
		}
		return nil, r.discord.UpdateUserSettings(ctx, in.Patch)
	})},
	"discord.upload": {sdk.PermDiscordWrite, with(func(ctx context.Context, r request, in sdk.UploadParams) (any, error) {
		return r.discord.Upload(in.Login.Context(ctx), in.ChannelID, in.Name, in.Data)
	})},
	"discord.createSticker": {sdk.PermDiscordWrite, with(func(ctx context.Context, r request, in sdk.StickerParams) (any, error) {
		return r.discord.CreateSticker(sdk.WithReason(in.Login.Context(ctx), in.Reason), in.GuildID, in.Sticker)
	})},
	"discord.gatewaySend": {sdk.PermGateway, with(func(ctx context.Context, r request, in sdk.GatewayParams) (any, error) {
		return nil, r.discord.GatewaySend(in.Login.Context(ctx), in.Op, in.Data)
	})},
	"state.me":              state(func(s sdk.State, _ sdk.StateParams) any { return found(s.Me()) }),
	"state.guilds":          state(func(s sdk.State, _ sdk.StateParams) any { return s.Guilds() }),
	"state.canViewGuild":    state(func(s sdk.State, in sdk.StateParams) any { return s.CanViewGuild(in.ID) }),
	"state.channels":        state(func(s sdk.State, in sdk.StateParams) any { return s.Channels(in.ID) }),
	"state.scheduledEvents": state(func(s sdk.State, in sdk.StateParams) any { return s.ScheduledEvents(in.ID) }),
	"state.privateChannels": state(func(s sdk.State, _ sdk.StateParams) any { return s.PrivateChannels() }),
	"state.voiceStates":     state(func(s sdk.State, in sdk.StateParams) any { return s.VoiceStates(in.ID) }),
	"state.lookup": state(func(s sdk.State, in sdk.StateParams) any {
		return found(s.Lookup(in.Kind, in.IDs...))
	}),
	"state.guildExpressions": state(func(s sdk.State, in sdk.StateParams) any { return s.GuildExpressions(in.ID) }),
	"state.guildSounds":      state(func(s sdk.State, in sdk.StateParams) any { return s.GuildSounds(in.ID) }),
	"state.guildExpression": state(func(s sdk.State, in sdk.StateParams) any {
		object, guild := s.GuildExpression(in.Kind, in.ID)
		return sdk.ExpressionResult{Object: object, GuildID: guild}
	}),
	"state.channelInfo": state(func(s sdk.State, in sdk.StateParams) any { return found(s.ChannelInfo(in.ID)) }),
	"state.permissions": state(func(s sdk.State, in sdk.StateParams) any {
		bits, ok := s.Permissions(in.ID)
		return found(discord.Permissions(bits), ok)
	}),
	"state.guildPermissions": state(func(s sdk.State, in sdk.StateParams) any {
		bits, ok := s.GuildPermissions(in.ID)
		return found(discord.Permissions(bits), ok)
	}),
	"state.messages":             state(func(s sdk.State, in sdk.StateParams) any { return s.Messages(in.ID, in.Limit) }),
	"state.settings":             state(func(s sdk.State, _ sdk.StateParams) any { return found(s.Settings()) }),
	"state.settingsRestrictions": state(func(s sdk.State, _ sdk.StateParams) any { return s.SettingsRestrictions() }),
	"state.guildSettings":        state(func(s sdk.State, _ sdk.StateParams) any { return s.GuildSettings() }),
}

func requestMethod(in sdk.RequestParams) string {
	if in.Method == "" {
		return http.MethodGet
	}
	return strings.ToUpper(in.Method)
}

// Handles reports whether [Call] knows a method.
func Handles(name string) bool {
	_, ok := methods[name]
	return ok
}

// Permission returns what the manifest must allow for a request. It is empty if the request needs none.
func Permission(name string, params json.RawMessage) sdk.Permission {
	if name != "discord.request" {
		return methods[name].permission
	}
	var in sdk.RequestParams
	if json.Unmarshal(params, &in) == nil && requestMethod(in) == http.MethodGet {
		return sdk.PermDiscordRead
	}
	return sdk.PermDiscordWrite
}

// Call answers a request. Check [Permission] first.
func Call(ctx context.Context, d sdk.Discord, guard Guard, name string, params json.RawMessage) (any, error) {
	m, ok := methods[name]
	if !ok {
		return nil, sdk.ErrUnknownMethod
	}
	return m.call(ctx, request{d, params, guard})
}
