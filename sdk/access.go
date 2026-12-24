package sdk

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"time"

	"github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

// ErrOffline is returned while nobody is signed in to Discord.
var ErrOffline = errors.New("not logged in to Discord")

// ErrPermission is returned if the manifest lacks the permission for a call.
var ErrPermission = errors.New("permission not granted in the manifest")

// ErrUnknownMethod is returned for a method nobody handles.
var ErrUnknownMethod = errors.New("unknown method")

// ErrNotRunning is returned by calls to an extension that is off.
var ErrNotRunning = errors.New("extension is not running")

// APIError is an error that Discord's API answered with.
type APIError struct {
	// Status is the HTTP status.
	Status int `json:"status"`
	// Code is Discord's error code, or zero if the answer had none.
	Code    int    `json:"code,omitempty"`
	Message string `json:"message,omitempty"`
	// Errors names the invalid fields of a request.
	Errors json.RawMessage `json:"errors,omitempty"`
	// RetryAfter is how long a rate limit lasts.
	RetryAfter time.Duration `json:"retryAfter,omitempty"`
	// Captcha means Discord wants a CAPTCHA, which only the user can solve in the app.
	Captcha bool `json:"captcha,omitempty"`
	// Blocked means a page of Cloudflare answered in place of Discord.
	Blocked bool `json:"blocked,omitempty"`
}

func (e *APIError) Error() string {
	return fmt.Sprintf("discord answered %d (code %d): %s", e.Status, e.Code, e.Message)
}

// NetworkError means the request got no answer.
type NetworkError struct{ Message string }

func (e *NetworkError) Error() string { return e.Message }

// Login identifies one sign-in without any credential. The zero value means offline.
type Login struct {
	AccountID  snowflake.ID `json:"accountId"`
	Generation uint64       `json:"generation"`
}

// Context ties ctx to the sign-in like [WithLogin]. A nil login leaves ctx as it is.
func (l *Login) Context(ctx context.Context) context.Context {
	if l == nil {
		return ctx
	}
	return WithLogin(ctx, *l)
}

type (
	loginKey  struct{}
	reasonKey struct{}
	guardKey  struct{}
)

// WithLogin makes requests fail if the user signed out or in again after login was read.
// Use it for work that waits for an approval.
func WithLogin(ctx context.Context, login Login) context.Context {
	return context.WithValue(ctx, loginKey{}, login)
}

// LoginOf returns the login set by [WithLogin].
func LoginOf(ctx context.Context) (Login, bool) {
	login, ok := ctx.Value(loginKey{}).(Login)
	return login, ok
}

// WithReason sets what the server's audit log shows for a request.
func WithReason(ctx context.Context, reason string) context.Context {
	return context.WithValue(ctx, reasonKey{}, reason)
}

// ReasonOf returns the text set by [WithReason].
func ReasonOf(ctx context.Context) string {
	reason, _ := ctx.Value(reasonKey{}).(string)
	return reason
}

// SettingsGuard decides about a change to user settings right before it is saved. Return an error to cancel the change,
// otherwise the version of the settings you checked, or nil. You can read [State] in the guard, but don't save settings
// from it.
type SettingsGuard func() (*int, error)

// WithSettingsGuard runs guard after earlier changes finished and before [Discord.UpdateUserSettings] saves.
func WithSettingsGuard(ctx context.Context, guard SettingsGuard) context.Context {
	return context.WithValue(ctx, guardKey{}, guard)
}

// SettingsGuardOf returns the guard set by [WithSettingsGuard].
func SettingsGuardOf(ctx context.Context) SettingsGuard {
	guard, _ := ctx.Value(guardKey{}).(SettingsGuard)
	return guard
}

// Sticker is a new sticker of a server.
type Sticker struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	// Tags is the related emoji.
	Tags        string `json:"tags"`
	Filename    string `json:"filename"`
	ContentType string `json:"contentType"`
	Data        []byte `json:"data"`
}

// Discord is the signed-in account. Requests go through the app's connection and share its rate limits.
type Discord interface {
	// Connected reports whether the gateway session is ready.
	Connected() bool
	// CurrentLogin returns the signed-in account. It returns zero while Family Center blocks the account.
	CurrentLogin() Login
	// Request sends a request to Discord's API and returns the body of the answer. The path starts after /api/v9.
	Request(ctx context.Context, method, path string, query url.Values, body json.RawMessage) (json.RawMessage, error)
	// UpdateUserSettings changes user settings. The patch is a part of PreloadedUserSettings as protobuf JSON.
	UpdateUserSettings(ctx context.Context, patch json.RawMessage) error
	// Upload stores a file for a message in the channel and returns the name to send as uploaded_filename.
	Upload(ctx context.Context, channelID snowflake.ID, name string, data []byte) (string, error)
	// CreateSticker adds a sticker to a server.
	CreateSticker(ctx context.Context, guildID snowflake.ID, s Sticker) (json.RawMessage, error)
	// SessionID names the gateway session, which you need for interactions and to join a server. It is empty while offline.
	SessionID() string
	// GatewaySend sends a command over the gateway.
	GatewaySend(ctx context.Context, op int, d any) error
	// State returns what the client knows. It is empty until the account is connected.
	State() State
}

// Entity is a kind of Discord object.
type Entity string

// Entities that [State.Lookup] finds, with the IDs each takes.
const (
	EntityUser       Entity = "user"       // user ID
	EntityGuild      Entity = "guild"      // guild ID
	EntityChannel    Entity = "channel"    // channel or thread ID
	EntityMessage    Entity = "message"    // channel ID, message ID
	EntityAttachment Entity = "attachment" // channel ID, message ID, attachment ID
	EntityMember     Entity = "member"     // guild ID, user ID
	EntityRole       Entity = "role"       // guild ID, role ID
	EntityEvent      Entity = "event"      // guild ID, scheduled event ID
	EntityStage      Entity = "stage"      // channel ID, live Stage instance ID
	EntitySound      Entity = "sound"      // guild ID, sound ID
	EntityEmoji      Entity = "emoji"      // emoji ID, optional guild ID
	EntitySticker    Entity = "sticker"    // sticker ID, optional guild ID
)

// EntityApplication is the app assigned to a channel, by channel ID and app ID, which [State.Lookup] doesn't find.
const EntityApplication Entity = "application"

// ChannelInfo says what a channel is and what the account may do in it.
type ChannelInfo struct {
	ID            snowflake.ID `json:"id"`
	GuildID       snowflake.ID `json:"guildId,omitzero"`
	ParentID      snowflake.ID `json:"parentId,omitzero"`
	StageID       snowflake.ID `json:"stageId,omitzero"`
	ApplicationID snowflake.ID `json:"applicationId,omitzero"`
	Type          int          `json:"type"`
	Name          string       `json:"name"`
	// ViewDenied means the signed-in account cannot view this channel, even if it is public.
	ViewDenied bool `json:"viewDenied,omitempty"`
	// HistoryDenied means the account can see the channel but not its earlier messages.
	HistoryDenied bool `json:"historyDenied,omitempty"`
	// ParticipationDenied means the account can't take part in the server yet, for example because it is unverified.
	ParticipationDenied bool `json:"participationDenied,omitempty"`
	// DownloadsHidden means the channel, or the channel of the thread, hides downloads.
	DownloadsHidden bool `json:"downloadsHidden,omitempty"`
	// Public means @everyone may view the channel.
	Public  bool `json:"public"`
	DM      bool `json:"dm"`
	GroupDM bool `json:"groupDm"`
	// BotDM means a DM with a bot. Discord's own notices and server applications don't count.
	BotDM bool `json:"botDm"`
	// PendingRequest means nobody accepted this message request yet. Writing in it would accept it.
	PendingRequest bool `json:"pendingRequest,omitempty"`
	// SystemDM is a read-only conversation with a Discord system account.
	SystemDM   bool           `json:"systemDm,omitempty"`
	Thread     bool           `json:"thread"`
	Recipients []snowflake.ID `json:"recipients,omitempty"`
}

// ChannelAppBinding is the app assigned to a channel. Compare it before and after a lookup to notice a change.
type ChannelAppBinding struct {
	ChannelID     snowflake.ID `json:"id"`
	GuildID       snowflake.ID `json:"guild_id"`
	ApplicationID snowflake.ID `json:"application_id"`
	Type          int          `json:"type"`
}

// AppBinding returns the app of a channel, or zero if the channel has none the account can see.
func (c *ChannelInfo) AppBinding() ChannelAppBinding {
	if c.ID == 0 || c.GuildID == 0 || c.ApplicationID == 0 || !discord.SupportsChannelApp(c.Type) || c.ViewDenied || c.DM || c.GroupDM || c.Thread {
		return ChannelAppBinding{}
	}
	return ChannelAppBinding{ChannelID: c.ID, GuildID: c.GuildID, ApplicationID: c.ApplicationID, Type: c.Type}
}

// State is what Wailscord knows about Discord. Reading it never sends a request. Objects are Discord's JSON with later
// updates merged in, including fields this package doesn't know.
type State interface {
	// Me returns the current user.
	Me() (json.RawMessage, bool)
	// Guilds returns the servers the account is in.
	Guilds() []json.RawMessage
	// CanViewGuild reports whether the account can open a server.
	CanViewGuild(id snowflake.ID) bool
	// Channels returns the channels and active threads of a server.
	Channels(guildID snowflake.ID) []json.RawMessage
	// ScheduledEvents lists the active and coming events the account can see. The summaries lack the organizer, description
	// and location.
	ScheduledEvents(guildID snowflake.ID) []discord.ScheduledEventSummary
	// PrivateChannels returns DMs and group DMs.
	PrivateChannels() []json.RawMessage
	// VoiceStates lists who is in the voice channels of a server, or in DM calls for ID zero.
	VoiceStates(guildID snowflake.ID) []discord.VoiceState
	// Lookup finds an object by its IDs. See [Entity] for the IDs each kind takes.
	Lookup(kind Entity, ids ...snowflake.ID) (json.RawMessage, bool)
	// GuildExpressions lists a server's custom emoji and stickers. The summaries lack uploaders and roles.
	GuildExpressions(guildID snowflake.ID) []discord.ExpressionSummary
	// GuildSounds lists a server's sounds if the account has Create or Manage Expressions.
	GuildSounds(guildID snowflake.ID) []discord.ExpressionSummary
	// GuildExpression finds an emoji or sticker and the server that owns it. If the account can't see the server, it returns
	// only the ID. Zero means the expression is unknown.
	GuildExpression(kind Entity, id snowflake.ID) (json.RawMessage, snowflake.ID)
	// ChannelInfo describes a channel.
	ChannelInfo(id snowflake.ID) (ChannelInfo, bool)
	// Permissions returns the account's permission bits in a channel.
	Permissions(channelID snowflake.ID) (uint64, bool)
	// GuildPermissions returns the account's permission bits in a server.
	GuildPermissions(guildID snowflake.ID) (uint64, bool)
	// Messages returns up to limit loaded messages, the newest last.
	Messages(channelID snowflake.ID, limit int) []json.RawMessage
	// Settings returns the user settings, which are PreloadedUserSettings as protobuf JSON.
	Settings() (json.RawMessage, bool)
	// SettingsRestrictions says which privacy settings the account can't change.
	SettingsRestrictions() discord.SettingsRestrictions
	// GuildSettings returns the notification settings of every server, and one entry for DMs.
	GuildSettings() []json.RawMessage
}
