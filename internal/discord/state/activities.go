package state

import (
	"encoding/json"
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) onActivityInstance(data json.RawMessage) error {
	var next types.ActivityInstance
	if err := json.Unmarshal(data, &next); err != nil {
		return err
	}
	loc := next.Location
	if next.ApplicationID == 0 || loc.ID == "" {
		return nil
	}
	rows := &s.dmActivities
	if loc.GuildID != 0 {
		g := s.guilds[loc.GuildID]
		if g == nil || g.guild.Unavailable {
			return nil
		}
		rows = &g.activityInstances
	}
	idx := slices.IndexFunc(*rows, func(old types.ActivityInstance) bool {
		return old.ApplicationID == next.ApplicationID && old.Location.ID == loc.ID
	})
	if len(next.Participants) == 0 || next.InstanceID == "" || next.LaunchID == "" {
		if idx >= 0 {
			*rows = slices.Delete(*rows, idx, idx+1)
		}
		return nil
	}
	channel, ok := s.channels[loc.ChannelID]
	if !ok || channel.GuildID != loc.GuildID || channel.IsPrivate() != (loc.GuildID == 0) {
		return nil
	}
	if idx < 0 {
		*rows = append(*rows, next)
	} else {
		(*rows)[idx] = next
	}
	if loc.GuildID == 0 {
		return nil
	}
	for _, p := range next.Participants {
		if p.UserID == 0 || isNull(p.Member) {
			continue
		}
		var member struct {
			JoinedAt string `json:"joined_at"`
			User     struct {
				ID       snowflake.ID `json:"id"`
				Username string       `json:"username"`
			} `json:"user"`
		}
		if json.Unmarshal(p.Member, &member) == nil && member.JoinedAt != "" && member.User.ID == p.UserID && member.User.Username != "" {
			if err := s.putMember(loc.GuildID, p.Member, nil, true); err != nil {
				return err
			}
		}
	}
	return nil
}

func withoutActivityChannel(rows []types.ActivityInstance, id snowflake.ID) []types.ActivityInstance {
	return slices.DeleteFunc(rows, func(instance types.ActivityInstance) bool { return instance.Location.ChannelID == id })
}
