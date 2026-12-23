package state

import (
	"cmp"
	"math"
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type FriendsWidgetOrder struct {
	Friends     map[snowflake.ID]int `json:"friends"`
	Suggestions map[snowflake.ID]int `json:"suggestions"`
}

func (s *State) RankWidgetPeople(account snowflake.ID, scores map[snowflake.ID]float64) FriendsWidgetOrder {
	type candidate struct {
		id    snowflake.ID
		score int
	}
	var friends, suggestions []candidate
	s.mu.RLock()
	if account == 0 || account != s.me.ID {
		s.mu.RUnlock()
		return FriendsWidgetOrder{}
	}
	for id, score := range scores {
		u, r := s.users[id], s.relationships[id]
		if id == 0 || id == account || u.ID != id || u.Username == "" || u.Bot || u.System ||
			r.UserIgnored || r.IsSpamRequest || r.UserID != 0 && r.UserID != id {
			continue
		}
		row := candidate{id, int(math.Round(min(1, score) * 1e6))}
		switch r.Type {
		case types.RelationshipFriend:
			if row.score > 0 {
				friends = append(friends, row)
			}
		case types.RelationshipNone, types.RelationshipImplicit:
			if score > .1634 {
				suggestions = append(suggestions, row)
			}
		}
	}
	s.mu.RUnlock()
	rank := func(rows []candidate) map[snowflake.ID]int {
		slices.SortFunc(rows, func(a, b candidate) int { return cmp.Compare(b.score, a.score) })
		out := make(map[snowflake.ID]int, len(rows))
		index := 0
		for i, row := range rows {
			if i > 0 && row.score != rows[i-1].score {
				index++
			}
			out[row.id] = index
		}
		return out
	}
	return FriendsWidgetOrder{Friends: rank(friends), Suggestions: rank(suggestions)}
}
