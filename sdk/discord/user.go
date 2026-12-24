package discord

import (
	"bytes"
	"cmp"
	"encoding/json"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

// User is a Discord user. Fields of the current user (email, mfa_enabled and
// so on) are only filled for the connected account.
type User struct {
	ID                   snowflake.ID    `json:"id"`
	Username             string          `json:"username"`
	Discriminator        string          `json:"discriminator,omitempty"`
	GlobalName           *string         `json:"global_name,omitempty"`
	Avatar               *string         `json:"avatar,omitempty"`
	AvatarDecorationData json.RawMessage `json:"avatar_decoration_data,omitempty"`
	Banner               *string         `json:"banner,omitempty"`
	AccentColor          *int            `json:"accent_color,omitempty"`
	Bot                  bool            `json:"bot,omitempty"`
	System               bool            `json:"system,omitempty"`
	PublicFlags          FlexInt         `json:"public_flags,omitempty"`
	Flags                FlexInt         `json:"flags,omitempty"`
	PremiumType          int             `json:"premium_type,omitempty"`
	PrimaryGuild         json.RawMessage `json:"primary_guild,omitempty"`
	Collectibles         json.RawMessage `json:"collectibles,omitempty"`
	DisplayNameStyles    json.RawMessage `json:"display_name_styles,omitempty"`

	Email                 *string `json:"email,omitempty"`
	Verified              bool    `json:"verified,omitempty"`
	MFAEnabled            bool    `json:"mfa_enabled,omitempty"`
	Phone                 *string `json:"phone,omitempty"`
	Locale                string  `json:"locale,omitempty"`
	NSFWAllowed           *bool   `json:"nsfw_allowed,omitempty"`
	AgeVerificationStatus int     `json:"age_verification_status,omitempty"`
	Bio                   string  `json:"bio,omitempty"`
	Pronouns              string  `json:"pronouns,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes u and keeps the original JSON in Raw.
func (u *User) UnmarshalJSON(b []byte) error {
	type plain User
	*u = User{}
	if err := json.Unmarshal(b, (*plain)(u)); err != nil {
		return err
	}
	u.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodeled fields survive.
func (u User) MarshalJSON() ([]byte, error) {
	if len(u.Raw) > 0 {
		return u.Raw, nil
	}
	type plain User
	return json.Marshal(plain(u))
}

// DisplayName returns the global name when set, else the username.
func (u *User) DisplayName() string {
	if u.GlobalName != nil && *u.GlobalName != "" {
		return *u.GlobalName
	}
	return u.Username
}

// Member is a member of a server. Members from the State of package sdk have a UserID and no User, so look the user up
// by ID.
type Member struct {
	User                       *User           `json:"user,omitempty"`
	UserID                     snowflake.ID    `json:"user_id,omitempty"`
	GuildID                    snowflake.ID    `json:"guild_id,omitempty"`
	Nick                       *string         `json:"nick,omitempty"`
	Avatar                     *string         `json:"avatar,omitempty"`
	Banner                     *string         `json:"banner,omitempty"`
	Bio                        string          `json:"bio,omitempty"`
	Roles                      []snowflake.ID  `json:"roles"`
	JoinedAt                   *time.Time      `json:"joined_at,omitempty"`
	PremiumSince               *time.Time      `json:"premium_since,omitempty"`
	Deaf                       bool            `json:"deaf,omitempty"`
	Mute                       bool            `json:"mute,omitempty"`
	Pending                    bool            `json:"pending,omitempty"`
	Flags                      int             `json:"flags,omitempty"`
	CommunicationDisabledUntil *time.Time      `json:"communication_disabled_until,omitempty"`
	UnusualDMActivityUntil     *time.Time      `json:"unusual_dm_activity_until,omitempty"`
	AvatarDecorationData       json.RawMessage `json:"avatar_decoration_data,omitempty"`
	Collectibles               json.RawMessage `json:"collectibles,omitempty"`
	DisplayNameStyles          json.RawMessage `json:"display_name_styles,omitempty"`

	Raw json.RawMessage `json:"-"`
}

func (u *User) id() snowflake.ID {
	if u == nil {
		return 0
	}
	return u.ID
}

// UnmarshalJSON decodes m and keeps the original JSON in Raw.
func (m *Member) UnmarshalJSON(b []byte) error {
	type plain Member
	*m = Member{}
	if err := json.Unmarshal(b, (*plain)(m)); err != nil {
		return err
	}
	m.UserID = cmp.Or(m.UserID, m.User.id())
	m.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodeled fields survive.
func (m Member) MarshalJSON() ([]byte, error) {
	if len(m.Raw) > 0 {
		return m.Raw, nil
	}
	type plain Member
	return json.Marshal(plain(m))
}

// TimedOut reports whether the member's communication is disabled at now.
func (m *Member) TimedOut(now time.Time) bool {
	return m.CommunicationDisabledUntil != nil && m.CommunicationDisabledUntil.After(now)
}

// Quarantined reports whether AutoMod quarantined the member.
func (m *Member) Quarantined() bool { return m.Flags&MemberFlagsQuarantined != 0 }

// Relationship is an entry of the relationship list (friends, blocks, requests).
type Relationship struct {
	ID                  snowflake.ID  `json:"id"`
	Type                int           `json:"type"`
	User                *User         `json:"user,omitempty"`
	UserID              snowflake.ID  `json:"user_id,omitempty"`
	Nickname            *string       `json:"nickname,omitempty"`
	Since               *time.Time    `json:"since,omitempty"`
	IsSpamRequest       bool          `json:"is_spam_request,omitempty"`
	StrangerRequest     bool          `json:"stranger_request,omitempty"`
	UserIgnored         bool          `json:"user_ignored,omitempty"`
	OriginApplicationID *snowflake.ID `json:"origin_application_id,omitempty"`
	Note                *string       `json:"note,omitempty"`

	Raw json.RawMessage `json:"-"`
}

// UnmarshalJSON decodes r and keeps the original JSON in Raw.
func (r *Relationship) UnmarshalJSON(b []byte) error {
	type plain Relationship
	*r = Relationship{}
	if err := json.Unmarshal(b, (*plain)(r)); err != nil {
		return err
	}
	r.Raw = bytes.Clone(b)
	return nil
}

// MarshalJSON returns Raw when present so unmodeled fields survive.
func (r Relationship) MarshalJSON() ([]byte, error) {
	if len(r.Raw) > 0 {
		return r.Raw, nil
	}
	type plain Relationship
	return json.Marshal(plain(r))
}
