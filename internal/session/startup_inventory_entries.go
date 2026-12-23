package session

import (
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"slices"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

type ActivityInventoryEntry struct {
	ID            snowflake.ID   `json:"id"`
	ApplicationID snowflake.ID   `json:"applicationId"`
	AuthorID      snowflake.ID   `json:"authorId"`
	Participants  []snowflake.ID `json:"participants"`
	Live          bool           `json:"live,omitempty"`
	Trending      bool           `json:"trending,omitempty"`
	ExpiresAt     int64          `json:"expiresAt,omitempty"`
}

type inventoryResponse struct {
	RequestID    json.RawMessage   `json:"request_id"`
	RefreshToken *string           `json:"refresh_token"`
	WaitMS       float64           `json:"wait_ms_until_next_fetch"`
	StaleMS      *float64          `json:"refresh_stale_inbox_after_ms"`
	Unranked     []json.RawMessage `json:"unranked_game_entries"`
	Entries      []json.RawMessage `json:"entries"`
}

type inventoryFeed struct {
	inventoryEntries []ActivityInventoryEntry
	memberEntries    []MemberActivityEntry
}

func (f *inventoryFeed) empty() bool {
	return len(f.inventoryEntries) == 0 && len(f.memberEntries) == 0
}

func (r *inventoryResponse) project() inventoryFeed {
	var feed inventoryFeed
	var requestID string
	ranked := len(r.RequestID) != 0 && jsonv2.Unmarshal(r.RequestID, &requestID) == nil && strings.TrimSpace(requestID) != ""
	feed.add(r.Unranked, false)
	feed.add(r.Entries, ranked)
	return feed
}

type inventoryContent struct {
	ID           snowflake.ID          `json:"id"`
	OriginalID   snowflake.ID          `json:"original_id"`
	ContentType  *int                  `json:"content_type"`
	LegacyType   *int                  `json:"type"`
	AuthorType   int                   `json:"author_type"`
	AuthorID     snowflake.ID          `json:"author_id"`
	ChannelID    snowflake.ID          `json:"channel_id"`
	Participants []snowflake.ID        `json:"participants"`
	ExpiresAt    *time.Time            `json:"expires_at"`
	Extra        MemberActivityExtra   `json:"extra"`
	Traits       []MemberActivityTrait `json:"traits"`
}

func (f *inventoryFeed) add(rows []json.RawMessage, ranked bool) {
	for _, raw := range rows {
		var row struct {
			Content inventoryContent `json:"content"`
		}
		if jsonv2.Unmarshal(raw, &row) != nil {
			continue
		}
		c := &row.Content
		if c.AuthorType != 1 || c.ID == 0 || c.AuthorID == 0 || slices.Contains(c.Participants, 0) {
			continue
		}
		kind := c.ContentType
		if kind == nil {
			kind = c.LegacyType
		}
		if kind == nil || c.LegacyType != nil && *kind != *c.LegacyType {
			continue
		}
		if c.Participants == nil {
			c.Participants = []snowflake.ID{}
		}
		if (*kind == 1 || *kind == 8) && c.Extra.ApplicationID != 0 {
			f.inventoryEntries = append(f.inventoryEntries, c.game())
		}
		if ranked && c.ContentType != nil {
			if entry, ok := c.memberEntry(); ok {
				f.memberEntries = append(f.memberEntries, entry)
			}
		}
	}
}

func (c *inventoryContent) game() ActivityInventoryEntry {
	entry := ActivityInventoryEntry{
		ID: c.ID, ApplicationID: c.Extra.ApplicationID, AuthorID: c.AuthorID,
		Participants: c.Participants,
	}
	if c.ExpiresAt != nil {
		entry.ExpiresAt = c.ExpiresAt.UnixMilli()
	}
	for _, trait := range c.Traits {
		switch trait.Type {
		case 3:
			entry.Live = entry.Live || trait.IsLive
		case 9:
			entry.Trending = entry.Trending || trait.Trending == 1
		}
	}
	return entry
}
