package discord

import (
	"bytes"
	"cmp"
	"encoding/json"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

// Presence is a user's status and activities. Some have only a UserID and no User.
type Presence struct {
	User             *User             `json:"user,omitempty"`
	UserID           snowflake.ID      `json:"user_id,omitempty"`
	GuildID          snowflake.ID      `json:"guild_id,omitempty"`
	Status           string            `json:"status"`
	Activities       []Activity        `json:"activities"`
	HiddenActivities []Activity        `json:"hidden_activities,omitempty"`
	ClientStatus     map[string]string `json:"client_status,omitempty"`
	Broadcast        json.RawMessage   `json:"broadcast,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes p and keeps the original JSON in Raw.
func (p *Presence) UnmarshalJSON(b []byte) error {
	type plain Presence
	*p = Presence{}
	if err := json.Unmarshal(b, (*plain)(p)); err != nil {
		return err
	}
	p.UserID = cmp.Or(p.UserID, p.User.id())
	p.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodeled fields survive.
func (p Presence) MarshalJSON() ([]byte, error) {
	if len(p.Raw) > 0 {
		return p.Raw, nil
	}
	type plain Presence
	return json.Marshal(plain(p))
}

// Activity is a rich presence activity.
type Activity struct {
	ID                  string              `json:"id,omitempty"`
	Name                string              `json:"name"`
	Type                int                 `json:"type"`
	URL                 *string             `json:"url,omitempty"`
	CreatedAt           FlexInt             `json:"created_at,omitempty"`
	Timestamps          *ActivityTimestamps `json:"timestamps,omitempty"`
	ApplicationID       *snowflake.ID       `json:"application_id,omitempty"`
	ParentApplicationID *snowflake.ID       `json:"parent_application_id,omitempty"`
	Details             *string             `json:"details,omitempty"`
	State               *string             `json:"state,omitempty"`
	StatusDisplayType   *int                `json:"status_display_type,omitempty"`
	Emoji               *Emoji              `json:"emoji,omitempty"`
	Party               *ActivityParty      `json:"party,omitempty"`
	Assets              json.RawMessage     `json:"assets,omitempty"`
	Secrets             json.RawMessage     `json:"secrets,omitempty"`
	Instance            bool                `json:"instance,omitempty"`
	Flags               int                 `json:"flags,omitempty"`
	Buttons             json.RawMessage     `json:"buttons,omitempty"`
	Metadata            json.RawMessage     `json:"metadata,omitempty"`
	SyncID              string              `json:"sync_id,omitempty"`
	SessionID           string              `json:"session_id,omitempty"`
	Platform            string              `json:"platform,omitempty"`
	SupportedPlatforms  []string            `json:"supported_platforms,omitempty"`
}

// Activity types.
const (
	ActivityPlaying    = 0
	ActivityStreaming  = 1
	ActivityListening  = 2
	ActivityWatching   = 3
	ActivityCustom     = 4
	ActivityCompeting  = 5
	ActivityHangStatus = 6
)

// ActivityTimestamps are Unix millisecond bounds of an activity.
type ActivityTimestamps struct {
	Start FlexInt `json:"start,omitempty"`
	End   FlexInt `json:"end,omitempty"`
}

// ActivityParty is the party an activity belongs to. Size is [current, max].
type ActivityParty struct {
	ID   string `json:"id,omitempty"`
	Size []int  `json:"size,omitempty"`
}

// ReadState says how far the user has read a channel or another list, such as the notification center. Channels use
// MentionCount and LastMessageID, while other types use BadgeCount and LastAckedID.
type ReadState struct {
	ID               snowflake.ID `json:"id"`
	ReadStateType    int          `json:"read_state_type,omitempty"`
	LastMessageID    snowflake.ID `json:"last_message_id,omitempty"`
	MentionCount     int          `json:"mention_count,omitempty"`
	LastPinTimestamp *time.Time   `json:"last_pin_timestamp,omitempty"`
	LastViewed       *FlexInt     `json:"last_viewed,omitempty"`
	Flags            int          `json:"flags,omitempty"`
	BadgeCount       int          `json:"badge_count,omitempty"`
	LastAckedID      snowflake.ID `json:"last_acked_id,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes r and keeps the original JSON in Raw.
func (r *ReadState) UnmarshalJSON(b []byte) error {
	type plain ReadState
	*r = ReadState{}
	if err := json.Unmarshal(b, (*plain)(r)); err != nil {
		return err
	}
	r.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodeled fields survive.
func (r ReadState) MarshalJSON() ([]byte, error) {
	if len(r.Raw) > 0 {
		return r.Raw, nil
	}
	type plain ReadState
	return json.Marshal(plain(r))
}

// MessageNotificationsInherit distinguishes an unset level from zero (all messages).
const MessageNotificationsInherit = 3

// GuildSettings is a user guild settings entry (notification preferences
// for one guild, or for DMs when GuildID is nil).
type GuildSettings struct {
	GuildID              *snowflake.ID     `json:"guild_id"`
	SuppressEveryone     bool              `json:"suppress_everyone"`
	SuppressRoles        bool              `json:"suppress_roles"`
	Muted                bool              `json:"muted"`
	MuteConfig           json.RawMessage   `json:"mute_config,omitempty"`
	MessageNotifications int               `json:"message_notifications"`
	Flags                int               `json:"flags,omitempty"`
	MobilePush           bool              `json:"mobile_push"`
	MuteScheduledEvents  bool              `json:"mute_scheduled_events"`
	HideMutedChannels    bool              `json:"hide_muted_channels"`
	NotifyHighlights     int               `json:"notify_highlights,omitempty"`
	Version              FlexInt           `json:"version,omitempty"`
	ChannelOverrides     []ChannelOverride `json:"channel_overrides"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes s and keeps the original JSON in Raw.
func (s *GuildSettings) UnmarshalJSON(b []byte) error {
	type plain GuildSettings
	*s = GuildSettings{MessageNotifications: MessageNotificationsInherit}
	if err := json.Unmarshal(b, (*plain)(s)); err != nil {
		return err
	}
	s.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodeled fields survive.
func (s GuildSettings) MarshalJSON() ([]byte, error) {
	if len(s.Raw) > 0 {
		return s.Raw, nil
	}
	type plain GuildSettings
	return json.Marshal(plain(s))
}

// ChannelOverride is the per-channel part of [GuildSettings].
type ChannelOverride struct {
	ChannelID            snowflake.ID    `json:"channel_id"`
	Muted                bool            `json:"muted"`
	MuteConfig           json.RawMessage `json:"mute_config,omitempty"`
	MessageNotifications int             `json:"message_notifications"`
	Collapsed            bool            `json:"collapsed"`
	Flags                int             `json:"flags,omitempty"`
}

func (o *ChannelOverride) UnmarshalJSON(b []byte) error {
	type plain ChannelOverride
	*o = ChannelOverride{MessageNotifications: MessageNotificationsInherit}
	return json.Unmarshal(b, (*plain)(o))
}

// VoiceState is a user's voice connection state.
type VoiceState struct {
	GuildID                 snowflake.ID  `json:"guild_id,omitempty"`
	ChannelID               *snowflake.ID `json:"channel_id"`
	UserID                  snowflake.ID  `json:"user_id"`
	Member                  *Member       `json:"member,omitempty"`
	SessionID               string        `json:"session_id"`
	Deaf                    bool          `json:"deaf"`
	Mute                    bool          `json:"mute"`
	SelfDeaf                bool          `json:"self_deaf"`
	SelfMute                bool          `json:"self_mute"`
	SelfStream              bool          `json:"self_stream,omitempty"`
	StreamGeneration        uint64        `json:"-"`
	SelfVideo               bool          `json:"self_video"`
	Suppress                bool          `json:"suppress"`
	RequestToSpeakTimestamp *time.Time    `json:"request_to_speak_timestamp,omitempty"`
	Discoverable            *bool         `json:"discoverable,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes v and keeps the original JSON in Raw.
func (v *VoiceState) UnmarshalJSON(b []byte) error {
	type plain VoiceState
	*v = VoiceState{}
	if err := json.Unmarshal(b, (*plain)(v)); err != nil {
		return err
	}
	v.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodeled fields survive.
func (v VoiceState) MarshalJSON() ([]byte, error) {
	if len(v.Raw) > 0 {
		return v.Raw, nil
	}
	type plain VoiceState
	return json.Marshal(plain(v))
}
