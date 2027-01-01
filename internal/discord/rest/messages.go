package rest

import (
	"context"
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"errors"
	"math"
	"net/http"
	"strconv"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	LocationChatInput        = "chat_input"
	LocationActivityShare    = "activity_share"
	LocationForwarding       = "forwarding"
	LocationPollCreation     = "poll_creation"
	LocationShareTheme       = "share_custom_theme"
	LocationThreadCreation   = "thread_creation"
	LocationRetry            = "explicit_retry"
	LocationInstantUpload    = "instant_upload"
	LocationPushNotification = "push_notification"
	LocationMemberList       = "content_inventory_memberlist"
	LocationOverlay          = "overlay"
)

const (
	FlagSuppressEmbeds        = 1 << 2
	FlagSuppressNotifications = 1 << 12
)

var ErrMessageNotFound = errors.New("rest: message not found")

type MessagesQuery struct {
	Before  snowflake.ID
	After   snowflake.ID
	Limit   int
	Around  snowflake.ID
	Preload bool
}

func (c *Client) Messages(ctx context.Context, channelID snowflake.ID, q MessagesQuery) (json.RawMessage, error) {
	var qs Query
	qs.id("before", q.Before)
	qs.id("after", q.After)
	qs.num("limit", q.Limit)
	qs.id("around", q.Around)
	if q.Preload {
		qs.boolean("preload", true)
	}
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Messages(channelID.String()), query: qs, retries: 2})
}

func (c *Client) Message(ctx context.Context, channelID, messageID snowflake.ID) (json.RawMessage, error) {
	var qs Query
	qs.num("limit", 1)
	qs.id("around", messageID)
	resp, err := c.send(ctx, call{method: http.MethodGet, path: Endpoints.Messages(channelID.String()), query: qs, retries: 2})
	if err != nil {
		return nil, err
	}
	var page []json.RawMessage
	if err := json.Unmarshal(resp.Body, &page); err != nil {
		return nil, err
	}
	for _, m := range page {
		var head struct {
			ID snowflake.ID `json:"id"`
		}
		if json.Unmarshal(m, &head) == nil && head.ID == messageID {
			return m, nil
		}
	}
	return nil, ErrMessageNotFound
}

type MessageReference struct {
	GuildID           snowflake.ID
	ChannelID         snowflake.ID
	MessageID         snowflake.ID
	Forward           bool
	OnlyAttachmentIDs []snowflake.ID
	OnlyEmbedIndices  []int
	FailIfNotExists   *bool
}

type forwardOnly struct {
	AttachmentIDs []snowflake.ID `json:"attachment_ids,omitempty"`
	EmbedIndices  []int          `json:"embed_indices,omitempty"`
}

type referenceJSON struct {
	GuildID         *snowflake.ID `json:"guild_id,omitempty"`
	ChannelID       snowflake.ID  `json:"channel_id"`
	MessageID       snowflake.ID  `json:"message_id"`
	Type            int           `json:"type,omitzero"`
	ForwardOnly     *forwardOnly  `json:"forward_only,omitempty"`
	FailIfNotExists *bool         `json:"fail_if_not_exists,omitzero"`
}

func (r *MessageReference) UnmarshalJSON(data []byte) error {
	var wire referenceJSON
	if err := jsonv2.Unmarshal(data, &wire); err != nil {
		return err
	}
	if wire.Type != 0 && wire.Type != 1 {
		return errors.New("unknown message reference type")
	}
	if wire.MessageID.IsZero() || wire.Type == 1 && wire.ChannelID.IsZero() {
		return errors.New("incomplete message reference")
	}
	*r = MessageReference{
		ChannelID:       wire.ChannelID,
		MessageID:       wire.MessageID,
		Forward:         wire.Type == 1,
		FailIfNotExists: wire.FailIfNotExists,
	}
	if wire.GuildID != nil {
		r.GuildID = *wire.GuildID
	}
	if only := wire.ForwardOnly; only != nil {
		if !r.Forward || len(only.AttachmentIDs)+len(only.EmbedIndices) == 0 {
			return errors.New("invalid partial forward")
		}
		for _, id := range only.AttachmentIDs {
			if id.IsZero() {
				return errors.New("missing forwarded attachment ID")
			}
		}
		for _, index := range only.EmbedIndices {
			if index < 0 {
				return errors.New("invalid forwarded embed index")
			}
		}
		r.OnlyAttachmentIDs = only.AttachmentIDs
		r.OnlyEmbedIndices = only.EmbedIndices
	}
	return nil
}

func (r MessageReference) MarshalJSON() ([]byte, error) {
	wire := referenceJSON{ChannelID: r.ChannelID, MessageID: r.MessageID, FailIfNotExists: r.FailIfNotExists}
	if r.Forward || !r.GuildID.IsZero() {
		wire.GuildID = &r.GuildID
	}
	if r.Forward {
		wire.Type = 1
		if r.OnlyAttachmentIDs != nil || r.OnlyEmbedIndices != nil {
			wire.ForwardOnly = &forwardOnly{r.OnlyAttachmentIDs, r.OnlyEmbedIndices}
		}
	}
	return json.Marshal(wire)
}

type AllowedMentions struct {
	Parse       []string       `json:"parse"`
	Users       []snowflake.ID `json:"users,omitempty"`
	Roles       []snowflake.ID `json:"roles,omitempty"`
	RepliedUser bool           `json:"replied_user"`
}

func NoReplyPing() *AllowedMentions {
	return &AllowedMentions{Parse: []string{"users", "roles", "everyone"}}
}

type Attachment struct {
	ID                  string  `json:"id"`
	Description         string  `json:"description,omitempty"`
	Filename            string  `json:"filename"`
	UploadedFilename    string  `json:"uploaded_filename"`
	IsSpoiler           bool    `json:"is_spoiler,omitzero"`
	DurationSecs        float64 `json:"duration_secs,omitzero"`
	Waveform            string  `json:"waveform,omitempty"`
	IsThumbnail         bool    `json:"is_thumbnail,omitzero"`
	OriginalContentType string  `json:"original_content_type,omitempty"`
}

type SendMessageParams struct {
	Content          string
	Nonce            string
	TTS              bool
	MessageReference *MessageReference
	AllowedMentions  *AllowedMentions
	Flags            int
	Components       json.RawMessage
	Poll             json.RawMessage
	SharedTheme      *types.SharedTheme
	StickerIDs       []snowflake.ID
	Attachments      []Attachment
	Location         string
}

type sendBody struct {
	MobileNetworkType string             `json:"mobile_network_type"`
	Content           string             `json:"content"`
	Nonce             string             `json:"nonce"`
	TTS               bool               `json:"tts"`
	MessageReference  *MessageReference  `json:"message_reference,omitempty"`
	AllowedMentions   *AllowedMentions   `json:"allowed_mentions,omitempty"`
	Flags             int                `json:"flags"`
	Components        json.RawMessage    `json:"components,omitempty"`
	Poll              json.RawMessage    `json:"poll,omitempty"`
	SharedTheme       *types.SharedTheme `json:"shared_client_theme,omitempty"`
	StickerIDs        []snowflake.ID     `json:"sticker_ids,omitempty"`
	Attachments       []Attachment       `json:"attachments,omitempty"`
}

func (c *Client) sendBody(p *SendMessageParams) sendBody {
	if p.Nonce == "" {
		p.Nonce = c.Nonce()
	}
	if p.Location == "" {
		p.Location = LocationChatInput
		if p.MessageReference != nil && p.MessageReference.Forward {
			p.Location = LocationForwarding
		}
	}
	return sendBody{
		MobileNetworkType: "unknown",
		Content:           p.Content,
		Nonce:             p.Nonce,
		TTS:               p.TTS,
		MessageReference:  p.MessageReference,
		AllowedMentions:   p.AllowedMentions,
		Flags:             p.Flags,
		Components:        p.Components,
		Poll:              p.Poll,
		SharedTheme:       p.SharedTheme,
		StickerIDs:        p.StickerIDs,
		Attachments:       p.Attachments,
	}
}

func (c *Client) SendMessage(ctx context.Context, channelID snowflake.ID, p SendMessageParams) (json.RawMessage, error) {
	if p.SharedTheme != nil {
		if !p.SharedTheme.Valid() {
			return nil, errors.New("invalid shared client theme")
		}
		p.Location = LocationShareTheme
	}
	if ref := p.MessageReference; ref != nil && ref.ChannelID.IsZero() && !ref.Forward {
		reply := *ref
		reply.ChannelID = channelID
		p.MessageReference = &reply
	}
	body := c.sendBody(&p)
	return c.raw(ctx, call{
		method:  http.MethodPost,
		path:    Endpoints.Messages(channelID.String()),
		body:    body,
		context: Location(p.Location),
		retries: 3,
		timeout: time.Minute,
	})
}

func (c *Client) SendGameInvite(ctx context.Context, channel, application snowflake.ID, session, party string) error {
	if application == 0 || party == "" {
		return errors.New("incomplete game invitation")
	}
	_, err := c.sendActivityInvite(ctx, channel, application, inviteActivity{Type: 1, SessionID: session, PartyID: party})
	return err
}

func (c *Client) SendWatchInvite(ctx context.Context, channel, application snowflake.ID, session, party string) error {
	if application == 0 || !gameSessionID.MatchString(session) {
		return errors.New("incomplete watch invitation")
	}
	_, err := c.sendActivityInvite(ctx, channel, application, inviteActivity{Type: 4, SessionID: session, PartyID: party})
	return err
}

func (c *Client) AskToJoinGame(ctx context.Context, channel, application snowflake.ID, session, party string) error {
	if application == 0 {
		return errors.New("incomplete game invitation")
	}
	_, err := c.sendActivityInvite(ctx, channel, application, inviteActivity{Type: 5, SessionID: session, PartyID: party})
	return err
}

func (c *Client) AskToStream(ctx context.Context, channel, target, application snowflake.ID, session, party string) (json.RawMessage, error) {
	if target == 0 || application == 0 && party != "" {
		return nil, errors.New("invalid stream request")
	}
	raw, err := c.sendActivityInvite(ctx, channel, application, inviteActivity{Type: 6, SessionID: session, PartyID: party, TargetUserID: target})
	if err != nil {
		return nil, err
	}
	var posted struct {
		ID        snowflake.ID `json:"id"`
		ChannelID snowflake.ID `json:"channel_id"`
	}
	if jsonv2.Unmarshal(raw, &posted) != nil || posted.ChannelID != channel || posted.ID == 0 {
		return nil, nil
	}
	return jsonv2.Marshal(struct {
		ID snowflake.ID `json:"id"`
	}{posted.ID})
}

func (c *Client) SendSpotifyInvite(ctx context.Context, channel, account snowflake.ID, session string) error {
	if account == 0 || !gameSessionID.MatchString(session) {
		return errors.New("invalid listening invitation")
	}
	_, err := c.sendActivityInvite(ctx, channel, 0, inviteActivity{Type: 3, SessionID: session, PartyID: "spotify:" + account.String()})
	return err
}

type inviteActivity struct {
	Type         int          `json:"type"`
	SessionID    string       `json:"session_id"`
	PartyID      string       `json:"party_id,omitempty"`
	TargetUserID snowflake.ID `json:"target_user_id,omitzero"`
}

func (c *Client) sendActivityInvite(ctx context.Context, channel, application snowflake.ID, activity inviteActivity) (json.RawMessage, error) {
	if channel == 0 || activity.SessionID == "" {
		return nil, errors.New("incomplete activity invitation")
	}
	var body struct {
		sendBody
		ApplicationID snowflake.ID   `json:"application_id,omitzero"`
		Activity      inviteActivity `json:"activity"`
	}
	body.sendBody = c.sendBody(&SendMessageParams{})
	if activity.TargetUserID != 0 {
		body.Content = "<@" + activity.TargetUserID.String() + ">"
	}
	body.ApplicationID = application
	body.Activity = activity
	return c.raw(ctx, call{
		method:    http.MethodPost,
		path:      Endpoints.Messages(channel.String()),
		body:      body,
		context:   Location(LocationActivityShare),
		omitTrace: true,
	})
}

func (c *Client) ForwardMessage(ctx context.Context, channelID snowflake.ID, ref MessageReference) (json.RawMessage, error) {
	ref.Forward = true
	return c.SendMessage(ctx, channelID, SendMessageParams{MessageReference: &ref, Location: LocationForwarding})
}

func (c *Client) SendPoll(ctx context.Context, channelID snowflake.ID, poll json.RawMessage) (json.RawMessage, error) {
	return c.SendMessage(ctx, channelID, SendMessageParams{Poll: poll, Location: LocationPollCreation})
}

type EditMessageParams struct {
	Content         string           `json:"content"`
	AllowedMentions *AllowedMentions `json:"allowed_mentions,omitempty"`
	Components      json.RawMessage  `json:"components,omitempty"`
}

func (c *Client) EditMessage(ctx context.Context, channelID, messageID snowflake.ID, p EditMessageParams) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPatch, path: Endpoints.Message(channelID.String(), messageID.String()), body: p, retries: 1})
}

func (c *Client) SetMessageFlags(ctx context.Context, channelID, messageID snowflake.ID, flags int) (json.RawMessage, error) {
	body := struct {
		Flags int `json:"flags"`
	}{flags}
	return c.raw(ctx, call{method: http.MethodPatch, path: Endpoints.Message(channelID.String(), messageID.String()), body: body})
}

func (c *Client) DeleteMessage(ctx context.Context, channelID, messageID snowflake.ID) error {
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.Message(channelID.String(), messageID.String())})
	return err
}

type AckParams struct {
	Token      *string `json:"token"`
	LastViewed *int    `json:"last_viewed,omitempty"`
	Flags      *int    `json:"flags,omitempty"`
}

func (c *Client) AckMessage(ctx context.Context, channelID, messageID snowflake.ID, p AckParams) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.MessageAck(channelID.String(), messageID.String()), body: p, attempts: 3})
}

func LastViewedDay(t time.Time) int {
	return int(math.Ceil(float64(t.UnixMilli()-snowflake.Epoch) / float64(24*time.Hour/time.Millisecond)))
}

func (c *Client) MarkUnread(ctx context.Context, channelID, messageID snowflake.ID, mentionCount int) (json.RawMessage, error) {
	body := struct {
		Manual       bool `json:"manual"`
		MentionCount int  `json:"mention_count"`
	}{true, mentionCount}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.MessageAck(channelID.String(), messageID.String()), body: body})
}

type ReadStateAck struct {
	ChannelID     snowflake.ID `json:"channel_id"`
	MessageID     snowflake.ID `json:"message_id"`
	ReadStateType int          `json:"read_state_type"`
}

func (c *Client) BulkAck(ctx context.Context, acks []ReadStateAck) error {
	for len(acks) > 0 {
		n := min(len(acks), 100)
		body := struct {
			ReadStates []ReadStateAck `json:"read_states"`
		}{acks[:n]}
		if _, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.BulkAck(), body: body, attempts: 3}); err != nil {
			return err
		}
		acks = acks[n:]
		if len(acks) == 0 {
			return nil
		}
		if err := sleep(ctx, time.Second); err != nil {
			return err
		}
	}
	return nil
}

func (c *Client) DeleteReadState(ctx context.Context, channelID snowflake.ID, readStateType int) error {
	body := struct {
		Version       int `json:"version"`
		ReadStateType int `json:"read_state_type"`
	}{2, readStateType}
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.ChannelAck(channelID.String()), body: body})
	return err
}

func (c *Client) AckPins(ctx context.Context, channelID snowflake.ID) error {
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.PinsAck(channelID.String()), attempts: 3})
	return err
}

func (c *Client) Typing(ctx context.Context, channelID snowflake.ID) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.Typing(channelID.String())})
}

func (c *Client) Pins(ctx context.Context, channelID snowflake.ID, limit int, before time.Time) (json.RawMessage, error) {
	if limit == 0 {
		limit = 25
	}
	var qs Query
	qs.num("limit", limit)
	if !before.IsZero() {
		qs.Add("before", isoTime(before))
	}
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Pins(channelID.String()), query: qs, retries: 2})
}

func (c *Client) PinMessage(ctx context.Context, channelID, messageID snowflake.ID) error {
	_, err := c.send(ctx, call{method: http.MethodPut, path: Endpoints.Pin(channelID.String(), messageID.String())})
	return err
}

func (c *Client) UnpinMessage(ctx context.Context, channelID, messageID snowflake.ID) error {
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.Pin(channelID.String(), messageID.String())})
	return err
}

const (
	ReactionNormal = 0
	ReactionBurst  = 1
	ReactionVote   = 2
)

type Emoji struct {
	Name string
	ID   snowflake.ID
}

func (e Emoji) path() string {
	if e.ID.IsZero() {
		return pathSegment(e.Name)
	}
	return pathSegment(e.Name + ":" + e.ID.String())
}

func (c *Client) AddReaction(ctx context.Context, channelID, messageID snowflake.ID, e Emoji, location string, burst bool) error {
	if location == "" {
		location = "Message"
	}
	typ := ReactionNormal
	if burst {
		typ = ReactionBurst
	}
	var qs Query
	qs.Add("location", location)
	qs.Add("type", strconv.Itoa(typ))
	_, err := c.send(ctx, call{
		method: http.MethodPut,
		path:   Endpoints.Reaction(channelID.String(), messageID.String(), e.path(), "@me"),
		query:  qs,
	})
	return err
}

func (c *Client) RemoveReaction(ctx context.Context, channelID, messageID snowflake.ID, e Emoji, userID snowflake.ID, location string, burst bool) error {
	if location == "" {
		location = "Message"
	}
	user := "@me"
	if !userID.IsZero() {
		user = userID.String()
	}
	typ := ReactionNormal
	if burst {
		typ = ReactionBurst
	}
	var qs Query
	qs.Add("location", location)
	qs.boolean("burst", burst)
	_, err := c.send(ctx, call{
		method: http.MethodDelete,
		path:   Endpoints.ReactionWithType(channelID.String(), messageID.String(), e.path(), user, strconv.Itoa(typ)),
		query:  qs,
	})
	return err
}

func (c *Client) RemoveAllReactions(ctx context.Context, channelID, messageID snowflake.ID) error {
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.RemoveReactions(channelID.String(), messageID.String())})
	return err
}

func (c *Client) RemoveEmojiReactions(ctx context.Context, channelID, messageID snowflake.ID, e Emoji) error {
	_, err := c.send(ctx, call{method: http.MethodDelete, path: Endpoints.RemoveEmojiReactions(channelID.String(), messageID.String(), e.path())})
	return err
}

func (c *Client) Reactions(ctx context.Context, channelID, messageID snowflake.ID, e Emoji, limit int, after snowflake.ID, typ int) (json.RawMessage, error) {
	var qs Query
	qs.num("limit", limit)
	qs.id("after", after)
	qs.Add("type", strconv.Itoa(typ))
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Reactions(channelID.String(), messageID.String(), e.path()), query: qs})
}

func (c *Client) PollAnswerVoters(ctx context.Context, channelID, messageID snowflake.ID, answerID int, limit int, after snowflake.ID) (json.RawMessage, error) {
	var qs Query
	qs.num("limit", limit)
	qs.id("after", after)
	qs.Add("type", strconv.Itoa(ReactionVote))
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.PollAnswerVoters(channelID.String(), messageID.String(), strconv.Itoa(answerID)), query: qs})
}

func (c *Client) VotePoll(ctx context.Context, channelID, messageID snowflake.ID, answerIDs []string) error {
	if answerIDs == nil {
		answerIDs = []string{}
	}
	body := struct {
		AnswerIDs []string `json:"answer_ids"`
	}{answerIDs}
	_, err := c.send(ctx, call{method: http.MethodPut, path: Endpoints.PollAnswers(channelID.String(), messageID.String()), body: body})
	return err
}

func (c *Client) ExpirePoll(ctx context.Context, channelID, messageID snowflake.ID) error {
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.PollExpire(channelID.String(), messageID.String())})
	return err
}

type SearchScope int

const (
	SearchGuild SearchScope = iota
	SearchChannel
)

func (c *Client) SearchMessages(ctx context.Context, scope SearchScope, id snowflake.ID, q Query) (json.RawMessage, error) {
	path := Endpoints.SearchGuild(id.String())
	if scope == SearchChannel {
		path = Endpoints.SearchChannel(id.String())
	}
	return c.indexed(ctx, call{method: http.MethodGet, path: path, query: q})
}

type SearchTabsParams struct {
	IncludeNSFW         *bool           `json:"include_nsfw,omitempty"`
	ChannelIDs          []snowflake.ID  `json:"channel_ids,omitempty"`
	Tabs                json.RawMessage `json:"tabs"`
	TrackExactTotalHits bool            `json:"track_exact_total_hits,omitzero"`
	SearchSessionID     string          `json:"search_session_id,omitempty"`
	SearchQueryID       string          `json:"search_query_id,omitempty"`
}

func (c *Client) SearchTabs(ctx context.Context, scope SearchScope, id snowflake.ID, p SearchTabsParams) (json.RawMessage, error) {
	path := Endpoints.SearchTabsDMs()
	switch {
	case id.IsZero():
	case scope == SearchChannel:
		path = Endpoints.SearchTabsChannel(id.String())
	default:
		path = Endpoints.SearchTabsGuild(id.String())
	}
	return c.indexed(ctx, call{method: http.MethodPost, path: path, body: p})
}

func (c *Client) indexed(ctx context.Context, cl call) (json.RawMessage, error) {
	resp, err := c.send(ctx, cl)
	if err != nil {
		return nil, err
	}
	if resp.Status == http.StatusAccepted {
		return nil, indexingError(resp.Header, resp.Body)
	}
	return resp.Body, nil
}

func indexingError(header http.Header, body json.RawMessage) error {
	retry := 5 * time.Second
	if n, err := strconv.Atoi(header.Get("Retry-After")); err == nil && n > 0 {
		retry = time.Duration(n) * time.Second
	}
	return &IndexingError{RetryAfter: retry, Body: body}
}

type CreateThreadParams struct {
	Name                string `json:"name"`
	Type                int    `json:"type"`
	AutoArchiveDuration int    `json:"auto_archive_duration,omitzero"`
	Location            string `json:"location,omitempty"`
}

func (c *Client) CreateThread(ctx context.Context, channelID, messageID snowflake.ID, p CreateThreadParams) (json.RawMessage, error) {
	path := Endpoints.ChannelThreads(channelID.String())
	if !messageID.IsZero() {
		path = Endpoints.ChannelMessageThreads(channelID.String(), messageID.String())
	}
	return c.raw(ctx, call{method: http.MethodPost, path: path, body: p})
}

type ForumMessage struct {
	Content     string         `json:"content"`
	StickerIDs  []snowflake.ID `json:"sticker_ids,omitempty"`
	Flags       int            `json:"flags,omitzero"`
	Attachments []Attachment   `json:"attachments,omitempty"`
}

type ForumPostParams struct {
	Name                string         `json:"name"`
	AutoArchiveDuration int            `json:"auto_archive_duration,omitzero"`
	AppliedTags         []snowflake.ID `json:"applied_tags,omitempty"`
	Message             ForumMessage   `json:"message"`
}

func (c *Client) CreateForumPost(ctx context.Context, channelID snowflake.ID, p ForumPostParams) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.ChannelThreads(channelID.String()) + "?use_nested_fields=true", body: p})
}
