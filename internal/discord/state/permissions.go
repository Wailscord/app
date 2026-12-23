package state

import (
	"encoding/json"
	"slices"
	"strconv"
	"strings"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) Permissions(guildID, channelID, userID snowflake.ID) types.Permissions {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if channelID != 0 {
		return s.channelPerms(channelID, userID)
	}
	g := s.guilds[guildID]
	if g == nil {
		return 0
	}
	return s.basePerms(g, userID, nil)
}

func (s *State) channelPerms(channelID, userID snowflake.ID) types.Permissions {
	ch, ok := s.channels[channelID]
	if !ok || ch.ScheduledForDeletion() {
		return 0
	}
	if ch.IsThread() {
		if ch.ParentID == nil {
			return 0
		}
		parent, ok := s.channels[*ch.ParentID]
		if !ok || parent.GuildID != ch.GuildID || parent.IsThread() || parent.ScheduledForDeletion() {
			return 0
		}
		joined := userID == s.me.ID && ch.Member != nil
		return threadPerms(ch, s.channelPerms(parent.ID, userID), joined, s.isGuest(ch.GuildID))
	}
	g := s.guilds[ch.GuildID]
	if g == nil {
		return 0
	}
	return s.basePerms(g, userID, ch.PermissionOverwrites)
}

func (s *State) basePerms(g *guildState, userID snowflake.ID, overwrites []types.Overwrite) types.Permissions {
	if g.guild.OwnerID == userID {
		return s.mfaFilter(types.PermAll, g, userID)
	}
	member, hasMember := g.members[userID]
	perms := g.roles[g.guild.ID].Permissions
	if hasMember {
		for _, rid := range member.Roles {
			if r, ok := g.roles[rid]; ok {
				perms |= r.Permissions
			}
		}
	}
	if perms.Has(types.PermAdministrator) {
		perms = types.PermAll
	} else {
		var mp *types.Member
		if hasMember {
			mp = &member
		}
		perms = s.applyOverwrites(g, userID, mp, perms, overwrites)
	}
	if s.lurking(g) || (hasMember && member.Pending) {
		perms &= types.PermLurkerMask
	}
	if s.isGuest(g.guild.ID) {
		perms &= types.PermGuestMask
	}
	return s.mfaFilter(perms, g, userID)
}

func (s *State) applyOverwrites(g *guildState, userID snowflake.ID, m *types.Member, perms types.Permissions, ows []types.Overwrite) types.Permissions {
	find := func(id snowflake.ID) (types.Overwrite, bool) {
		for _, o := range ows {
			if o.ID == id {
				return o, true
			}
		}
		return types.Overwrite{}, false
	}
	if o, ok := find(g.guild.ID); ok {
		perms &^= o.Deny
		if _, known := g.roles[g.guild.ID]; known {
			perms |= o.Allow
		}
	}
	if m == nil {
		if o, ok := find(userID); ok {
			perms &^= o.Deny
		}
		return perms
	}
	var allow, deny types.Permissions
	for _, rid := range m.Roles {
		if o, ok := find(rid); ok {
			deny |= o.Deny
			if _, known := g.roles[rid]; known {
				allow |= o.Allow
			}
		}
	}
	perms = perms&^deny | allow
	if o, ok := find(userID); ok {
		perms = perms&^o.Deny | o.Allow
	}
	if !perms.Has(types.PermAdministrator) {
		if m.Quarantined() {
			perms &= types.PermQuarantineMask
		}
		if m.TimedOut(s.now()) {
			perms &= types.PermTimeoutMask
		}
	}
	return perms
}

func (s *State) mfaFilter(perms types.Permissions, g *guildState, userID snowflake.ID) types.Permissions {
	if g.guild.MFALevel == types.MFALevelElevated && userID == s.me.ID && !s.me.MFAEnabled {
		perms &^= types.PermElevated
	}
	return perms
}

func threadPerms(ch types.Channel, parent types.Permissions, joined, guest bool) types.Permissions {
	if ch.Type == types.ChannelMediaThread {
		if !parent.Has(types.PermViewChannel) {
			return 0
		}
		return types.PermReadMessageHistory | types.PermViewChannel
	}
	if ch.Type == types.ChannelPrivateThread && !joined && !guest && !parent.Has(types.PermManageThreads) {
		return 0
	}
	if !parent.Has(types.PermSendMessagesInThreads) {
		return parent &^ types.PermSendMessages
	}
	if ch.Locked() && !parent.Has(types.PermManageThreads) {
		return parent &^ types.PermSendMessages
	}
	return parent | types.PermSendMessages
}

func (s *State) lurking(g *guildState) bool {
	v, ok := g.extra["joined_at"]
	return ok && isNull(v) && !s.isGuest(g.guild.ID)
}

func (s *State) isGuest(guildID snowflake.ID) bool {
	g := s.guilds[guildID]
	if g == nil {
		return false
	}
	m, ok := g.members[s.me.ID]
	return ok && m.Flags&types.MemberFlagIsGuest != 0
}

func (s *State) participationDenied(g *guildState) bool {
	me := &s.me
	member := g.members[me.ID]
	if member.Pending {
		return true
	}
	guild := &g.guild
	if guild.OwnerID == me.ID || member.Flags&types.MemberFlagBypassesVerification != 0 {
		return false
	}
	if required := guild.VerificationRoleID; required != nil && !slices.Contains(member.Roles, *required) {
		return true
	}
	level := guild.VerificationLevel
	if level == 0 || me.Phone != nil {
		return false
	}
	if guild.VerificationRoleID == nil && len(member.Roles) != 0 {
		onboarded := guild.HasFeature("GUILD_ONBOARDING_EVER_ENABLED") && member.JoinedAt != nil &&
			!member.JoinedAt.Before(time.Date(2022, time.December, 2, 0, 0, 0, 0, time.Local))
		if !onboarded {
			for _, id := range member.Roles {
				if role, ok := g.roles[id]; ok && !role.Managed {
					return false
				}
			}
		}
	}
	if me.Email == nil {
		return true
	}
	if (me.Flags|me.PublicFlags)&1 != 0 {
		return false
	}
	if level >= 4 || !me.Verified {
		return true
	}
	if level < 2 {
		return false
	}
	now := time.Now()
	if now.Before(me.ID.Timestamp().Add(5 * time.Minute)) {
		return true
	}
	joined := guild.JoinedAt
	if joined == nil {
		joined = member.JoinedAt
	}
	return level >= 3 && joined != nil && now.Before(joined.Add(10*time.Minute))
}

func (s *State) CanView(channelID, userID snowflake.ID) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ch, ok := s.channels[channelID]
	if !ok {
		return false
	}
	if ch.IsPrivate() {
		return userID == s.me.ID || slices.Contains(ch.RecipientIDs, userID)
	}
	return s.channelPerms(channelID, userID).Has(types.PermViewChannel)
}

type ChannelScope struct {
	GuildID, ParentID   snowflake.ID
	AccountID, StageID  snowflake.ID
	ApplicationID       snowflake.ID
	Type                int
	Name                string
	Public              bool
	BotDM, SystemDM     bool
	PendingRequest      bool
	ViewDenied          bool
	HistoryDenied       bool
	ParticipationDenied bool
	DownloadsHidden     bool
	Recipients          []snowflake.ID
}

func (s *State) ChannelScope(id snowflake.ID) (ChannelScope, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ch, ok := s.channels[id]
	if !ok {
		return ChannelScope{}, false
	}
	scope := ChannelScope{Type: ch.Type, GuildID: ch.GuildID, AccountID: s.me.ID}
	scope.DownloadsHidden = s.channelDownloadsHidden(&ch)
	if ch.ParentID != nil {
		scope.ParentID = *ch.ParentID
	}
	if ch.Name != nil {
		scope.Name = *ch.Name
	}
	if ch.IsPrivate() {
		scope.Recipients = slices.Clone(ch.RecipientIDs)
		scope.BotDM, scope.SystemDM = s.dmIdentity(&ch)
		scope.PendingRequest = ch.Type == types.ChannelDM && (ch.IsMessageRequest || ch.IsSpam || ch.Flags&types.ChannelFlagIsSpam != 0)
		scope.HistoryDenied = s.restrictedRequest(id)
	} else {
		if types.SupportsChannelApp(ch.Type) && ch.ApplicationID != nil {
			scope.ApplicationID = *ch.ApplicationID
		}
		scope.Public = s.isPublic(id)
		perms := s.channelPerms(id, s.me.ID)
		scope.ViewDenied = !s.accountCanView(&ch, perms)
		if !scope.ViewDenied && ch.Type == types.ChannelGuildStageVoice {
			scope.StageID = s.guilds[ch.GuildID].stageInstances[id].id
		}
		scope.HistoryDenied = !scope.ViewDenied && ch.Type != types.ChannelGuildCategory && !s.historyAllowed(ch, perms)
		scope.ParticipationDenied = !scope.ViewDenied && s.participationDenied(s.guilds[ch.GuildID])
	}
	return scope, true
}

func (s *State) restrictedRequest(id snowflake.ID) bool {
	if !s.requestPreviewGate || s.me.AgeVerificationStatus == 3 || s.me.AgeVerificationStatus == 4 {
		return false
	}
	ch := s.channels[id]
	return ch.Type == types.ChannelDM && ch.IsMessageRequest && !ch.IsSpam && ch.Flags&types.ChannelFlagIsSpam == 0
}

func (s *State) historyAllowed(ch types.Channel, perms types.Permissions) bool {
	if ch.Type == types.ChannelMediaThread && ch.ParentID != nil {
		perms = s.channelPerms(*ch.ParentID, s.me.ID)
	}
	return perms.Has(types.PermReadMessageHistory)
}

func (s *State) messageAccess(id snowflake.ID) (view, history bool) {
	ch, ok := s.channels[id]
	if !ok || s.me.ID == 0 || ch.Type == types.ChannelGuildCategory {
		return false, false
	}
	if ch.IsPrivate() {
		return true, true
	}
	perms := s.channelPerms(id, s.me.ID)
	view = s.accountCanView(&ch, perms)
	return view, view && s.historyAllowed(ch, perms)
}

func (s *State) canReadHistory(id snowflake.ID) bool {
	_, history := s.messageAccess(id)
	return history
}

func (s *State) CanNotify(accountID, channelID snowflake.ID, requireHistory bool) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if accountID.IsZero() || accountID != s.me.ID {
		return false
	}
	ch, ok := s.channels[channelID]
	if !ok || ch.Type == types.ChannelGuildCategory {
		return false
	}
	if ch.IsPrivate() {
		return ch.Type != types.ChannelDM || (!ch.IsMessageRequest && !ch.IsSpam && ch.Flags&types.ChannelFlagIsSpam == 0)
	}
	perms := s.channelPerms(channelID, accountID)
	return s.accountCanView(&ch, perms) && (!requireHistory || s.historyAllowed(ch, perms))
}

func (s *State) CanNotifyRelationship(accountID, userID snowflake.ID, friend bool) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if accountID.IsZero() || accountID != s.me.ID {
		return false
	}
	r, ok := s.relationships[userID]
	if friend {
		return ok && r.Type == types.RelationshipFriend
	}
	return ok && r.Type == types.RelationshipPendingIncoming && !r.UserIgnored
}

func (s *State) canNotifyVoice(guildID, channelID snowflake.ID, channelType int) bool {
	ch := s.channels[channelID]
	if channelID == 0 || ch.GuildID != guildID || ch.Type != channelType {
		return false
	}
	perms := s.channelPerms(channelID, s.me.ID)
	return perms.Has(types.PermConnect) && s.accountCanView(&ch, perms)
}

func (s *State) CanNotifyStage(accountID, guildID, channelID, stageID snowflake.ID, invite bool) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guildID]
	if accountID != s.me.ID || guildID == 0 || g == nil || stageID == 0 || g.stageInstances[channelID].id != stageID ||
		!s.canNotifyVoice(guildID, channelID, types.ChannelGuildStageVoice) {
		return false
	}
	if !invite {
		return true
	}
	v := g.voice[accountID]
	return v.ChannelID != nil && *v.ChannelID == channelID && !v.Suppress && v.RequestToSpeakTimestamp != nil &&
		v.SessionID != "" && v.SessionID == s.extra.str("session_id")
}

func (s *State) CanNotifyEvent(accountID, guildID, channelID, eventID snowflake.ID) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if accountID != s.me.ID || guildID == 0 {
		return false
	}
	raw := s.scheduledEvent(guildID, eventID)
	var event struct {
		Status     int           `json:"status"`
		EntityType int           `json:"entity_type"`
		ChannelID  *snowflake.ID `json:"channel_id"`
	}
	if raw == nil || json.Unmarshal(raw, &event) != nil || event.Status != 2 {
		return false
	}
	if event.EntityType == 3 {
		return channelID == 0 && event.ChannelID == nil
	}
	if event.ChannelID == nil || *event.ChannelID != channelID {
		return false
	}
	switch event.EntityType {
	case 1:
		return s.canNotifyVoice(guildID, channelID, types.ChannelGuildStageVoice)
	case 2:
		return s.canNotifyVoice(guildID, channelID, types.ChannelGuildVoice)
	default:
		return false
	}
}

func (s *State) CanViewGuild(id snowflake.ID) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.accountCanViewGuild(s.guilds[id])
}

func (s *State) accountCanViewGuild(g *guildState) bool {
	return g != nil && !g.guild.Unavailable && !g.guild.GeoRestricted && s.me.ID != 0 &&
		(!g.guild.AgeRestricted() || s.me.NSFWAllowed != nil && *s.me.NSFWAllowed)
}

func (s *State) accountCanView(ch *types.Channel, perms types.Permissions) bool {
	if !perms.Has(types.PermViewChannel) || !s.accountCanViewGuild(s.guilds[ch.GuildID]) {
		return false
	}
	if s.me.NSFWAllowed != nil && *s.me.NSFWAllowed {
		return true
	}
	if ch.IsThread() && ch.ParentID != nil {
		if parent := s.channels[*ch.ParentID]; parent.AgeRestricted() {
			return false
		}
	}
	return !ch.AgeRestricted()
}

func (s *State) IsPublic(channelID snowflake.ID) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.isPublic(channelID)
}

func (s *State) isPublic(channelID snowflake.ID) bool {
	ch, ok := s.resolveListChannel(channelID)
	if !ok {
		return false
	}
	g := s.guilds[ch.GuildID]
	if g == nil {
		return false
	}
	everyone, ok := g.roles[g.guild.ID]
	if !ok {
		return false
	}
	perms := everyone.Permissions
	if o, ok := ch.Overwrite(g.guild.ID); ok {
		perms = perms&^o.Deny | o.Allow
	}
	return perms.Has(types.PermViewChannel)
}

func (s *State) resolveListChannel(channelID snowflake.ID) (types.Channel, bool) {
	ch, ok := s.channels[channelID]
	if !ok || ch.IsPrivate() || ch.Type == types.ChannelPrivateThread {
		return types.Channel{}, false
	}
	if ch.IsThread() {
		if ch.ParentID == nil {
			return types.Channel{}, false
		}
		ch, ok = s.channels[*ch.ParentID]
	}
	return ch, ok
}

func (s *State) IsBotDM(channelID snowflake.ID) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ch := s.channels[channelID]
	bot, _ := s.dmIdentity(&ch)
	return bot
}

func (s *State) dmIdentity(ch *types.Channel) (bot, system bool) {
	if ch.Type != types.ChannelDM {
		return false, false
	}
	var recipient snowflake.ID
	for _, id := range ch.RecipientIDs {
		if id == s.me.ID {
			continue
		}
		if id.IsZero() || !recipient.IsZero() {
			return false, false
		}
		recipient = id
	}
	if recipient.IsZero() {
		return false, false
	}
	peer := s.users[recipient]
	return peer.Bot && !peer.System && ch.Flags&types.ChannelFlagJoinRequestInterview == 0, peer.System
}

func (s *State) MemberListID(channelID snowflake.ID) string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ch, ok := s.channels[channelID]
	if !ok {
		return "everyone"
	}
	if ch.MemberListID != "" {
		return ch.MemberListID
	}
	if s.everyoneListVisible(ch) {
		return "everyone"
	}
	var parts []string
	for _, o := range ch.PermissionOverwrites {
		switch {
		case o.Allow.Has(types.PermViewChannel):
			parts = append(parts, "allow:"+o.ID.String())
		case o.Deny.Has(types.PermViewChannel):
			parts = append(parts, "deny:"+o.ID.String())
		}
	}
	slices.Sort(parts)
	return strconv.FormatUint(uint64(murmur3([]byte(strings.Join(parts, ",")))), 10)
}

func (s *State) everyoneListVisible(ch types.Channel) bool {
	if ch.Type == types.ChannelPrivateThread {
		return false
	}
	if ch.IsThread() {
		if ch.ParentID == nil {
			return false
		}
		var ok bool
		if ch, ok = s.channels[*ch.ParentID]; !ok {
			return false
		}
	}
	g := s.guilds[ch.GuildID]
	if g == nil {
		return false
	}
	everyone, ok := g.roles[g.guild.ID]
	if !ok || !everyone.Permissions.Has(types.PermViewChannel) {
		return false
	}
	for _, o := range ch.PermissionOverwrites {
		if o.Deny.Has(types.PermViewChannel) {
			return false
		}
	}
	return true
}

func murmur3(data []byte) uint32 {
	const c1, c2 = 0xcc9e2d51, 0x1b873593
	var h uint32
	n := len(data) / 4 * 4
	for i := 0; i < n; i += 4 {
		k := uint32(data[i]) | uint32(data[i+1])<<8 | uint32(data[i+2])<<16 | uint32(data[i+3])<<24
		k *= c1
		k = k<<15 | k>>17
		k *= c2
		h ^= k
		h = h<<13 | h>>19
		h = h*5 + 0xe6546b64
	}
	var k uint32
	switch len(data) - n {
	case 3:
		k ^= uint32(data[n+2]) << 16
		fallthrough
	case 2:
		k ^= uint32(data[n+1]) << 8
		fallthrough
	case 1:
		k ^= uint32(data[n])
		k *= c1
		k = k<<15 | k>>17
		k *= c2
		h ^= k
	}
	h ^= uint32(len(data))
	h ^= h >> 16
	h *= 0x85ebca6b
	h ^= h >> 13
	h *= 0xc2b2ae35
	h ^= h >> 16
	return h
}
