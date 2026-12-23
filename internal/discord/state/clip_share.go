package state

import (
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type ClipShareAccess struct {
	Largest      int
	Total        int64
	ContentUnits int
	Official     bool
	TTS          bool
	ReplyID      snowflake.ID
}

func (s *State) CanShareClips(account snowflake.ID, session string, channel snowflake.ID, audience GameInviteAudience, opened *types.Channel, access ClipShareAccess) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	required := types.PermSendMessages | types.PermAttachFiles
	if access.Official {
		required |= types.PermManageOfficialMessages
	}
	if access.TTS {
		required |= types.PermSendTTSMessages
	}
	if access.ReplyID != 0 {
		required |= types.PermReadMessageHistory
		cache := s.messages[channel]
		if cache == nil {
			return false
		}
		msg := cache.byID[access.ReplyID]
		if msg.ChannelID != channel || msg.GuildID != 0 && msg.GuildID != audience.GuildID || msg.Flags&types.MessageFlagsLocalOnly != 0 {
			return false
		}
	}
	if !s.canShareMessage(account, session, channel, audience, opened, required) {
		return false
	}
	var g *guildState
	if audience.GuildID != 0 {
		ch := s.channels[channel]
		g = s.uploadGuild(&ch)
		if g == nil || access.Official && (ch.Type == types.ChannelGuildVoice || ch.Type == types.ChannelGuildStageVoice || !g.guild.HasFeature("VERIFIED")) {
			return false
		}
	} else if access.Official || access.TTS {
		return false
	}
	contentLimit := 2000
	if s.me.PremiumType == 2 {
		contentLimit = 4000
	}
	return access.ContentUnits <= contentLimit && s.uploadFits(g, access.Largest, access.Total)
}
