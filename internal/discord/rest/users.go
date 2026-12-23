package rest

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (c *Client) Me(ctx context.Context) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Me()})
}

func (c *Client) FetchCurrentUser(ctx context.Context, withAnalyticsToken bool) (json.RawMessage, error) {
	var qs Query
	qs.boolean("with_analytics_token", withAnalyticsToken)
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Me(), query: qs})
}

type ProfileQuery struct {
	Type                   string
	WithMutualGuilds       *bool
	WithMutualFriends      *bool
	WithMutualFriendsCount *bool
	GuildID                snowflake.ID
	ConnectionsRoleID      snowflake.ID
	JoinRequestID          snowflake.ID
}

func (c *Client) UserProfile(ctx context.Context, userID snowflake.ID, q ProfileQuery) (json.RawMessage, error) {
	var qs Query
	qs.str("type", q.Type)
	qs.optBool("with_mutual_guilds", q.WithMutualGuilds)
	qs.optBool("with_mutual_friends", q.WithMutualFriends)
	if q.WithMutualFriendsCount != nil {
		qs.boolean("with_mutual_friends_count", *q.WithMutualFriendsCount && (q.WithMutualFriends == nil || !*q.WithMutualFriends))
	}
	qs.id("guild_id", q.GuildID)
	qs.id("connections_role_id", q.ConnectionsRoleID)
	qs.id("join_request_id", q.JoinRequestID)
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.UserProfile(userID.String()), query: qs})
}

func (c *Client) Note(ctx context.Context, userID snowflake.ID) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Note(userID.String())})
}

func (c *Client) SetNote(ctx context.Context, userID snowflake.ID, note string) error {
	body := struct {
		Note string `json:"note"`
	}{note}
	_, err := c.send(ctx, call{method: http.MethodPut, path: Endpoints.Note(userID.String()), body: body})
	return err
}

const (
	RelationshipFriend          = 1
	RelationshipBlocked         = 2
	RelationshipPendingIncoming = 3
	RelationshipPendingOutgoing = 4
)

func (c *Client) Relationships(ctx context.Context) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.UserRelationships("")})
}

func (c *Client) SendFriendRequest(ctx context.Context, tag string, ctxProps ContextProperties) (json.RawMessage, error) {
	name, disc, _ := strings.Cut(tag, "#")
	var d *int
	if n, err := strconv.Atoi(disc); err == nil {
		d = &n
	}
	body := struct {
		Username      string `json:"username"`
		Discriminator *int   `json:"discriminator"`
	}{name, d}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.UserRelationships(""), body: body, context: ctxProps})
}

type RelationshipParams struct {
	Type                   *int  `json:"type,omitempty"`
	FromFriendSuggestion   *bool `json:"from_friend_suggestion,omitempty"`
	ConfirmStrangerRequest *bool `json:"confirm_stranger_request,omitempty"`
}

func (c *Client) PutRelationship(ctx context.Context, userID snowflake.ID, p RelationshipParams, ctxProps ContextProperties) error {
	_, err := c.send(ctx, call{method: http.MethodPut, path: Endpoints.UserRelationship(userID.String()), body: p, context: ctxProps})
	return err
}

func (c *Client) BlockUser(ctx context.Context, userID snowflake.ID, ctxProps ContextProperties) error {
	return c.PutRelationship(ctx, userID, RelationshipParams{Type: new(RelationshipBlocked)}, ctxProps)
}

func (c *Client) RemoveRelationship(ctx context.Context, userID snowflake.ID, ctxProps ContextProperties) error {
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.UserRelationship(userID.String()), context: ctxProps})
	return err
}

func (c *Client) SetFriendNickname(ctx context.Context, userID snowflake.ID, nickname string) error {
	body := struct {
		Nickname string `json:"nickname"`
	}{nickname}
	_, err := c.send(ctx, call{method: http.MethodPatch, path: Endpoints.UserRelationship(userID.String()), body: body})
	return err
}

func (c *Client) CreateDM(ctx context.Context, recipients []snowflake.ID, location string) (json.RawMessage, error) {
	var cl call
	if location != "" {
		cl.context = Location(location)
		cl.retries = 3
	}
	return c.createDM(ctx, recipients, cl)
}

func (c *Client) createDM(ctx context.Context, recipients []snowflake.ID, cl call) (json.RawMessage, error) {
	cl.method, cl.path = http.MethodPost, Endpoints.UserChannels()
	cl.body = struct {
		Recipients []snowflake.ID `json:"recipients"`
	}{recipients}
	return c.raw(ctx, cl)
}

func (c *Client) DMChannel(ctx context.Context, userID snowflake.ID) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.DMChannel(userID.String())})
}

func (c *Client) CloseDM(ctx context.Context, channelID snowflake.ID, silent bool) error {
	var qs Query
	qs.boolean("silent", silent)
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.Channel(channelID.String()), query: qs})
	return err
}

const (
	SettingsPreloaded    = 1
	SettingsFrecency     = 2
	SettingsTestSettings = 3
)

func (c *Client) SettingsProto(ctx context.Context, settingsType int) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.UserSettingsProto(strconv.Itoa(settingsType))})
}

func (c *Client) UpdateSettingsProto(ctx context.Context, settingsType int, settings string, requiredDataVersion *int) (json.RawMessage, error) {
	body := struct {
		Settings            string `json:"settings"`
		RequiredDataVersion *int   `json:"required_data_version,omitempty"`
	}{settings, requiredDataVersion}
	return c.raw(ctx, call{method: http.MethodPatch, path: Endpoints.UserSettingsProto(strconv.Itoa(settingsType)), body: body})
}

func (c *Client) UpdateGuildSettings(ctx context.Context, guildID snowflake.ID, settings json.RawMessage) (json.RawMessage, error) {
	g := "@me"
	if !guildID.IsZero() {
		g = guildID.String()
	}
	return c.raw(ctx, call{method: http.MethodPatch, path: Endpoints.UserGuildSettings(g), body: settings})
}

func (c *Client) UpdateGuildSettingsBulk(ctx context.Context, settings json.RawMessage) (json.RawMessage, error) {
	body := struct {
		Guilds json.RawMessage `json:"guilds"`
	}{settings}
	return c.raw(ctx, call{method: http.MethodPatch, path: Endpoints.UserGuildSettingsBulk(), body: body})
}

func (c *Client) Consent(ctx context.Context) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.SettingsConsent()})
}

func (c *Client) SetConsent(ctx context.Context, grant, revoke []string) (json.RawMessage, error) {
	if grant == nil {
		grant = []string{}
	}
	if revoke == nil {
		revoke = []string{}
	}
	body := struct {
		Grant  []string `json:"grant"`
		Revoke []string `json:"revoke"`
	}{grant, revoke}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.SettingsConsent(), body: body})
}

func (c *Client) Connections(ctx context.Context) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Connections(), omitTrace: true})
}
