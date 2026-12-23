package state

import (
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) CreatorAccess(guild, account snowflake.ID, owner bool) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guild]
	if g == nil || account == 0 || account != s.me.ID || g.guild.Unavailable || g.guild.GeoRestricted ||
		s.lurking(g) || s.isGuest(guild) || g.members[account].Pending || owner && g.guild.OwnerID != account ||
		!s.basePerms(g, account, nil).Has(types.PermAdministrator) {
		return false
	}
	features := g.guild.Features
	return !slices.Contains(features, "CREATOR_MONETIZABLE_DISABLED") &&
		(slices.Contains(features, "CREATOR_MONETIZABLE") || slices.Contains(features, "CREATOR_MONETIZABLE_PROVISIONAL"))
}
