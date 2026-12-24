package discord

import (
	"bytes"
	"encoding/json"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

// Channel is a server channel, thread, DM or group DM. DMs from the State of package sdk have RecipientIDs and no
// Recipients, so look the users up by ID.
type Channel struct {
	ID                            snowflake.ID     `json:"id"`
	Type                          int              `json:"type"`
	GuildID                       snowflake.ID     `json:"guild_id,omitempty"`
	Position                      int              `json:"position,omitempty"`
	PermissionOverwrites          []Overwrite      `json:"permission_overwrites,omitempty"`
	Name                          *string          `json:"name,omitempty"`
	Topic                         *string          `json:"topic,omitempty"`
	NSFW                          bool             `json:"nsfw,omitempty"`
	LastMessageID                 *snowflake.ID    `json:"last_message_id,omitempty"`
	LastPinTimestamp              *time.Time       `json:"last_pin_timestamp,omitempty"`
	Bitrate                       int              `json:"bitrate,omitempty"`
	UserLimit                     int              `json:"user_limit,omitempty"`
	RateLimitPerUser              int              `json:"rate_limit_per_user,omitempty"`
	Recipients                    []User           `json:"recipients,omitempty"`
	RecipientIDs                  []snowflake.ID   `json:"recipient_ids,omitempty"`
	Icon                          *string          `json:"icon,omitempty"`
	OwnerID                       snowflake.ID     `json:"owner_id,omitempty"`
	ApplicationID                 *snowflake.ID    `json:"application_id,omitempty"`
	Managed                       bool             `json:"managed,omitempty"`
	ParentID                      *snowflake.ID    `json:"parent_id,omitempty"`
	RTCRegion                     *string          `json:"rtc_region,omitempty"`
	VideoQualityMode              int              `json:"video_quality_mode,omitempty"`
	MessageCount                  int              `json:"message_count,omitempty"`
	MemberCount                   int              `json:"member_count,omitempty"`
	TotalMessageSent              int              `json:"total_message_sent,omitempty"`
	ThreadMetadata                *ThreadMetadata  `json:"thread_metadata,omitempty"`
	Member                        *ThreadMember    `json:"member,omitempty"`
	MemberIDsPreview              []snowflake.ID   `json:"member_ids_preview,omitempty"`
	DefaultAutoArchiveDuration    int              `json:"default_auto_archive_duration,omitempty"`
	Flags                         int              `json:"flags,omitempty"`
	AvailableTags                 []ForumTag       `json:"available_tags,omitempty"`
	AppliedTags                   []snowflake.ID   `json:"applied_tags,omitempty"`
	DefaultReactionEmoji          *DefaultReaction `json:"default_reaction_emoji,omitempty"`
	DefaultThreadRateLimitPerUser int              `json:"default_thread_rate_limit_per_user,omitempty"`
	DefaultSortOrder              *int             `json:"default_sort_order,omitempty"`
	DefaultForumLayout            int              `json:"default_forum_layout,omitempty"`
	Status                        *string          `json:"status,omitempty"`
	VoiceStartTime                *FlexInt         `json:"voice_start_time,omitempty"`
	IconEmoji                     json.RawMessage  `json:"icon_emoji,omitempty"`
	ThemeColor                    *int             `json:"theme_color,omitempty"`
	IsMessageRequest              bool             `json:"is_message_request,omitempty"`
	IsSpam                        bool             `json:"is_spam,omitempty"`
	MemberListID                  string           `json:"member_list_id,omitempty"`
	SafetyWarnings                json.RawMessage  `json:"safety_warnings,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes c and keeps the original JSON in Raw.
func (c *Channel) UnmarshalJSON(b []byte) error {
	type plain Channel
	*c = Channel{}
	if err := json.Unmarshal(b, (*plain)(c)); err != nil {
		return err
	}
	c.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodeled fields survive.
func (c Channel) MarshalJSON() ([]byte, error) {
	if len(c.Raw) > 0 {
		return c.Raw, nil
	}
	type plain Channel
	return json.Marshal(plain(c))
}

// IsThread reports whether c is a thread.
func (c *Channel) IsThread() bool { return IsThreadType(c.Type) }

// IsPrivate reports whether c is a DM or group DM.
func (c *Channel) IsPrivate() bool { return IsPrivateType(c.Type) }

// AgeRestricted reports whether c is limited to adults. Discord also restricts channels named "nsfw" or starting with
// "nsfw-". For a thread, check its parent.
func (c *Channel) AgeRestricted() bool {
	if c.NSFW || c.Name == nil {
		return c.NSFW
	}
	switch c.Type {
	case ChannelGuildText, ChannelGuildVoice, ChannelGuildAnnouncement, ChannelGuildStageVoice, ChannelGuildApp:
		return *c.Name == "nsfw" || strings.HasPrefix(*c.Name, "nsfw-")
	}
	return false
}

// Archived reports whether c is an archived thread.
func (c *Channel) Archived() bool { return c.ThreadMetadata != nil && c.ThreadMetadata.Archived }

// Locked reports whether c is a locked thread.
func (c *Channel) Locked() bool {
	return c.IsThread() && c.ThreadMetadata != nil && c.ThreadMetadata.Locked
}

// ScheduledForDeletion reports whether the IS_SCHEDULED_FOR_DELETION flag is set.
func (c *Channel) ScheduledForDeletion() bool {
	return c.Flags&ChannelFlagIsScheduledForDeletion != 0
}

// Overwrite returns the permission overwrite targeting id, if any.
func (c *Channel) Overwrite(id snowflake.ID) (Overwrite, bool) {
	for _, o := range c.PermissionOverwrites {
		if o.ID == id {
			return o, true
		}
	}
	return Overwrite{}, false
}

// Overwrite is a channel permission overwrite for a role or member.
type Overwrite struct {
	ID    snowflake.ID `json:"id"`
	Type  FlexInt      `json:"type"`
	Allow Permissions  `json:"allow"`
	Deny  Permissions  `json:"deny"`
}

// ThreadMetadata holds thread-only state.
type ThreadMetadata struct {
	Archived            bool       `json:"archived"`
	AutoArchiveDuration int        `json:"auto_archive_duration"`
	ArchiveTimestamp    *time.Time `json:"archive_timestamp,omitempty"`
	Locked              bool       `json:"locked"`
	Invitable           *bool      `json:"invitable,omitempty"`
	CreateTimestamp     *time.Time `json:"create_timestamp,omitempty"`
}

// ThreadMember is the current user's (or another user's) thread membership.
type ThreadMember struct {
	ID            snowflake.ID    `json:"id,omitempty"`
	UserID        snowflake.ID    `json:"user_id,omitempty"`
	JoinTimestamp *time.Time      `json:"join_timestamp,omitempty"`
	Flags         *int            `json:"flags"`
	Muted         bool            `json:"muted,omitempty"`
	MuteConfig    json.RawMessage `json:"mute_config,omitempty"`
}

// ForumTag is a tag available in a forum or media channel.
type ForumTag struct {
	ID        snowflake.ID  `json:"id"`
	Name      string        `json:"name"`
	Moderated bool          `json:"moderated"`
	EmojiID   *snowflake.ID `json:"emoji_id,omitempty"`
	EmojiName *string       `json:"emoji_name,omitempty"`
}

// DefaultReaction is a forum channel's default reaction emoji.
type DefaultReaction struct {
	EmojiID   *snowflake.ID `json:"emoji_id,omitempty"`
	EmojiName *string       `json:"emoji_name,omitempty"`
}
