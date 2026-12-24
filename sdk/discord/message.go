package discord

import (
	"bytes"
	"encoding/json"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

// GameInviteExpiry returns when the game invite in a message expires, 2 hours after it was sent, although the party can
// close earlier.
func GameInviteExpiry(message snowflake.ID) time.Time {
	return message.Timestamp().Add(2*time.Hour + time.Millisecond)
}

// Message is a message in a channel. If ReferencedMessage is nil, ReferencedMessageDeleted says whether the original was
// deleted. If it wasn't, the message isn't a reply or Discord didn't send the original.
type Message struct {
	ID                       snowflake.ID         `json:"id"`
	ChannelID                snowflake.ID         `json:"channel_id"`
	GuildID                  snowflake.ID         `json:"guild_id,omitempty"`
	Author                   *User                `json:"author,omitempty"`
	Member                   *Member              `json:"member,omitempty"`
	Content                  string               `json:"content"`
	Timestamp                time.Time            `json:"timestamp"`
	EditedTimestamp          *time.Time           `json:"edited_timestamp,omitempty"`
	TTS                      bool                 `json:"tts,omitempty"`
	MentionEveryone          bool                 `json:"mention_everyone,omitempty"`
	Mentions                 []User               `json:"mentions,omitempty"`
	MentionRoles             []snowflake.ID       `json:"mention_roles,omitempty"`
	MentionChannels          json.RawMessage      `json:"mention_channels,omitempty"`
	Attachments              []Attachment         `json:"attachments,omitempty"`
	Embeds                   []Embed              `json:"embeds,omitempty"`
	Reactions                []Reaction           `json:"reactions,omitempty"`
	Nonce                    json.RawMessage      `json:"nonce,omitempty"`
	Pinned                   bool                 `json:"pinned,omitempty"`
	WebhookID                *snowflake.ID        `json:"webhook_id,omitempty"`
	Type                     int                  `json:"type"`
	Activity                 json.RawMessage      `json:"activity,omitempty"`
	Application              json.RawMessage      `json:"application,omitempty"`
	ApplicationID            *snowflake.ID        `json:"application_id,omitempty"`
	MessageReference         *MessageReference    `json:"message_reference,omitempty"`
	Flags                    FlexInt              `json:"flags,omitempty"`
	ReferencedMessage        *Message             `json:"referenced_message,omitempty"`
	ReferencedMessageDeleted bool                 `json:"-"`
	MessageSnapshots         []MessageSnapshot    `json:"message_snapshots,omitempty"`
	InteractionMetadata      *InteractionMetadata `json:"interaction_metadata,omitempty"`
	Interaction              json.RawMessage      `json:"interaction,omitempty"`
	Thread                   *Channel             `json:"thread,omitempty"`
	Components               []Component          `json:"components,omitempty"`
	StickerItems             []StickerItem        `json:"sticker_items,omitempty"`
	Position                 *int                 `json:"position,omitempty"`
	RoleSubscriptionData     json.RawMessage      `json:"role_subscription_data,omitempty"`
	Resolved                 json.RawMessage      `json:"resolved,omitempty"`
	Poll                     *Poll                `json:"poll,omitempty"`
	Call                     json.RawMessage      `json:"call,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes m and keeps the original JSON in Raw.
func (m *Message) UnmarshalJSON(b []byte) error {
	type plain Message
	*m = Message{}
	if err := json.Unmarshal(b, (*plain)(m)); err != nil {
		return err
	}
	if m.ReferencedMessage == nil {
		var probe struct {
			Ref json.RawMessage `json:"referenced_message"`
		}
		if err := json.Unmarshal(b, &probe); err == nil && string(probe.Ref) == "null" {
			m.ReferencedMessageDeleted = true
		}
	}
	m.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodeled fields survive.
func (m Message) MarshalJSON() ([]byte, error) {
	if len(m.Raw) > 0 {
		return m.Raw, nil
	}
	type plain Message
	return json.Marshal(plain(m))
}

// MessageReference points at the source message of a reply or a forward.
type MessageReference struct {
	Type            int           `json:"type,omitempty"`
	MessageID       *snowflake.ID `json:"message_id,omitempty"`
	ChannelID       *snowflake.ID `json:"channel_id,omitempty"`
	GuildID         *snowflake.ID `json:"guild_id,omitempty"`
	FailIfNotExists *bool         `json:"fail_if_not_exists,omitempty"`
}

// MessageSnapshot is a forwarded message's frozen copy.
type MessageSnapshot struct {
	Message Message `json:"message"`
	// ModeratorReport names the reporter and the author of a message flagged to a server's moderators.
	ModeratorReport json.RawMessage `json:"moderator_report,omitempty"`
}

// InteractionMetadata describes the interaction that produced a message.
type InteractionMetadata struct {
	ID                            snowflake.ID         `json:"id"`
	Type                          int                  `json:"type"`
	Name                          string               `json:"name,omitempty"`
	CommandType                   int                  `json:"command_type,omitempty"`
	User                          *User                `json:"user,omitempty"`
	AuthorizingIntegrationOwners  json.RawMessage      `json:"authorizing_integration_owners,omitempty"`
	OriginalResponseMessageID     *snowflake.ID        `json:"original_response_message_id,omitempty"`
	InteractedMessageID           *snowflake.ID        `json:"interacted_message_id,omitempty"`
	TriggeringInteractionMetadata *InteractionMetadata `json:"triggering_interaction_metadata,omitempty"`
	TargetUser                    *User                `json:"target_user,omitempty"`
	TargetMessageID               *snowflake.ID        `json:"target_message_id,omitempty"`
	EphemeralityReason            *int                 `json:"ephemerality_reason,omitempty"`
}

// Attachment is a file attached to a message.
type Attachment struct {
	ID                  snowflake.ID    `json:"id"`
	Filename            string          `json:"filename"`
	Title               string          `json:"title,omitempty"`
	Description         string          `json:"description,omitempty"`
	ContentType         string          `json:"content_type,omitempty"`
	OriginalContentType string          `json:"original_content_type,omitempty"`
	Size                FlexInt         `json:"size"`
	URL                 string          `json:"url"`
	ProxyURL            string          `json:"proxy_url"`
	Height              *int            `json:"height,omitempty"`
	Width               *int            `json:"width,omitempty"`
	Placeholder         string          `json:"placeholder,omitempty"`
	PlaceholderVersion  int             `json:"placeholder_version,omitempty"`
	Ephemeral           bool            `json:"ephemeral,omitempty"`
	DurationSecs        *float64        `json:"duration_secs,omitempty"`
	Waveform            string          `json:"waveform,omitempty"`
	Flags               int             `json:"flags,omitempty"`
	ClipCreatedAt       *time.Time      `json:"clip_created_at,omitempty"`
	ClipParticipants    []User          `json:"clip_participants,omitempty"`
	Application         json.RawMessage `json:"application,omitempty"`
}

// Embed is a rich embed.
type Embed struct {
	Type               string         `json:"type,omitempty"`
	Title              string         `json:"title,omitempty"`
	Description        string         `json:"description,omitempty"`
	URL                string         `json:"url,omitempty"`
	Timestamp          *time.Time     `json:"timestamp,omitempty"`
	Color              *int           `json:"color,omitempty"`
	Footer             *EmbedFooter   `json:"footer,omitempty"`
	Image              *EmbedMedia    `json:"image,omitempty"`
	Thumbnail          *EmbedMedia    `json:"thumbnail,omitempty"`
	Video              *EmbedMedia    `json:"video,omitempty"`
	Provider           *EmbedProvider `json:"provider,omitempty"`
	Author             *EmbedAuthor   `json:"author,omitempty"`
	Fields             []EmbedField   `json:"fields,omitempty"`
	ReferenceID        *snowflake.ID  `json:"reference_id,omitempty"`
	Flags              int            `json:"flags,omitempty"`
	ContentScanVersion int            `json:"content_scan_version,omitempty"`
}

// EmbedFooter is the text line at the bottom of an embed.
type EmbedFooter struct {
	Text         string `json:"text"`
	IconURL      string `json:"icon_url,omitempty"`
	ProxyIconURL string `json:"proxy_icon_url,omitempty"`
}

// EmbedMedia describes one media slot of an embed.
type EmbedMedia struct {
	URL                string `json:"url,omitempty"`
	ProxyURL           string `json:"proxy_url,omitempty"`
	Height             int    `json:"height,omitempty"`
	Width              int    `json:"width,omitempty"`
	ContentType        string `json:"content_type,omitempty"`
	Placeholder        string `json:"placeholder,omitempty"`
	PlaceholderVersion int    `json:"placeholder_version,omitempty"`
	Flags              int    `json:"flags,omitempty"`
}

// EmbedProvider names the site that produced a link embed.
type EmbedProvider struct {
	Name string `json:"name,omitempty"`
	URL  string `json:"url,omitempty"`
}

// EmbedAuthor is the author line at the top of an embed.
type EmbedAuthor struct {
	Name         string `json:"name"`
	URL          string `json:"url,omitempty"`
	IconURL      string `json:"icon_url,omitempty"`
	ProxyIconURL string `json:"proxy_icon_url,omitempty"`
}

// EmbedField is an embed field.
type EmbedField struct {
	Name   string `json:"name"`
	Value  string `json:"value"`
	Inline bool   `json:"inline,omitempty"`
}

// Reaction counts one emoji on a message. BurstCount is the number of super reactions, and MeVote says whether the
// user voted for this poll answer.
type Reaction struct {
	Count        int                  `json:"count"`
	CountDetails ReactionCountDetails `json:"count_details"`
	Me           bool                 `json:"me"`
	MeBurst      bool                 `json:"me_burst"`
	MeVote       bool                 `json:"me_vote,omitempty"`
	Emoji        Emoji                `json:"emoji"`
	BurstColors  []string             `json:"burst_colors"`
	BurstCount   int                  `json:"burst_count,omitempty"`
}

// ReactionCountDetails splits a reaction count by type.
type ReactionCountDetails struct {
	Burst  int `json:"burst"`
	Normal int `json:"normal"`
	Vote   int `json:"vote,omitempty"`
}

// Component is a message component. Every component type shares this struct
// and Raw keeps the type-specific fields it does not model.
type Component struct {
	Type        int             `json:"type"`
	ID          int             `json:"id,omitempty"`
	CustomID    string          `json:"custom_id,omitempty"`
	Style       int             `json:"style,omitempty"`
	Label       string          `json:"label,omitempty"`
	Emoji       *Emoji          `json:"emoji,omitempty"`
	URL         string          `json:"url,omitempty"`
	SKUID       *snowflake.ID   `json:"sku_id,omitempty"`
	Disabled    bool            `json:"disabled,omitempty"`
	Placeholder string          `json:"placeholder,omitempty"`
	MinValues   *int            `json:"min_values,omitempty"`
	MaxValues   *int            `json:"max_values,omitempty"`
	Options     json.RawMessage `json:"options,omitempty"`
	Content     string          `json:"content,omitempty"`
	Components  []Component     `json:"components,omitempty"`
	Accessory   *Component      `json:"accessory,omitempty"`
	Items       json.RawMessage `json:"items,omitempty"`
	Media       json.RawMessage `json:"media,omitempty"`
	Spoiler     bool            `json:"spoiler,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes c and keeps the original JSON in Raw.
func (c *Component) UnmarshalJSON(b []byte) error {
	type plain Component
	*c = Component{}
	if err := json.Unmarshal(b, (*plain)(c)); err != nil {
		return err
	}
	c.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodeled fields survive.
func (c Component) MarshalJSON() ([]byte, error) {
	if len(c.Raw) > 0 {
		return c.Raw, nil
	}
	type plain Component
	return json.Marshal(plain(c))
}

// Poll is a message poll.
type Poll struct {
	Question         PollMedia    `json:"question"`
	Answers          []PollAnswer `json:"answers"`
	Expiry           *time.Time   `json:"expiry,omitempty"`
	AllowMultiselect bool         `json:"allow_multiselect"`
	LayoutType       int          `json:"layout_type"`
	Results          *PollResults `json:"results,omitempty"`
}

// PollMedia is the text and emoji of a poll question or answer.
type PollMedia struct {
	Text  string `json:"text,omitempty"`
	Emoji *Emoji `json:"emoji,omitempty"`
}

// PollAnswer is one poll answer.
type PollAnswer struct {
	AnswerID  int       `json:"answer_id"`
	PollMedia PollMedia `json:"poll_media"`
}

// PollResults is the vote tally of a poll.
type PollResults struct {
	IsFinalized  bool              `json:"is_finalized"`
	AnswerCounts []PollAnswerCount `json:"answer_counts"`
}

// PollAnswerCount is the vote count of one answer.
type PollAnswerCount struct {
	ID      int  `json:"id"`
	Count   int  `json:"count"`
	MeVoted bool `json:"me_voted"`
}
