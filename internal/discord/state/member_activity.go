package state

import (
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) CanReplyToActivity(account, author, source, destination snowflake.ID, opened *types.Channel) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	rel := s.relationships[author]
	if source == 0 {
		return account != 0 && account == s.me.ID && author != 0 && account != author && destination != 0 &&
			rel.Type == types.RelationshipFriend && !rel.UserIgnored && !rel.IsSpamRequest && s.activityDM(destination, author, opened)
	}
	ch := s.channels[source]
	g := s.guilds[ch.GuildID]
	if account == 0 || account != s.me.ID || author == 0 || account == author || destination == 0 ||
		g == nil || ch.Type == types.ChannelGuildForum || ch.Type == types.ChannelGuildMedia || ch.Type == types.ChannelGuildCategory ||
		rel.Type == types.RelationshipBlocked || rel.UserIgnored || rel.IsSpamRequest {
		return false
	}
	if !g.guild.HasFeature("ACTIVITY_FEED_ENABLED_BY_USER") && (g.guild.HasFeature("ACTIVITY_FEED_DISABLED_BY_USER") || g.guild.MemberCount >= 10000) {
		return false
	}
	perms := s.channelPerms(source, account)
	me, joined := g.members[account]
	_, present := g.members[author]
	if !joined || me.Pending || !present || !s.accountCanView(&ch, perms) || !s.channelPerms(source, author).Has(types.PermViewChannel) {
		return false
	}
	if source == destination {
		return (ch.Type == types.ChannelGuildText || ch.Type == types.ChannelGuildAnnouncement) && perms.Has(types.PermSendMessages)
	}
	return s.activityDM(destination, author, opened)
}

func (s *State) activityDM(id, author snowflake.ID, opened *types.Channel) bool {
	if dm, cached := s.channels[id]; cached {
		return s.gameDM(&dm, author)
	}
	return opened != nil && opened.ID == id && s.gameDM(opened, author)
}
