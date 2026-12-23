package state

import (
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) CanUploadAttachments(account snowflake.ID, session string, channel snowflake.ID, audience GameInviteAudience, kind string, largest int, total int64) bool {
	if account == 0 || session == "" || channel == 0 || largest <= 0 || total < int64(largest) {
		return false
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	ch, ok := s.channels[channel]
	if !ok || account != s.me.ID || session != s.extra.str("session_id") || ch.Type != audience.Type || ch.GuildID != audience.GuildID ||
		!slices.Equal(ch.RecipientIDs, audience.RecipientIDs) || ch.ScheduledForDeletion() || ch.Archived() || ch.Flags&types.ChannelFlagUnlisted != 0 {
		return false
	}

	required := types.PermSendMessages | types.PermAttachFiles
	switch kind {
	case "message", "command":
	case "voice":
		required |= types.PermSendVoiceMessages
	case "forum":
		const moderatorReport = 1 << 19
		if ch.Type != types.ChannelGuildForum && ch.Type != types.ChannelGuildMedia ||
			ch.Flags&(moderatorReport|types.ChannelFlagGameInvites) != 0 || s.isGuest(ch.GuildID) {
			return false
		}
	default:
		return false
	}

	switch ch.Type {
	case types.ChannelDM, types.ChannelGroupDM:
		return s.uploadRecipients(&ch) && s.uploadFits(nil, largest, total)
	case types.ChannelGuildForum, types.ChannelGuildMedia:
		if kind != "forum" {
			return false
		}
	case types.ChannelGuildText, types.ChannelGuildAnnouncement, types.ChannelGuildVoice, types.ChannelGuildStageVoice:
	case types.ChannelAnnouncementThread, types.ChannelPublicThread, types.ChannelPrivateThread:
		required |= types.PermSendMessagesInThreads
		if kind == "command" && ch.ParentID != nil && s.channels[*ch.ParentID].Type == types.ChannelGuildMedia {
			return false
		}
	default:
		return false
	}
	if ch.GuildID == 0 || len(ch.RecipientIDs) != 0 {
		return false
	}
	perms := s.channelPerms(channel, account)
	if !perms.Has(required) || !s.accountCanView(&ch, perms) {
		return false
	}
	g := s.uploadGuild(&ch)
	return g != nil && s.uploadFits(g, largest, total)
}

func (s *State) uploadRecipients(ch *types.Channel) bool {
	if ch.GuildID != 0 || ch.ParentID != nil || ch.IsMessageRequest || ch.IsSpam || ch.Flags&types.ChannelFlagIsSpam != 0 ||
		len(ch.RecipientIDs) == 0 || ch.Type == types.ChannelDM && len(ch.RecipientIDs) != 1 {
		return false
	}
	for i, id := range ch.RecipientIDs {
		peer, known := s.users[id]
		rel := s.relationships[id]
		if !known || id == 0 || id == s.me.ID || peer.System || rel.Type == types.RelationshipBlocked || rel.IsSpamRequest || slices.Contains(ch.RecipientIDs[:i], id) {
			return false
		}
	}
	return true
}

func (s *State) uploadGuild(ch *types.Channel) *guildState {
	g := s.guilds[ch.GuildID]
	if _, member := g.members[s.me.ID]; !member || s.lurking(g) || s.participationDenied(g) || ch.Flags&types.ChannelFlagUnlisted != 0 ||
		ch.IsThread() && ch.ParentID != nil && s.channels[*ch.ParentID].Flags&types.ChannelFlagUnlisted != 0 {
		return nil
	}
	return g
}

func (s *State) uploadFits(g *guildState, largest int, total int64) bool {
	limit := 500 << 20
	if s.nitroUploads {
		limit = 1 << 30
	}
	if total > int64(limit) || total < 0 || largest < 0 {
		return false
	}
	switch {
	case s.me.PremiumType == 2:
		return largest <= limit
	case s.me.PremiumType == 3 && s.eclairUploads || g != nil && (g.guild.PremiumTier >= 3 || g.guild.HasFeature("MAX_FILE_SIZE_100_MB")):
		return largest <= 100<<20
	case s.me.PremiumType == 1 || s.me.PremiumType == 3 || g != nil && (g.guild.PremiumTier == 2 || g.guild.HasFeature("MAX_FILE_SIZE_50_MB")):
		return largest <= 50<<20
	default:
		return largest <= 20<<20
	}
}
