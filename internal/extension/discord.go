package extension

import (
	"context"
	"encoding/json"
	"net/url"

	"github.com/Wailscord/app/sdk"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type accountKey struct{}

func WithAccount(ctx context.Context, id snowflake.ID) context.Context {
	return context.WithValue(ctx, accountKey{}, id)
}

func MatchesLogin(ctx context.Context, current string, generation uint64, ready bool) bool {
	if id, bound := ctx.Value(accountKey{}).(snowflake.ID); bound && id.String() != current {
		return false
	}
	login, pinned := sdk.LoginOf(ctx)
	return !pinned || ready && login.AccountID.String() == current && login.Generation == generation
}

func CheckSettingsAccess(ctx context.Context) (*int, error) {
	if guard := sdk.SettingsGuardOf(ctx); guard != nil {
		return guard()
	}
	return nil, nil
}

type offline struct{}

func (offline) Connected() bool { return false }

func (offline) CurrentLogin() sdk.Login { return sdk.Login{} }

func (offline) Request(context.Context, string, string, url.Values, json.RawMessage) (json.RawMessage, error) {
	return nil, sdk.ErrOffline
}

func (offline) UpdateUserSettings(context.Context, json.RawMessage) error { return sdk.ErrOffline }

func (offline) Upload(context.Context, snowflake.ID, string, []byte) (string, error) {
	return "", sdk.ErrOffline
}

func (offline) CreateSticker(context.Context, snowflake.ID, sdk.Sticker) (json.RawMessage, error) {
	return nil, sdk.ErrOffline
}

func (offline) SessionID() string { return "" }

func (offline) GatewaySend(context.Context, int, any) error { return sdk.ErrOffline }

func (offline) State() sdk.State { return emptyState{} }

type emptyState struct{}

func (emptyState) Me() (json.RawMessage, bool)                                { return nil, false }
func (emptyState) Guilds() []json.RawMessage                                  { return nil }
func (emptyState) CanViewGuild(snowflake.ID) bool                             { return false }
func (emptyState) Channels(snowflake.ID) []json.RawMessage                    { return nil }
func (emptyState) PrivateChannels() []json.RawMessage                         { return nil }
func (emptyState) Lookup(sdk.Entity, ...snowflake.ID) (json.RawMessage, bool) { return nil, false }
func (emptyState) ChannelInfo(snowflake.ID) (sdk.ChannelInfo, bool)           { return sdk.ChannelInfo{}, false }
func (emptyState) Permissions(snowflake.ID) (uint64, bool)                    { return 0, false }
func (emptyState) GuildPermissions(snowflake.ID) (uint64, bool)               { return 0, false }
func (emptyState) Messages(snowflake.ID, int) []json.RawMessage               { return nil }
func (emptyState) Settings() (json.RawMessage, bool)                          { return nil, false }
func (emptyState) VoiceStates(snowflake.ID) []types.VoiceState                { return nil }
func (emptyState) GuildSettings() []json.RawMessage                           { return nil }

func (emptyState) ScheduledEvents(snowflake.ID) []types.ScheduledEventSummary { return nil }
func (emptyState) GuildExpressions(snowflake.ID) []types.ExpressionSummary    { return nil }
func (emptyState) GuildSounds(snowflake.ID) []types.ExpressionSummary         { return nil }

func (emptyState) SettingsRestrictions() types.SettingsRestrictions {
	return types.SettingsRestrictions{ForceRequests: true}
}

func (emptyState) GuildExpression(sdk.Entity, snowflake.ID) (json.RawMessage, snowflake.ID) {
	return nil, 0
}
