package state

import (
	"encoding/json"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) CanShareCheckpoint(account snowflake.ID, session string, channel snowflake.ID, audience GameInviteAudience, opened *types.Channel) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.canShareMessage(account, session, channel, audience, opened, types.PermSendMessages)
}

func (s *State) canShareMessage(account snowflake.ID, session string, channel snowflake.ID, audience GameInviteAudience, opened *types.Channel, required types.Permissions) bool {
	if audience.Type == types.ChannelDM && len(audience.RecipientIDs) == 1 && audience.GuildID == 0 && opened != nil {
		if _, present := s.channels[channel]; !present {
			var gateway string
			return account != 0 && account == s.me.ID && channel != 0 && opened.ID == channel && !opened.Archived() && session != "" &&
				json.Unmarshal(s.extra["session_id"], &gateway) == nil && session == gateway && s.gameDM(opened, audience.RecipientIDs[0])
		}
	}
	ch := s.channels[channel]
	if ch.Archived() || ch.Type == types.ChannelGuildSpace {
		return false
	}
	return s.frameAudience(account, session, channel, &audience, required)
}
