package rest

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (c *Client) SearchGuildMembers(ctx context.Context, guildID snowflake.ID, body json.RawMessage) (json.RawMessage, error) {
	resp, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.GuildMemberSearch(guildID.String()), body: body})
	if err != nil {
		return nil, err
	}
	if resp.Status == http.StatusAccepted {
		var b struct {
			RetryAfter float64 `json:"retry_after"`
		}
		_ = json.Unmarshal(resp.Body, &b)
		return nil, &IndexingError{RetryAfter: time.Duration(b.RetryAfter * float64(time.Second)), Body: resp.Body}
	}
	return resp.Body, nil
}

func (c *Client) GuildMember(ctx context.Context, guildID, userID snowflake.ID) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.GuildMember(guildID.String(), userID.String())})
}

func (c *Client) ModifyGuildMember(ctx context.Context, guildID, userID snowflake.ID, body json.RawMessage, reason string) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPatch, path: Endpoints.GuildMember(guildID.String(), userID.String()), body: body, reason: reason})
}

func (c *Client) KickMember(ctx context.Context, guildID, userID snowflake.ID, reason string) error {
	var qs Query
	qs.str("reason", reason)
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.GuildMember(guildID.String(), userID.String()), query: qs})
	return err
}

func (c *Client) GuildRoles(ctx context.Context, guildID snowflake.ID) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.GuildRoles(guildID.String())})
}

func (c *Client) GuildRoleMemberCounts(ctx context.Context, guildID snowflake.ID) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.GuildRoleMemberCounts(guildID.String())})
}

func (c *Client) Channel(ctx context.Context, channelID snowflake.ID) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Channel(channelID.String())})
}

func (c *Client) GuildChannels(ctx context.Context, guildID snowflake.ID) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.GuildChannels(guildID.String())})
}

func (c *Client) ModifyChannel(ctx context.Context, channelID snowflake.ID, body json.RawMessage) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPatch, path: Endpoints.Channel(channelID.String()), body: body})
}

const (
	TagMatchSome = "match_some"
	TagMatchAll  = "match_all"
)

type ArchivedThreadsQuery struct {
	Tags       []snowflake.ID
	TagSetting string
	Offset     int
}

func (c *Client) ArchivedThreads(ctx context.Context, channelID snowflake.ID, q ArchivedThreadsQuery) (json.RawMessage, error) {
	var qs Query
	qs.boolean("archived", true)
	qs.Add("sort_by", "last_message_time")
	qs.Add("sort_order", "desc")
	qs.Add("limit", "25")
	if len(q.Tags) > 0 {
		qs.Add("tag", strings.Join(idStrings(q.Tags), ","))
	}
	qs.str("tag_setting", q.TagSetting)
	qs.Add("offset", strconv.Itoa(q.Offset))
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.ThreadSearch(channelID.String()), query: qs, retries: 2})
}

func (c *Client) SearchThreads(ctx context.Context, channelID snowflake.ID, name string, tags []snowflake.ID, tagSetting string) (json.RawMessage, error) {
	if tagSetting == "" {
		tagSetting = TagMatchSome
	}
	var qs Query
	qs.Add("name", name)
	if len(tags) > 0 {
		qs.Add("tag", strings.Join(idStrings(tags), ","))
	}
	qs.Add("tag_setting", tagSetting)
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.ThreadSearch(channelID.String()), query: qs})
}

func (c *Client) ForumPosts(ctx context.Context, channelID snowflake.ID, threadIDs []snowflake.ID) (json.RawMessage, error) {
	body := struct {
		ThreadIDs []snowflake.ID `json:"thread_ids"`
	}{threadIDs}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.ForumPosts(channelID.String()), body: body})
}

func threadMemberQuery(location string) Query {
	var qs Query
	qs.str("location", location)
	return qs
}

func (c *Client) JoinThread(ctx context.Context, threadID snowflake.ID, location string) error {
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.ThreadMember(threadID.String(), ""), query: threadMemberQuery(location)})
	return err
}

func (c *Client) LeaveThread(ctx context.Context, threadID snowflake.ID, location string) error {
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.ThreadMember(threadID.String(), ""), query: threadMemberQuery(location)})
	return err
}

func (c *Client) AddThreadMember(ctx context.Context, threadID, userID snowflake.ID, location string) error {
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.ThreadMember(threadID.String(), userID.String()), query: threadMemberQuery(location)})
	return err
}

func (c *Client) RemoveThreadMember(ctx context.Context, threadID, userID snowflake.ID, location string) error {
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.ThreadMember(threadID.String(), userID.String()), query: threadMemberQuery(location)})
	return err
}

func (c *Client) UpdateThreadSettings(ctx context.Context, threadID snowflake.ID, settings json.RawMessage) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPatch, path: Endpoints.ThreadMemberSettings(threadID.String()), body: settings})
}

func (c *Client) GuildEmojis(ctx context.Context, guildID snowflake.ID) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.GuildEmojis(guildID.String())})
}

func (c *Client) GuildStickers(ctx context.Context, guildID snowflake.ID) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.GuildStickerPacks(guildID.String())})
}

func (c *Client) Sticker(ctx context.Context, stickerID snowflake.ID) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Sticker(stickerID.String())})
}

func (c *Client) StickerPacks(ctx context.Context, locale string) (json.RawMessage, error) {
	var qs Query
	qs.str("locale", locale)
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.StickerPacks(), query: qs})
}

type InviteQuery struct {
	InputValue            string
	GuildScheduledEventID snowflake.ID
	TargetChannelID       snowflake.ID
	TargetMessageID       snowflake.ID
	WithGames             bool
	WithGuildExperiments  bool
}

func (c *Client) ResolveInvite(ctx context.Context, code string, q InviteQuery) (json.RawMessage, error) {
	var qs Query
	qs.str("inputValue", q.InputValue)
	qs.boolean("with_counts", true)
	qs.boolean("with_expiration", true)
	qs.id("guild_scheduled_event_id", q.GuildScheduledEventID)
	qs.id("target_channel_id", q.TargetChannelID)
	qs.id("target_message_id", q.TargetMessageID)
	qs.boolean("with_permissions", true)
	if q.WithGames {
		qs.boolean("with_games", true)
	}
	if q.WithGuildExperiments {
		qs.boolean("with_guild_experiments", true)
	}
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Invite(pathSegment(code)), query: qs})
}

type AcceptInviteParams struct {
	SessionID              string `json:"session_id"`
	InviteInstanceID       string `json:"invite_instance_id,omitempty"`
	ReceivedInstallationID string `json:"received_installation_id,omitempty"`
}

func (c *Client) AcceptInvite(ctx context.Context, code string, p AcceptInviteParams, ctxProps ContextProperties) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.Invite(pathSegment(code)), body: p, context: ctxProps})
}

func (c *Client) LeaveGuild(ctx context.Context, guildID snowflake.ID, lurking bool) error {
	body := struct {
		Lurking bool `json:"lurking"`
	}{lurking}
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.GuildLeave(guildID.String()), body: body})
	return err
}

func (c *Client) VoiceRegions(ctx context.Context, guildID snowflake.ID) (json.RawMessage, error) {
	g := ""
	if !guildID.IsZero() {
		g = guildID.String()
	}
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Regions(g), retries: 1})
}

func (c *Client) GuildScheduledEvents(ctx context.Context, guildID snowflake.ID, extra Query) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.GuildEventsForGuild(guildID.String()), query: extra})
}

func (c *Client) ScheduledEventUsers(ctx context.Context, guildID, eventID, exceptionID snowflake.ID, limit int) (json.RawMessage, error) {
	if limit == 0 {
		limit = 100
	}
	var qs Query
	qs.num("limit", limit)
	qs.boolean("with_member", true)
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.GuildEventUsers(guildID.String(), eventID.String(), optID(exceptionID)), query: qs})
}

func (c *Client) ScheduledEventUserCounts(ctx context.Context, guildID, eventID snowflake.ID, exceptionIDs []snowflake.ID) (json.RawMessage, error) {
	var qs Query
	for _, id := range exceptionIDs {
		qs.Add("guild_scheduled_event_exception_ids", id.String())
	}
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.GuildEventUserCounts(guildID.String(), eventID.String()), query: qs})
}

func (c *Client) UserScheduledEvents(ctx context.Context, guildIDs []snowflake.ID) (json.RawMessage, error) {
	var qs Query
	for _, id := range guildIDs {
		qs.Add("guild_ids", id.String())
	}
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.UserGuildEvents(), query: qs})
}

func (c *Client) RSVPScheduledEvent(ctx context.Context, guildID, eventID, exceptionID snowflake.ID, response int) (json.RawMessage, error) {
	body := struct {
		Response int `json:"response"`
	}{response}
	return c.raw(ctx, call{method: http.MethodPut, path: Endpoints.UserGuildEvent(guildID.String(), eventID.String(), optID(exceptionID)), body: body})
}

func (c *Client) DeleteScheduledEventRSVP(ctx context.Context, guildID, eventID, exceptionID snowflake.ID) error {
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.UserGuildEvent(guildID.String(), eventID.String(), optID(exceptionID))})
	return err
}

func optID(id snowflake.ID) string {
	if id.IsZero() {
		return ""
	}
	return id.String()
}
