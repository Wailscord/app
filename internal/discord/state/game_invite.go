package state

import (
	"encoding/json"
	"slices"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type GameInviteAudience struct {
	Type         int            `json:"type"`
	GuildID      snowflake.ID   `json:"guildId,omitempty"`
	RecipientIDs []snowflake.ID `json:"recipientIds,omitempty"`
}

type GameInviteRequest struct {
	ChannelID         snowflake.ID        `json:"channelId"`
	MessageID         snowflake.ID        `json:"messageId,omitempty"`
	Audience          *GameInviteAudience `json:"audience,omitempty"`
	ApplicationID     snowflake.ID        `json:"applicationId"`
	PartyID           string              `json:"partyId"`
	ActivitySessionID string              `json:"activitySessionId"`
}

type GameJoinTarget struct {
	UserID            snowflake.ID `json:"userId"`
	ApplicationID     snowflake.ID `json:"applicationId"`
	PartyID           string       `json:"partyId"`
	ActivitySessionID string       `json:"activitySessionId"`
	Embedded          bool         `json:"embedded,omitempty"`
	Remote            bool         `json:"remote,omitempty"`
}

func (s *State) CanAskToJoin(account snowflake.ID, session string, target GameJoinTarget, dm *types.Channel) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	a := s.gameHost(account, session, target)
	if a == nil || target.Embedded || s.directGameAccess(a, account, session, target.UserID) {
		return false
	}
	if dm != nil {
		if dm.ID == 0 || !s.gameDM(dm, target.UserID) {
			return false
		}
		if cached, ok := s.channels[dm.ID]; ok && !s.gameDM(&cached, target.UserID) {
			return false
		}
	}
	return true
}

func (s *State) gameHost(account snowflake.ID, session string, target GameJoinTarget) *types.Activity {
	var current string
	peer, known := s.users[target.UserID]
	rel := s.relationships[target.UserID]
	if account == 0 || s.me.ID != account || session == "" || json.Unmarshal(s.extra["session_id"], &current) != nil || current != session ||
		!known || target.UserID == account || target.UserID == 0 || peer.Bot || peer.System || target.ApplicationID == 0 || target.ActivitySessionID == "" ||
		rel.Type == types.RelationshipBlocked || rel.UserIgnored || rel.IsSpamRequest {
		return nil
	}
	presence, ok := s.latestPresence(target.UserID)
	if !ok || !visiblePresenceStatus(presence.p.Status) {
		return nil
	}
	const join, embedded, remoteJoin = 2, 256, 1024
	for i := range presence.p.Activities {
		a := &presence.p.Activities[i]
		if a.ApplicationID == nil || *a.ApplicationID != target.ApplicationID || a.Type != types.ActivityPlaying || a.SessionID != target.ActivitySessionID {
			continue
		}
		if target.Embedded && a.Flags&embedded == 0 ||
			target.Remote && a.Flags&remoteJoin == 0 ||
			!target.Embedded && (a.Flags&(join|embedded) != join || !target.Remote && !desktopGamePlatform(a.Platform, a.SupportedPlatforms)) ||
			a.Party == nil && target.PartyID != "" || a.Party != nil && a.Party.ID != target.PartyID {
			return nil
		}
		if target.PartyID != "" {
			if own := activeGame(s.extra["sessions"], target.ApplicationID); own != nil && own.Party.ID == target.PartyID {
				return nil
			}
		}
		return a
	}
	return nil
}

func desktopGamePlatform(platform string, supported []string) bool {
	return platform == "" || platform == "desktop" || platform != "embedded" && slices.Contains(supported, "desktop")
}

func (s *State) directGameAccess(a *types.Activity, account snowflake.ID, session string, host snowflake.ID) bool {
	const friendJoin, voiceJoin = 64, 128
	return a.Party != nil && partyHasRoom(a.Party.Size) && (a.Flags&friendJoin != 0 && s.relationships[host].Type == types.RelationshipFriend ||
		a.Flags&voiceJoin != 0 && s.sharedGameVoice(account, host, session))
}

func (s *State) sharedGameVoice(account, host snowflake.ID, session string) bool {
	shared := func(me, peer types.VoiceState) bool {
		return me.SessionID == session && me.ChannelID != nil && peer.ChannelID != nil && *me.ChannelID == *peer.ChannelID
	}
	if shared(s.callVoice[account], s.callVoice[host]) {
		return true
	}
	for _, g := range s.guilds {
		if shared(g.voice[account], g.voice[host]) {
			return !g.guild.HasFeature("COMMUNITY") && g.guild.MemberCount > 0 && g.guild.MemberCount < 100
		}
	}
	return false
}

func (s *State) gameDM(dm *types.Channel, user snowflake.ID) bool {
	if dm.Type != types.ChannelDM || dm.GuildID != 0 || dm.ParentID != nil || dm.ScheduledForDeletion() ||
		len(dm.Recipients) != 0 && (len(dm.Recipients) != 1 || dm.Recipients[0].ID != user || dm.Recipients[0].Bot || dm.Recipients[0].System) {
		return false
	}
	if len(dm.RecipientIDs) == 0 && len(dm.Recipients) == 1 {
		copy := *dm
		copy.RecipientIDs = []snowflake.ID{user}
		dm = &copy
	}
	return len(dm.RecipientIDs) == 1 && dm.RecipientIDs[0] == user && s.activityRecipients(dm, 0)
}

func (s *State) CanInviteActivityFriend(r ActivityRoom, friend snowflake.ID, group []snowflake.ID, dm *types.Channel) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var session string
	peer := s.users[friend]
	rel := s.relationships[friend]
	if r.AppChannel || r.VoiceApp || r.Account == 0 || r.Account != s.me.ID || r.Channel == 0 || r.Application == 0 ||
		r.SessionID == "" || json.Unmarshal(s.extra["session_id"], &session) != nil || session != r.SessionID ||
		friend == 0 || friend == r.Account || peer.ID != friend || peer.Bot || peer.System || rel.Type != types.RelationshipFriend ||
		rel.UserID != 0 && rel.UserID != friend || rel.UserIgnored || rel.IsSpamRequest {
		return false
	}
	if r.Guild != 0 {
		if !s.roomPermissions(r).Has(types.PermCreateInstantInvite) {
			return false
		}
	} else {
		ch := s.channels[r.Channel]
		if ch.Type != types.ChannelGroupDM || ch.GuildID != 0 || ch.ParentID != nil || ch.Managed || activityGated(&ch) ||
			!slices.Equal(group, ch.RecipientIDs) || !s.activityRecipients(&ch, 0) {
			return false
		}
	}
	if dm == nil {
		return true
	}
	cached, exists := s.channels[dm.ID]
	return dm.ID != 0 && dm.ID != r.Channel && s.gameDM(dm, friend) && (!exists || s.gameDM(&cached, friend))
}

func (s *State) GameInviteSession(account snowflake.ID, session string, req GameInviteRequest, now time.Time) (string, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var gateway string
	if account == 0 || s.me.ID != account || session == "" || json.Unmarshal(s.extra["session_id"], &gateway) != nil || gateway != session ||
		req.ApplicationID == 0 || req.PartyID == "" || req.ChannelID == 0 {
		return "", false
	}
	if req.Audience != nil {
		ch := s.channels[req.ChannelID]
		if req.MessageID != 0 || s.me.Bot || s.me.System || !s.gameInviteChannel(account, &ch, req.Audience, types.PermSendMessages) ||
			!s.activityPartyVisible(req.ApplicationID) {
			return "", false
		}
		if ch.IsPrivate() && !s.privateInviteAudience(&ch, req.PartyID, func(a *types.Activity) bool {
			return a.Type == types.ActivityPlaying && a.ApplicationID != nil && *a.ApplicationID == req.ApplicationID
		}) {
			return "", false
		}
	} else if req.MessageID == 0 || !now.Before(types.GameInviteExpiry(req.MessageID)) || !s.gameMessage(account, 0, req, 5) {
		return "", false
	}
	return visiblePartySession(s.extra["sessions"], gateway, req)
}

func (s *State) GameForumInviteSession(account snowflake.ID, session string, guild, game snowflake.ID, req GameInviteRequest, tags []snowflake.ID) (string, bool) {
	if account == 0 || session == "" || guild == 0 || game == 0 || req.ChannelID == 0 || req.ApplicationID == 0 ||
		req.PartyID == "" || req.Audience != nil || req.MessageID != 0 || !s.ActivityPartyVisible(req.ApplicationID) {
		return "", false
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	var gateway string
	ch := s.channels[req.ChannelID]
	g := s.guilds[guild]
	if s.me.ID != account || json.Unmarshal(s.extra["session_id"], &gateway) != nil || gateway != session ||
		ch.Type != types.ChannelGuildForum || ch.GuildID != guild || ch.Flags&types.ChannelFlagGameInvites == 0 ||
		g == nil || s.lurking(g) || s.isGuest(guild) || s.participationDenied(g) {
		return "", false
	}
	perms := s.channelPerms(ch.ID, account)
	if _, member := g.members[account]; !member || !s.accountCanView(&ch, perms) || !perms.Has(types.PermSendMessages) {
		return "", false
	}
	var forum struct {
		GameID snowflake.ID `json:"game_id"`
	}
	if json.Unmarshal(ch.Raw, &forum) != nil || forum.GameID != game ||
		len(tags) > 5 || len(tags) == 0 && ch.Flags&types.ChannelFlagRequireTag != 0 {
		return "", false
	}
	for i, id := range tags {
		index := slices.IndexFunc(ch.AvailableTags, func(tag types.ForumTag) bool { return tag.ID == id })
		if id == 0 || slices.Contains(tags[:i], id) || index < 0 || ch.AvailableTags[index].Moderated && !perms.Has(types.PermManageThreads) {
			return "", false
		}
	}
	return visiblePartySession(s.extra["sessions"], gateway, req)
}

func (s *State) ActivityPartyVisible(application snowflake.ID) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.activityPartyVisible(application)
}

func (s *State) activityPartyVisible(application snowflake.ID) bool {
	if !s.settings.GetStatus().GetShowCurrentGame().GetValue() || !s.statusSettingVisible() {
		return false
	}
	private, _ := s.playingStatusPrivate(application, "")
	return !private
}

func (s *State) statusSettingVisible() bool {
	status := s.settings.GetStatus()
	if end := status.GetStatusExpiresAtMs(); end != 0 && int64(end) <= s.now().UnixMilli() {
		return true
	}
	value := status.GetStatus().GetValue()
	return value == "" || visiblePresenceStatus(value)
}

func visiblePresenceStatus(status string) bool {
	return status == types.StatusOnline || status == types.StatusIdle || status == types.StatusDND
}

func (s *State) CanInviteFromFrame(account snowflake.ID, session string, application snowflake.ID, party string, channel snowflake.ID, audience GameInviteAudience) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if application == 0 || party == "" || !s.frameAudience(account, session, channel, &audience, types.PermSendMessages) {
		return false
	}
	activity := activeGame(s.extra["sessions"], application)
	return activity != nil && activity.owner == session && activity.Type == types.ActivityPlaying && activity.Platform == "embedded" &&
		(activity.SessionID == nil || *activity.SessionID == session) && activity.Party.ID == party &&
		(activity.Party.Size == nil || partyHasRoom(activity.Party.Size))
}

func (s *State) CanShareActivity(account snowflake.ID, session string, channel snowflake.ID, audience GameInviteAudience, image bool) bool {
	switch audience.Type {
	case types.ChannelDM, types.ChannelGroupDM, types.ChannelGuildText, types.ChannelGuildVoice:
	case types.ChannelGuildAnnouncement, types.ChannelGuildStageVoice, types.ChannelAnnouncementThread, types.ChannelPublicThread, types.ChannelPrivateThread:
		if !image {
			return false
		}
	default:
		return false
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	required := types.PermSendMessages
	if image {
		required |= types.PermAttachFiles
	}
	return s.frameAudience(account, session, channel, &audience, required)
}

func (s *State) frameAudience(account snowflake.ID, session string, channel snowflake.ID, audience *GameInviteAudience, required types.Permissions) bool {
	var gateway string
	ch := s.channels[channel]
	return account != 0 && s.me.ID == account && session != "" && json.Unmarshal(s.extra["session_id"], &gateway) == nil &&
		gateway == session && channel != 0 && s.gameInviteChannel(account, &ch, audience, required)
}

func (s *State) gameInviteChannel(account snowflake.ID, ch *types.Channel, audience *GameInviteAudience, required types.Permissions) bool {
	if ch.ID == 0 || ch.Type != audience.Type || ch.GuildID != audience.GuildID || ch.ScheduledForDeletion() ||
		!slices.Equal(ch.RecipientIDs, audience.RecipientIDs) {
		return false
	}
	if ch.IsPrivate() {
		return ch.GuildID == 0 && ch.ParentID == nil && s.activityRecipients(ch, 0)
	}
	switch ch.Type {
	case types.ChannelGuildText, types.ChannelGuildAnnouncement, types.ChannelGuildVoice, types.ChannelGuildStageVoice, types.ChannelGuildSpace:
	default:
		if !ch.IsThread() {
			return false
		}
	}
	perms := s.channelPerms(ch.ID, account)
	return ch.GuildID != 0 && s.accountCanView(ch, perms) && perms.Has(required)
}

func (s *State) privateInviteAudience(ch *types.Channel, party string, matches func(*types.Activity) bool) bool {
	if ch.Managed {
		return false
	}
	for i, id := range ch.RecipientIDs {
		rel := s.relationships[id]
		if s.users[id].Bot || rel.StrangerRequest || rel.Type == types.RelationshipPendingIncoming || rel.Type == types.RelationshipPendingOutgoing ||
			rel.UserID != 0 && rel.UserID != id || slices.Contains(ch.RecipientIDs[:i], id) {
			return false
		}
	}
	if ch.Type == types.ChannelDM {
		peer, ok := s.latestPresence(ch.RecipientIDs[0])
		if ok && visiblePresenceStatus(peer.p.Status) {
			for i := range peer.p.Activities {
				a := &peer.p.Activities[i]
				if a.Party != nil && a.Party.ID == party && matches(a) {
					return false
				}
			}
		}
	}
	return true
}

func (s *State) gameMessage(account, host snowflake.ID, req GameInviteRequest, kind int) bool {
	cache := s.messages[req.ChannelID]
	if cache == nil {
		return false
	}
	msg := cache.byID[req.MessageID]
	const hidden = types.MessageFlagsLocalOnly | 1<<2 | 1<<15
	if msg.Author == nil || msg.Author.ID == 0 || msg.Author.ID == account || host != 0 && msg.Author.ID != host || msg.ChannelID != req.ChannelID ||
		msg.WebhookID != nil || msg.Flags&hidden != 0 || msg.ApplicationID != nil && *msg.ApplicationID != req.ApplicationID {
		return false
	}
	var app struct {
		ID snowflake.ID `json:"id"`
	}
	var request struct {
		Type    int     `json:"type"`
		PartyID *string `json:"party_id"`
	}
	if json.Unmarshal(msg.Application, &app) != nil || app.ID != req.ApplicationID || json.Unmarshal(msg.Activity, &request) != nil ||
		request.Type != kind || request.PartyID != nil && *request.PartyID != req.PartyID {
		return false
	}
	ch, ok := s.channels[req.ChannelID]
	rel := s.relationships[msg.Author.ID]
	if !ok || ch.ScheduledForDeletion() || msg.GuildID != 0 && msg.GuildID != ch.GuildID ||
		kind == 5 && (ch.Type == types.ChannelGuildForum || ch.Type == types.ChannelGuildMedia) ||
		rel.Type == types.RelationshipBlocked || rel.UserIgnored || rel.IsSpamRequest {
		return false
	}
	if ch.IsPrivate() {
		return ch.GuildID == 0 && slices.Contains(ch.RecipientIDs, msg.Author.ID) && s.activityRecipients(&ch, 0)
	}
	perms := s.channelPerms(ch.ID, account)
	return ch.Type != types.ChannelGuildCategory && s.accountCanView(&ch, perms) && s.historyAllowed(ch, perms) && (kind != 5 || perms.Has(types.PermSendMessages))
}

func (s *State) GameJoinAccess(account snowflake.ID, session string, target GameJoinTarget, channel, message snowflake.ID, now time.Time) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	a := s.gameHost(account, session, target)
	if a == nil || a.Party == nil || !partyHasRoom(a.Party.Size) {
		return false
	}
	if message == 0 {
		if channel != 0 {
			voice, ok := s.voiceScope(account, channel)
			if !ok || !voice.Joined || voice.SessionID != session {
				return false
			}
		}
		return s.directGameAccess(a, account, session, target.UserID)
	}
	return channel != 0 && now.Before(types.GameInviteExpiry(message)) && s.gameMessage(account, target.UserID,
		GameInviteRequest{ChannelID: channel, MessageID: message, ApplicationID: target.ApplicationID, PartyID: target.PartyID}, 1)
}

type sessionGame struct {
	owner              string
	visible            bool
	Type               int                 `json:"type"`
	ApplicationID      snowflake.ID        `json:"application_id"`
	SessionID          *string             `json:"session_id"`
	Flags              int                 `json:"flags"`
	Platform           string              `json:"platform"`
	SupportedPlatforms []string            `json:"supported_platforms"`
	Party              types.ActivityParty `json:"party"`
}

type selfSession[A any] struct {
	Active     bool   `json:"active"`
	ID         string `json:"session_id"`
	Status     string `json:"status"`
	Activities []A    `json:"activities"`
}

func activeSelfSession[A any](raw json.RawMessage) *selfSession[A] {
	var sessions []selfSession[A]
	if len(raw) == 0 || json.Unmarshal(raw, &sessions) != nil || len(sessions) == 0 {
		return nil
	}
	for i := range sessions {
		if sessions[i].Active {
			return &sessions[i]
		}
	}
	return &sessions[0]
}

func activeGame(raw json.RawMessage, app snowflake.ID) *sessionGame {
	session := activeSelfSession[sessionGame](raw)
	if session == nil {
		return nil
	}
	for i := range session.Activities {
		activity := &session.Activities[i]
		if activity.ApplicationID == app {
			if session.Active {
				activity.owner = session.ID
				activity.visible = visiblePresenceStatus(session.Status)
			}
			return activity
		}
	}
	return nil
}

func partyHasRoom(size []int) bool {
	return len(size) == 2 && size[0] >= 0 && (size[1] == 0 || size[0] < size[1])
}

func visiblePartySession(raw json.RawMessage, gateway string, req GameInviteRequest) (string, bool) {
	activity := activeGame(raw, req.ApplicationID)
	const join, embedded = 1 << 1, 1 << 8
	if activity == nil || activity.Type != types.ActivityPlaying || activity.Flags&(join|embedded) != join ||
		activity.Party.ID != req.PartyID || !partyHasRoom(activity.Party.Size) {
		return "", false
	}
	if req.Audience != nil && (!activity.visible || !desktopGamePlatform(activity.Platform, activity.SupportedPlatforms)) {
		return "", false
	}
	if activity.SessionID == nil && req.ActivitySessionID == "" {
		return gateway, true
	}
	if activity.SessionID != nil && *activity.SessionID != "" && *activity.SessionID == req.ActivitySessionID {
		return *activity.SessionID, true
	}
	return "", false
}
