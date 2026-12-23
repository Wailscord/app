package sdk

import (
	"context"
	"encoding/json"
	"net/url"

	"github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/jsonrpc"
	"github.com/Wailscord/app/sdk/snowflake"
)

type remoteDiscord struct{ h *Host }

func loginParam(ctx context.Context) *Login {
	if login, ok := LoginOf(ctx); ok {
		return &login
	}
	return nil
}

func ask[T any](h *Host, method string, params any) T {
	var out T
	if err := h.call(h.ctx, method, params, &out); err != nil && h.ctx.Err() == nil {
		h.log.Warn("read from Wailscord", "method", method, "err", err)
	}
	return out
}

func (d remoteDiscord) Connected() bool     { return ask[bool](d.h, "discord.connected", struct{}{}) }
func (d remoteDiscord) CurrentLogin() Login { return ask[Login](d.h, "discord.login", struct{}{}) }
func (d remoteDiscord) SessionID() string   { return ask[string](d.h, "discord.sessionId", struct{}{}) }
func (d remoteDiscord) State() State        { return remoteState(d) }

func (d remoteDiscord) Request(ctx context.Context, method, path string, query url.Values, body json.RawMessage) (json.RawMessage, error) {
	return d.h.conn.Call(ctx, "discord.request", RequestParams{Method: method, Path: path, Query: query, Body: body, Reason: ReasonOf(ctx), Login: loginParam(ctx)})
}

func (d remoteDiscord) UpdateUserSettings(ctx context.Context, patch json.RawMessage) error {
	in := SettingsParams{Patch: patch, Login: loginParam(ctx)}
	if guard := SettingsGuardOf(ctx); guard != nil {
		h := d.h
		h.mu.Lock()
		h.nextID++
		in.Guard = h.nextID
		h.guards[in.Guard] = guardEntry{ctx, guard}
		h.mu.Unlock()
		defer func() {
			h.mu.Lock()
			delete(h.guards, in.Guard)
			h.mu.Unlock()
		}()
	}
	return d.h.call(ctx, "discord.updateUserSettings", in, nil)
}

func (d remoteDiscord) Upload(ctx context.Context, channelID snowflake.ID, name string, data []byte) (string, error) {
	var out string
	err := d.h.call(ctx, "discord.upload", UploadParams{ChannelID: channelID, Name: name, Data: data, Login: loginParam(ctx)}, &out)
	return out, err
}

func (d remoteDiscord) CreateSticker(ctx context.Context, guildID snowflake.ID, s Sticker) (json.RawMessage, error) {
	return d.h.conn.Call(ctx, "discord.createSticker", StickerParams{GuildID: guildID, Sticker: s, Reason: ReasonOf(ctx), Login: loginParam(ctx)})
}

func (d remoteDiscord) GatewaySend(ctx context.Context, op int, data any) error {
	raw, err := jsonrpc.Marshal(data)
	if err != nil {
		return err
	}
	return d.h.call(ctx, "discord.gatewaySend", GatewayParams{Op: op, Data: raw, Login: loginParam(ctx)}, nil)
}

type remoteState struct{ h *Host }

func object(raw json.RawMessage) (json.RawMessage, bool) {
	return raw, len(raw) > 0 && string(raw) != "null"
}

func (s remoteState) read(name string, in StateParams) json.RawMessage {
	return ask[json.RawMessage](s.h, "state."+name, in)
}

func (s remoteState) Me() (json.RawMessage, bool) { return object(s.read("me", StateParams{})) }

func (s remoteState) Guilds() []json.RawMessage {
	return ask[[]json.RawMessage](s.h, "state.guilds", StateParams{})
}

func (s remoteState) CanViewGuild(id snowflake.ID) bool {
	return ask[bool](s.h, "state.canViewGuild", StateParams{ID: id})
}

func (s remoteState) Channels(guildID snowflake.ID) []json.RawMessage {
	return ask[[]json.RawMessage](s.h, "state.channels", StateParams{ID: guildID})
}

func (s remoteState) ScheduledEvents(guildID snowflake.ID) []discord.ScheduledEventSummary {
	return ask[[]discord.ScheduledEventSummary](s.h, "state.scheduledEvents", StateParams{ID: guildID})
}

func (s remoteState) PrivateChannels() []json.RawMessage {
	return ask[[]json.RawMessage](s.h, "state.privateChannels", StateParams{})
}

func (s remoteState) VoiceStates(guildID snowflake.ID) []discord.VoiceState {
	return ask[[]discord.VoiceState](s.h, "state.voiceStates", StateParams{ID: guildID})
}

func (s remoteState) Lookup(kind Entity, ids ...snowflake.ID) (json.RawMessage, bool) {
	return object(s.read("lookup", StateParams{Kind: kind, IDs: ids}))
}

func (s remoteState) GuildExpressions(guildID snowflake.ID) []discord.ExpressionSummary {
	return ask[[]discord.ExpressionSummary](s.h, "state.guildExpressions", StateParams{ID: guildID})
}

func (s remoteState) GuildSounds(guildID snowflake.ID) []discord.ExpressionSummary {
	return ask[[]discord.ExpressionSummary](s.h, "state.guildSounds", StateParams{ID: guildID})
}

func (s remoteState) GuildExpression(kind Entity, id snowflake.ID) (json.RawMessage, snowflake.ID) {
	out := ask[ExpressionResult](s.h, "state.guildExpression", StateParams{Kind: kind, ID: id})
	return out.Object, out.GuildID
}

func (s remoteState) ChannelInfo(id snowflake.ID) (ChannelInfo, bool) {
	info := ask[*ChannelInfo](s.h, "state.channelInfo", StateParams{ID: id})
	if info == nil {
		return ChannelInfo{}, false
	}
	return *info, true
}

func (s remoteState) permissions(method string, id snowflake.ID) (uint64, bool) {
	bits := ask[*discord.Permissions](s.h, method, StateParams{ID: id})
	if bits == nil {
		return 0, false
	}
	return uint64(*bits), true
}

func (s remoteState) Permissions(channelID snowflake.ID) (uint64, bool) {
	return s.permissions("state.permissions", channelID)
}

func (s remoteState) GuildPermissions(guildID snowflake.ID) (uint64, bool) {
	return s.permissions("state.guildPermissions", guildID)
}

func (s remoteState) Messages(channelID snowflake.ID, limit int) []json.RawMessage {
	return ask[[]json.RawMessage](s.h, "state.messages", StateParams{ID: channelID, Limit: limit})
}

func (s remoteState) Settings() (json.RawMessage, bool) {
	return object(s.read("settings", StateParams{}))
}

func (s remoteState) SettingsRestrictions() discord.SettingsRestrictions {
	out := ask[*discord.SettingsRestrictions](s.h, "state.settingsRestrictions", StateParams{})
	if out == nil {
		return discord.SettingsRestrictions{ForceRequests: true}
	}
	return *out
}

func (s remoteState) GuildSettings() []json.RawMessage {
	return ask[[]json.RawMessage](s.h, "state.guildSettings", StateParams{})
}
