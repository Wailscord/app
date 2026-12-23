package state

import (
	"encoding/json"
	"maps"
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type ActivityUser struct {
	ID            snowflake.ID        `json:"id"`
	Username      string              `json:"username"`
	Discriminator string              `json:"discriminator"`
	GlobalName    *string             `json:"global_name"`
	Avatar        *string             `json:"avatar"`
	PublicFlags   int64               `json:"public_flags"`
	Bot           bool                `json:"bot"`
	Flags         int64               `json:"flags"`
	PremiumType   int                 `json:"premium_type"`
	Nickname      *string             `json:"nickname,omitempty"`
	Decoration    *activityDecoration `json:"avatar_decoration_data"`
}

type activityDecoration struct {
	Asset     string       `json:"asset"`
	SKU       snowflake.ID `json:"sku_id"`
	ExpiresAt *int64       `json:"expires_at"`
}

func ActivityDecoration(raw json.RawMessage) *activityDecoration {
	var d activityDecoration
	if len(raw) == 0 || json.Unmarshal(raw, &d) != nil || d.SKU == 0 || d.Asset == "" {
		return nil
	}
	return &d
}

func activityValue[T any](p *T) *T {
	if p == nil {
		return nil
	}
	return new(*p)
}

func ProjectActivityUser(u *types.User) ActivityUser {
	return ActivityUser{
		ID: u.ID, Username: u.Username, Discriminator: u.Discriminator,
		GlobalName: activityValue(u.GlobalName), Avatar: activityValue(u.Avatar),
		PublicFlags: int64(u.PublicFlags), Flags: int64(u.PublicFlags), Bot: u.Bot,
		Decoration: ActivityDecoration(u.AvatarDecorationData),
	}
}

type ActivityRelationship struct {
	Type     int          `json:"type"`
	User     ActivityUser `json:"user"`
	Presence struct {
		Status   string            `json:"status"`
		Activity *relationshipGame `json:"activity"`
	} `json:"presence"`
}

type relationshipGame struct {
	ApplicationID      snowflake.ID              `json:"application_id"`
	Type               int                       `json:"type"`
	Name               string                    `json:"name"`
	URL                *string                   `json:"url,omitempty"`
	Details            *string                   `json:"details,omitempty"`
	State              *string                   `json:"state,omitempty"`
	StatusDisplayType  *int                      `json:"status_display_type,omitempty"`
	CreatedAt          types.FlexInt             `json:"created_at,omitempty"`
	Timestamps         *types.ActivityTimestamps `json:"timestamps,omitempty"`
	Flags              int                       `json:"flags,omitempty"`
	Instance           bool                      `json:"instance,omitempty"`
	Platform           string                    `json:"platform,omitempty"`
	SupportedPlatforms []string                  `json:"supported_platforms,omitempty"`
	Party              *types.ActivityParty      `json:"party,omitempty"`
	Assets             *relationshipAssets       `json:"assets,omitempty"`
	Buttons            []string                  `json:"buttons,omitempty"`
}

type relationshipAssets struct {
	LargeImage string `json:"large_image,omitempty"`
	LargeText  string `json:"large_text,omitempty"`
	LargeURL   string `json:"large_url,omitempty"`
	SmallImage string `json:"small_image,omitempty"`
	SmallText  string `json:"small_text,omitempty"`
	SmallURL   string `json:"small_url,omitempty"`
}

func relationshipActivity(activities []types.Activity, app snowflake.ID) *relationshipGame {
	for i := range activities {
		a := &activities[i]
		if a.ApplicationID == nil || *a.ApplicationID != app || a.Name == "" {
			continue
		}
		game := &relationshipGame{
			ApplicationID: app, Type: a.Type, Name: a.Name, URL: activityValue(a.URL),
			Details: activityValue(a.Details), State: activityValue(a.State), StatusDisplayType: activityValue(a.StatusDisplayType),
			CreatedAt: a.CreatedAt, Timestamps: activityValue(a.Timestamps), Flags: a.Flags, Instance: a.Instance,
			Platform: a.Platform, SupportedPlatforms: slices.Clone(a.SupportedPlatforms),
		}
		if a.Party != nil && len(a.Party.Size) == 2 {
			game.Party = &types.ActivityParty{Size: slices.Clone(a.Party.Size)}
		}
		if len(a.Assets) > 0 && json.Unmarshal(a.Assets, &game.Assets) != nil {
			game.Assets = nil
		}
		if len(a.Buttons) > 0 && json.Unmarshal(a.Buttons, &game.Buttons) != nil {
			game.Buttons = nil
		}
		return game
	}
	return nil
}

func (s *State) knownRelationship(id snowflake.ID) bool {
	r := s.relationships[id]
	return id != 0 && id != s.me.ID && r.ID == id && (r.UserID == 0 || r.UserID == id) &&
		r.Type >= types.RelationshipFriend && r.Type <= types.RelationshipSuggestion
}

func (s *State) activityRelationship(id, app snowflake.ID, removed bool) (ActivityRelationship, bool) {
	u := s.users[id]
	if u.ID != id || u.Username == "" || !removed && !s.knownRelationship(id) {
		return ActivityRelationship{}, false
	}
	row := ActivityRelationship{User: ProjectActivityUser(&u)}
	row.Presence.Status = types.StatusOffline
	if removed {
		return row, true
	}
	row.Type = s.relationships[id].Type
	if u.PublicFlags&(1<<19) != 0 {
		row.Presence.Status = "unknown"
	}
	if latest, found := s.latestPresence(id); found {
		switch latest.p.Status {
		case types.StatusOnline, types.StatusIdle, types.StatusDND:
			row.Presence.Status = latest.p.Status
			row.Presence.Activity = relationshipActivity(latest.p.Activities, app)
		}
	}
	return row, true
}

func (s *State) ActivityRelationships(account, app snowflake.ID) []ActivityRelationship {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if account == 0 || account != s.me.ID || app == 0 {
		return nil
	}
	rows := make([]ActivityRelationship, 0, len(s.relationships))
	for _, id := range slices.Sorted(maps.Keys(s.relationships)) {
		if row, ok := s.activityRelationship(id, app, false); ok {
			rows = append(rows, row)
		}
	}
	return rows
}
