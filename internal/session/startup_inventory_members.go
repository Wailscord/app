package session

import (
	"reflect"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

type MemberActivityEntry struct {
	ID           snowflake.ID          `json:"id"`
	OriginalID   snowflake.ID          `json:"original_id,omitzero"`
	AuthorType   int                   `json:"author_type"`
	AuthorID     snowflake.ID          `json:"author_id"`
	ChannelID    snowflake.ID          `json:"channel_id,omitzero"`
	Participants []snowflake.ID        `json:"participants"`
	ContentType  int                   `json:"content_type"`
	ExpiresAt    string                `json:"expires_at,omitzero"`
	Traits       []MemberActivityTrait `json:"traits"`
	Extra        MemberActivityExtra   `json:"extra"`
}

type MemberActivityTrait struct {
	Type                  int     `json:"type"`
	IsLive                bool    `json:"is_live,omitzero"`
	FirstTime             bool    `json:"first_time,omitzero"`
	DurationSeconds       float64 `json:"duration_seconds,omitzero"`
	Range                 int     `json:"range,omitzero"`
	ResurrectedLastPlayed string  `json:"resurrected_last_played,omitzero"`
	Marathon              int     `json:"marathon,omitzero"`
	StreakCountDays       int     `json:"streak_count_days,omitzero"`
	Trending              int     `json:"trending,omitzero"`
	Count                 int     `json:"count,omitzero"`
}

type MemberActivityExtra struct {
	Type                  string                `json:"type,omitzero"`
	ApplicationID         snowflake.ID          `json:"application_id,omitzero"`
	GameName              string                `json:"game_name,omitzero"`
	Platform              int                   `json:"platform,omitzero"`
	ActivityName          string                `json:"activity_name,omitzero"`
	MediaTitle            string                `json:"media_title,omitzero"`
	MediaSubtitle         string                `json:"media_subtitle,omitzero"`
	MediaAssetsLargeImage string                `json:"media_assets_large_image,omitzero"`
	MediaAssetsLargeText  string                `json:"media_assets_large_text,omitzero"`
	URL                   string                `json:"url,omitzero"`
	Entries               []MemberActivityTrack `json:"entries,omitzero"`
	Media                 MemberActivityMedia   `json:"media,omitzero"`
	Artist                MemberActivityArtist  `json:"artist,omitzero"`
}

type MemberActivityTrack struct {
	Media MemberActivityMedia `json:"media"`
}

type MemberActivityMedia struct {
	Provider         int                    `json:"provider"`
	MediaType        int                    `json:"media_type,omitzero"`
	Title            string                 `json:"title,omitzero"`
	ParentTitle      string                 `json:"parent_title,omitzero"`
	Artists          []MemberActivityArtist `json:"artists,omitzero"`
	ExternalID       string                 `json:"external_id,omitzero"`
	ExternalParentID string                 `json:"external_parent_id,omitzero"`
	ImageURL         string                 `json:"image_url,omitzero"`
}

type MemberActivityArtist struct {
	Name       string `json:"name"`
	ExternalID string `json:"external_id,omitzero"`
}

func (c *inventoryContent) memberEntry() (MemberActivityEntry, bool) {
	extra, ok := c.Extra.forCard(*c.ContentType)
	if !ok {
		return MemberActivityEntry{}, false
	}
	entry := MemberActivityEntry{
		ID: c.ID, OriginalID: c.OriginalID, AuthorType: c.AuthorType, AuthorID: c.AuthorID,
		ChannelID: c.ChannelID, Participants: c.Participants, ContentType: *c.ContentType,
		Traits: memberTraits(c.Traits), Extra: extra,
	}
	if c.ExpiresAt != nil {
		entry.ExpiresAt = c.ExpiresAt.Format(time.RFC3339Nano)
	}
	return entry, true
}

func memberTraits(traits []MemberActivityTrait) []MemberActivityTrait {
	if traits == nil {
		return []MemberActivityTrait{}
	}
	out := traits[:0]
	for _, v := range traits {
		t := MemberActivityTrait{Type: v.Type}
		switch v.Type {
		case 1:
			t.FirstTime = v.FirstTime
		case 2:
			t.DurationSeconds = v.DurationSeconds
		case 3:
			t.IsLive = v.IsLive
		case 4:
			t.Range = v.Range
		case 5:
			if _, err := time.Parse(time.RFC3339Nano, v.ResurrectedLastPlayed); err != nil {
				continue
			}
			t.ResurrectedLastPlayed = v.ResurrectedLastPlayed
		case 6:
			t.Marathon = v.Marathon
		case 7:
		case 8:
			t.StreakCountDays = v.StreakCountDays
		case 9:
			t.Trending = v.Trending
		case 12:
			t.Count = v.Count
		default:
			continue
		}
		out = append(out, t)
	}
	clear(traits[len(out):])
	return out
}

func (x *MemberActivityExtra) forCard(kind int) (MemberActivityExtra, bool) {
	var out MemberActivityExtra
	var tag string
	switch kind {
	case 1, 3:
		if x.ApplicationID == 0 || strings.TrimSpace(x.GameName) == "" {
			return out, false
		}
		tag = "played_game_extra"
		if kind == 3 && x.Type == "top_game_extra" {
			tag = x.Type
		}
		out.ApplicationID, out.GameName, out.Platform = x.ApplicationID, x.GameName, x.Platform
	case 2:
		if x.ApplicationID == 0 || strings.TrimSpace(x.MediaTitle) == "" {
			return out, false
		}
		tag = "watched_media_extra"
		out.ApplicationID, out.MediaTitle, out.MediaSubtitle = x.ApplicationID, x.MediaTitle, x.MediaSubtitle
		out.MediaAssetsLargeText = x.MediaAssetsLargeText
		image := x.MediaAssetsLargeImage
		if id, err := snowflake.Parse(image); err == nil && id != 0 || inventoryShowImage.MatchString(image) {
			out.MediaAssetsLargeImage = image
		}
		if inventoryShowURL.MatchString(x.URL) {
			out.URL = x.URL
		}
	case 5:
		if len(x.Entries) == 0 {
			return out, false
		}
		tag = "listened_session_extra"
		for i := range x.Entries {
			if !x.Entries[i].Media.clean() {
				return out, false
			}
		}
		out.Entries = x.Entries
	case 6:
		if !x.Media.clean() || !x.Artist.clean() {
			return out, false
		}
		tag = "top_artist_extra"
		out.Media, out.Artist = x.Media, x.Artist
	case 8:
		if x.ApplicationID == 0 || strings.TrimSpace(x.ActivityName) == "" {
			return out, false
		}
		tag = "launched_activity_extra"
		out.ApplicationID, out.ActivityName = x.ApplicationID, x.ActivityName
	default:
		return out, false
	}
	if x.Type == tag {
		out.Type = tag
	}
	return out, true
}

var (
	inventoryShowURL   = regexp.MustCompile(`^https://(www\.)?crunchyroll\.com/([a-zA-Z-]+/)?(watch|series)/[a-zA-Z0-9_-]+(/[a-zA-Z0-9_-]+)*/?$`)
	inventoryShowImage = regexp.MustCompile(`^mp:external/[a-zA-Z0-9_-]+/https/([a-zA-Z0-9-]+\.)*crunchyroll\.com(/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+$`)
	inventoryMusicArt  = regexp.MustCompile(`^(spotify:|https://((media|images-ext-[12])\.discordapp\.net/external/[a-zA-Z0-9_-]+/https/)?i\.scdn\.co/image/)[a-zA-Z0-9]+$`)
	inventoryMusicID   = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
)

func (m *MemberActivityMedia) clean() bool {
	if m.Provider != 1 {
		return false
	}
	if !inventoryMusicArt.MatchString(m.ImageURL) {
		m.ImageURL = ""
	}
	if !inventoryMusicID.MatchString(m.ExternalID) {
		m.ExternalID = ""
	}
	if !inventoryMusicID.MatchString(m.ExternalParentID) {
		m.ExternalParentID = ""
	}
	for i := range m.Artists {
		if !m.Artists[i].clean() {
			return false
		}
	}
	return true
}

func (a *MemberActivityArtist) clean() bool {
	if !inventoryMusicID.MatchString(a.ExternalID) {
		a.ExternalID = ""
	}
	return strings.TrimSpace(a.Name) != ""
}

func (s *Session) MemberActivity(account snowflake.ID, sessionID string) []MemberActivityEntry {
	feed, _ := s.inventorySnapshot(account, sessionID)
	out := make([]MemberActivityEntry, len(feed.memberEntries))
	for i, entry := range feed.memberEntries {
		entry.Participants = slices.Clone(entry.Participants)
		entry.Traits = slices.Clone(entry.Traits)
		entry.Extra.Media.Artists = slices.Clone(entry.Extra.Media.Artists)
		entry.Extra.Entries = slices.Clone(entry.Extra.Entries)
		for j := range entry.Extra.Entries {
			media := &entry.Extra.Entries[j].Media
			media.Artists = slices.Clone(media.Artists)
		}
		out[i] = entry
	}
	return out
}

func (s *Session) CurrentMemberActivity(account snowflake.ID, sessionID string, entry *MemberActivityEntry) bool {
	if entry == nil {
		return false
	}
	feed, hidden := s.inventorySnapshot(account, sessionID)
	if hidden {
		return false
	}
	for i := range feed.memberEntries {
		card := &feed.memberEntries[i]
		if card.ID != entry.ID || !reflect.DeepEqual(card, entry) {
			continue
		}
		if card.ExpiresAt == "" {
			return true
		}
		expires, err := time.Parse(time.RFC3339Nano, card.ExpiresAt)
		return err == nil && time.Now().Before(expires)
	}
	return false
}
