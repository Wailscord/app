package discord

import (
	"bytes"
	"encoding/json"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

// ScheduledEventSummary describes a series or a single event. It deliberately
// excludes the organizer, description, location, attendees and RSVP state.
type ScheduledEventSummary struct {
	ID         snowflake.ID `json:"id"`
	GuildID    snowflake.ID `json:"guild_id"`
	ChannelID  snowflake.ID `json:"channel_id,omitzero"`
	Name       string       `json:"name"`
	EntityType int          `json:"entity_type"`
	Status     int          `json:"status"`
	Start      time.Time    `json:"scheduled_start_time"`
	End        time.Time    `json:"scheduled_end_time,omitzero"`
	Recurring  bool         `json:"recurring,omitempty"`
}

// ParseScheduledEvent decodes a scheduled event. It returns false if the event has no valid ID, or if its channel
// doesn't fit its type. Only external events have no channel.
func ParseScheduledEvent(data json.RawMessage) (ScheduledEventSummary, bool) {
	var wire struct {
		ScheduledEventSummary
		Channel *snowflake.ID `json:"channel_id"`
		Rule    *struct{}     `json:"recurrence_rule"`
	}
	if json.Unmarshal(data, &wire) != nil || wire.ID == 0 || wire.GuildID == 0 {
		return ScheduledEventSummary{}, false
	}
	e := wire.ScheduledEventSummary
	e.Recurring = wire.Rule != nil
	if wire.Channel == nil {
		return e, e.EntityType == 3
	}
	e.ChannelID = *wire.Channel
	return e, e.ChannelID != 0 && (e.EntityType == 1 || e.EntityType == 2)
}

// MatchesRoom checks a Stage or voice event's destination, not its permissions.
func (e *ScheduledEventSummary) MatchesRoom(guild, channel snowflake.ID, kind int) bool {
	return e.GuildID == guild && e.ChannelID == channel && channel != 0 &&
		(e.EntityType == 1 && kind == ChannelGuildStageVoice || e.EntityType == 2 && kind == ChannelGuildVoice)
}

// Guild is a server. [Guild.ApplyGateway] fills the fields that only gateway events contain, such as the join date and
// member count.
type Guild struct {
	ID                          snowflake.ID    `json:"id"`
	Name                        string          `json:"name"`
	Description                 *string         `json:"description,omitempty"`
	Icon                        *string         `json:"icon,omitempty"`
	Splash                      *string         `json:"splash,omitempty"`
	DiscoverySplash             *string         `json:"discovery_splash,omitempty"`
	Banner                      *string         `json:"banner,omitempty"`
	HomeHeader                  *string         `json:"home_header,omitempty"`
	OwnerID                     snowflake.ID    `json:"owner_id"`
	ApplicationID               *snowflake.ID   `json:"application_id,omitempty"`
	AFKChannelID                *snowflake.ID   `json:"afk_channel_id,omitempty"`
	AFKTimeout                  int             `json:"afk_timeout,omitempty"`
	SystemChannelID             *snowflake.ID   `json:"system_channel_id,omitempty"`
	SystemChannelFlags          int             `json:"system_channel_flags,omitempty"`
	RulesChannelID              *snowflake.ID   `json:"rules_channel_id,omitempty"`
	PublicUpdatesChannelID      *snowflake.ID   `json:"public_updates_channel_id,omitempty"`
	SafetyAlertsChannelID       *snowflake.ID   `json:"safety_alerts_channel_id,omitempty"`
	VerificationLevel           int             `json:"verification_level,omitempty"`
	VerificationRoleID          *snowflake.ID   `json:"verification_role_id,omitempty"`
	ExplicitContentFilter       int             `json:"explicit_content_filter,omitempty"`
	DefaultMessageNotifications int             `json:"default_message_notifications,omitempty"`
	MFALevel                    int             `json:"mfa_level,omitempty"`
	NSFWLevel                   int             `json:"nsfw_level,omitempty"`
	OwnerConfiguredContentLevel int             `json:"owner_configured_content_level,omitempty"`
	NSFW                        bool            `json:"nsfw,omitempty"`
	Features                    []string        `json:"features"`
	VanityURLCode               *string         `json:"vanity_url_code,omitempty"`
	PremiumTier                 int             `json:"premium_tier,omitempty"`
	PremiumProgressBarEnabled   bool            `json:"premium_progress_bar_enabled,omitempty"`
	PreferredLocale             string          `json:"preferred_locale,omitempty"`
	MaxMembers                  int             `json:"max_members,omitempty"`
	MaxVideoChannelUsers        int             `json:"max_video_channel_users,omitempty"`
	MaxStageVideoChannelUsers   int             `json:"max_stage_video_channel_users,omitempty"`
	HubType                     *int            `json:"hub_type,omitempty"`
	LatestOnboardingQuestionID  *snowflake.ID   `json:"latest_onboarding_question_id,omitempty"`
	IncidentsData               json.RawMessage `json:"incidents_data,omitempty"`
	Profile                     json.RawMessage `json:"profile,omitempty"`
	Theme                       json.RawMessage `json:"theme,omitempty"`
	PremiumFeatures             json.RawMessage `json:"premium_features,omitempty"`

	JoinedAt                 *time.Time `json:"joined_at,omitempty"`
	MemberCount              int        `json:"member_count,omitempty"`
	PremiumSubscriptionCount int        `json:"premium_subscription_count,omitempty"`
	Large                    bool       `json:"large,omitempty"`
	Lazy                     bool       `json:"lazy,omitempty"`
	Unavailable              bool       `json:"unavailable,omitempty"`
	GeoRestricted            bool       `json:"geo_restricted,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes g and keeps the original JSON in Raw.
func (g *Guild) UnmarshalJSON(b []byte) error {
	type plain Guild
	*g = Guild{}
	if err := json.Unmarshal(b, (*plain)(g)); err != nil {
		return err
	}
	g.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodelled fields survive.
func (g Guild) MarshalJSON() ([]byte, error) {
	if len(g.Raw) > 0 {
		return g.Raw, nil
	}
	type plain Guild
	return json.Marshal(plain(g))
}

// ApplyGateway copies the gateway-only guild fields (joined_at,
// member_count and so on) present in a gateway guild object into g.
// Fields missing from gateway keep their current value.
func (g *Guild) ApplyGateway(gateway json.RawMessage) error {
	var f struct {
		JoinedAt                 *time.Time `json:"joined_at"`
		MemberCount              *int       `json:"member_count"`
		PremiumSubscriptionCount *int       `json:"premium_subscription_count"`
		Large                    *bool      `json:"large"`
		Lazy                     *bool      `json:"lazy"`
		Unavailable              *bool      `json:"unavailable"`
		GeoRestricted            *bool      `json:"geo_restricted"`
	}
	if err := json.Unmarshal(gateway, &f); err != nil {
		return err
	}
	if f.JoinedAt != nil {
		g.JoinedAt = f.JoinedAt
	}
	setIf(&g.MemberCount, f.MemberCount)
	setIf(&g.PremiumSubscriptionCount, f.PremiumSubscriptionCount)
	setIf(&g.Large, f.Large)
	setIf(&g.Lazy, f.Lazy)
	setIf(&g.Unavailable, f.Unavailable)
	setIf(&g.GeoRestricted, f.GeoRestricted)
	return nil
}

func setIf[T any](dst *T, src *T) {
	if src != nil {
		*dst = *src
	}
}

func (g *Guild) AgeRestricted() bool {
	restricted := func(level int) bool { return level == 1 || level == 3 }
	return restricted(g.NSFWLevel) || restricted(g.OwnerConfiguredContentLevel)
}

// HasFeature reports whether the guild has the named feature flag.
func (g *Guild) HasFeature(name string) bool {
	for _, f := range g.Features {
		if f == name {
			return true
		}
	}
	return false
}

// Role is a guild role.
type Role struct {
	ID           snowflake.ID    `json:"id"`
	Name         string          `json:"name"`
	Description  *string         `json:"description,omitempty"`
	Color        int             `json:"color"`
	Colors       json.RawMessage `json:"colors,omitempty"`
	Hoist        bool            `json:"hoist"`
	Icon         *string         `json:"icon,omitempty"`
	UnicodeEmoji *string         `json:"unicode_emoji,omitempty"`
	Position     int             `json:"position"`
	Permissions  Permissions     `json:"permissions"`
	Managed      bool            `json:"managed"`
	Mentionable  bool            `json:"mentionable"`
	Flags        int             `json:"flags,omitempty"`
	Tags         json.RawMessage `json:"tags,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes r and keeps the original JSON in Raw.
func (r *Role) UnmarshalJSON(b []byte) error {
	type plain Role
	*r = Role{}
	if err := json.Unmarshal(b, (*plain)(r)); err != nil {
		return err
	}
	r.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodelled fields survive.
func (r Role) MarshalJSON() ([]byte, error) {
	if len(r.Raw) > 0 {
		return r.Raw, nil
	}
	type plain Role
	return json.Marshal(plain(r))
}

// ExpressionSummary is a custom emoji, sticker or Soundboard sound from a guild's inventory.
// Available describes the asset, not the current user's permission to use it.
type ExpressionSummary struct {
	ID             snowflake.ID `json:"id"`
	GuildID        snowflake.ID `json:"guild_id"`
	Kind           string       `json:"kind"`
	Name           string       `json:"name"`
	Available      bool         `json:"available"`
	Animated       bool         `json:"animated,omitempty"`
	RoleRestricted bool         `json:"role_restricted,omitempty"`
	FormatType     int          `json:"format_type,omitempty"`
	Volume         *float64     `json:"volume,omitempty"`
}

// Emoji is a custom guild emoji or, with a nil ID, a unicode emoji.
type Emoji struct {
	ID            *snowflake.ID  `json:"id"`
	GuildID       *snowflake.ID  `json:"guild_id,omitempty"`
	Name          *string        `json:"name"`
	Roles         []snowflake.ID `json:"roles,omitempty"`
	User          *User          `json:"user,omitempty"`
	RequireColons bool           `json:"require_colons,omitempty"`
	Managed       bool           `json:"managed,omitempty"`
	Animated      bool           `json:"animated,omitempty"`
	Available     *bool          `json:"available,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes e and keeps the original JSON in Raw.
func (e *Emoji) UnmarshalJSON(b []byte) error {
	type plain Emoji
	*e = Emoji{}
	if err := json.Unmarshal(b, (*plain)(e)); err != nil {
		return err
	}
	e.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodelled fields survive.
func (e Emoji) MarshalJSON() ([]byte, error) {
	if len(e.Raw) > 0 {
		return e.Raw, nil
	}
	type plain Emoji
	return json.Marshal(plain(e))
}

// Same reports whether e and o denote the same emoji. Like the client,
// custom emojis compare by ID and unicode emojis by name.
func (e *Emoji) Same(o *Emoji) bool {
	if o.ID != nil {
		return e.ID != nil && *e.ID == *o.ID
	}
	return e.ID == nil && e.Name != nil && o.Name != nil && *e.Name == *o.Name
}

// Sticker is a guild or standard sticker.
type Sticker struct {
	ID          snowflake.ID  `json:"id"`
	PackID      *snowflake.ID `json:"pack_id,omitempty"`
	Name        string        `json:"name"`
	Description *string       `json:"description,omitempty"`
	Tags        string        `json:"tags"`
	Type        int           `json:"type"`
	FormatType  int           `json:"format_type"`
	Available   *bool         `json:"available,omitempty"`
	GuildID     *snowflake.ID `json:"guild_id,omitempty"`
	User        *User         `json:"user,omitempty"`
	SortValue   *int          `json:"sort_value,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes s and keeps the original JSON in Raw.
func (s *Sticker) UnmarshalJSON(b []byte) error {
	type plain Sticker
	*s = Sticker{}
	if err := json.Unmarshal(b, (*plain)(s)); err != nil {
		return err
	}
	s.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodelled fields survive.
func (s Sticker) MarshalJSON() ([]byte, error) {
	if len(s.Raw) > 0 {
		return s.Raw, nil
	}
	type plain Sticker
	return json.Marshal(plain(s))
}

// StickerItem is the short sticker form attached to messages.
type StickerItem struct {
	ID         snowflake.ID `json:"id"`
	Name       string       `json:"name"`
	FormatType int          `json:"format_type"`
}
