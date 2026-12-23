package state

import (
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type VoiceAccess struct {
	GuildID             snowflake.ID
	StageID             snowflake.ID
	StageRevocations    uint64
	CameraRevocations   uint64
	CanSpeak, CanHear   bool
	CanPriority         bool
	CanVideo, SelfVideo bool
	CanShare            bool
	AllowVoiceRecording bool
	DrawingAssigned     bool
	DrawingInfra        bool
	ScreenPerks         ScreenPerks
	StreamGeneration    uint64
	Region              string
	RequiresPTT         bool
	Active, Incoming    bool
	CanRing             bool
	MessageID           snowflake.ID
	SessionID           string
	Joined              bool
}

type voiceOccupancy struct {
	users, cameras, streams, speakerCameras int
}

func stageCamera(v types.VoiceState) bool {
	return v.SelfVideo && !v.Suppress && v.RequestToSpeakTimestamp == nil
}

func (g *guildState) adjustOccupancy(v types.VoiceState, delta int) {
	if v.ChannelID == nil {
		return
	}
	id := *v.ChannelID
	room := g.occupancy[id]
	room.users += delta
	if room.users == 0 {
		delete(g.occupancy, id)
		return
	}
	if v.SelfVideo {
		room.cameras += delta
		if stageCamera(v) {
			room.speakerCameras += delta
		}
	}
	if v.SelfStream {
		room.streams += delta
	}
	if g.occupancy == nil {
		g.occupancy = make(map[snowflake.ID]voiceOccupancy)
	}
	g.occupancy[id] = room
}

func (s *State) StageCamera(guild, channel, stage, user snowflake.ID) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guild]
	if g == nil || stage == 0 || g.stageSession(channel) != stage || user == s.me.ID {
		return false
	}
	v := g.voice[user]
	return v.ChannelID != nil && *v.ChannelID == channel && stageCamera(v)
}

func (g *guildState) stageSession(channel snowflake.ID) snowflake.ID {
	if id := g.stageInstances[channel].id; id != 0 {
		return id
	}
	return channel
}

func stageSpeaker(v *types.VoiceState) bool {
	return v.ChannelID != nil && !v.Suppress && v.RequestToSpeakTimestamp == nil && !v.Mute && !v.Deaf
}

func (g *guildState) trackStageSpeaker(prev types.VoiceState, next *types.VoiceState) {
	if !stageSpeaker(&prev) {
		return
	}
	if !stageSpeaker(next) || *prev.ChannelID != *next.ChannelID || prev.SessionID != next.SessionID {
		g.stageRevocations++
	}
}

func (s *State) VoiceJoinAccess(account, channel snowflake.ID) (VoiceAccess, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	scope, ok := s.voiceScope(account, channel)
	if !ok || s.callVoice[account].ChannelID != nil {
		return VoiceAccess{}, false
	}
	for _, g := range s.guilds {
		if g.voice[account].ChannelID != nil {
			return VoiceAccess{}, false
		}
	}
	if scope.GuildID != 0 {
		g := s.guilds[scope.GuildID]
		ch := s.channels[channel]
		if (ch.Type != types.ChannelPublicThread && s.participationDenied(g)) || g.voiceFull(channel, ch.UserLimit, &scope) {
			return VoiceAccess{}, false
		}
	}
	return scope.VoiceAccess, true
}

func (g *guildState) voiceFull(channel snowflake.ID, limit int, scope *voiceScope) bool {
	stage := scope.StageID != 0
	videoLimit := g.guild.MaxVideoChannelUsers
	if stage {
		videoLimit = g.guild.MaxStageVideoChannelUsers
	}
	if scope.perms.Has(types.PermMoveMembers) {
		limit = 0
		if !stage && videoLimit > 0 {
			videoLimit++
		}
	}
	room := g.occupancy[channel]
	video := room.cameras > 0 || stage && room.streams > 0
	return limit > 0 && room.users >= limit || video && videoLimit > 0 && room.users >= videoLimit
}

func (s *State) VoiceAccess(account, channel snowflake.ID) (VoiceAccess, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	scope, ok := s.voiceScope(account, channel)
	return scope.VoiceAccess, ok
}

func (s *State) StreamAccess(account, channel, owner snowflake.ID, session string) (VoiceAccess, uint64) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	scope, ok := s.voiceScope(account, channel)
	rel := s.relationships[owner]
	if !ok || !scope.Joined || owner == 0 || owner == account || session == "" ||
		rel.Type == types.RelationshipBlocked || rel.UserIgnored {
		return VoiceAccess{}, 0
	}
	var peer types.VoiceState
	if scope.GuildID == 0 {
		if !scope.Active || !slices.Contains(s.channels[channel].RecipientIDs, owner) || !s.callableRecipient(owner) {
			return VoiceAccess{}, 0
		}
		peer = s.callVoice[owner]
	} else {
		peer = s.guilds[scope.GuildID].voice[owner]
		if scope.StageID != 0 && (peer.Suppress || peer.RequestToSpeakTimestamp != nil) {
			return VoiceAccess{}, 0
		}
	}
	if peer.ChannelID == nil || *peer.ChannelID != channel || peer.SessionID != session || !peer.SelfStream {
		return VoiceAccess{}, 0
	}
	scope.CanHear = scope.CanHear && !scope.selfDeaf
	return scope.VoiceAccess, peer.StreamGeneration
}

func (s *State) StreamViewers(account, channel, owner snowflake.ID, ids []snowflake.ID) []snowflake.ID {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := ids[:0]
	scope, ok := s.voiceScope(account, channel)
	if !ok || !scope.Joined || scope.GuildID == 0 && !scope.Active {
		return out
	}
	voices := s.callVoice
	if scope.GuildID != 0 {
		voices = s.guilds[scope.GuildID].voice
	}
	seen := make(map[snowflake.ID]bool)
	for _, id := range ids {
		voice := voices[id]
		if id == 0 || id == owner || seen[id] || voice.ChannelID == nil || *voice.ChannelID != channel || voice.SessionID == "" {
			continue
		}
		if scope.GuildID == 0 && id != account && !slices.Contains(s.channels[channel].RecipientIDs, id) {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	return out
}

func (s *State) DrawingPeers(guild, channel snowflake.ID, viewers []snowflake.ID) map[snowflake.ID]string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guild]
	if g == nil || !g.streamDrawing || len(viewers) == 0 {
		return nil
	}
	peers := make(map[snowflake.ID]string, len(viewers))
	for _, id := range viewers {
		v := g.voice[id]
		if v.ChannelID != nil && *v.ChannelID == channel && v.SessionID != "" {
			peers[id] = v.SessionID
		}
	}
	return peers
}

func (s *State) DrawingPeer(guild, channel, user snowflake.ID, session string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guild]
	if g == nil || session == "" {
		return false
	}
	v := g.voice[user]
	rel := s.relationships[user]
	return v.ChannelID != nil && *v.ChannelID == channel && v.SessionID == session && rel.Type != types.RelationshipBlocked && !rel.UserIgnored
}

func (s *State) VoiceSoundAccess(account, channel, sourceGuild snowflake.ID) (VoiceAccess, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.voiceSoundAccess(account, channel, sourceGuild)
}

func (s *State) SoundboardEchoSession(account, guild, channel, player, author snowflake.ID, session string) string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guild]
	if guild == 0 || g == nil || !g.soundboardEcho || session == "" || s.voiceApps.sessionID != session ||
		player == 0 || s.blockedOrIgnored(player) || s.blockedOrIgnored(author) {
		return ""
	}
	peer := g.voice[player]
	if peer.ChannelID == nil || *peer.ChannelID != channel || peer.SessionID == "" {
		return ""
	}
	a, ok := s.voiceSoundAccess(account, channel, 0)
	if !ok || a.GuildID != guild || a.SessionID != session || s.participationDenied(g) {
		return ""
	}
	if _, member := g.members[account]; !member && g.guild.OwnerID != account {
		return ""
	}
	return peer.SessionID
}

func (s *State) EntranceSoundAccess(account, channel, sourceGuild, sound snowflake.ID) (VoiceAccess, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	a, ok := s.voiceSoundAccess(account, channel, sourceGuild)
	if !ok || a.GuildID == 0 || a.SessionID == "" || sound == 0 || s.guilds[a.GuildID].voice[account].SelfStream {
		return VoiceAccess{}, false
	}
	guilds := s.settings.GetGuilds().GetGuilds()
	saved := guilds[uint64(a.GuildID)].GetJoinSound()
	if saved == nil {
		saved = guilds[0].GetJoinSound()
	}
	if saved.GetSoundId() != uint64(sound) || saved.GetGuildId() != uint64(sourceGuild) {
		return VoiceAccess{}, false
	}
	required := uint64(1 << 19)
	if sourceGuild != 0 {
		if !s.guilds[sourceGuild].playableSounds[sound] {
			return VoiceAccess{}, false
		}
		if sourceGuild != a.GuildID {
			required |= 1 << 4
		}
	}
	mask, present := activePerks(&s.me)
	if present {
		return a, mask&required == required
	}
	return a, s.me.PremiumType == 2
}

func (s *State) voiceSoundAccess(account, channel, sourceGuild snowflake.ID) (VoiceAccess, bool) {
	scope, ok := s.voiceScope(account, channel)
	if !ok || !scope.Joined || !scope.CanSpeak || scope.selfDeaf || scope.StageID != 0 {
		return VoiceAccess{}, false
	}
	required := types.PermUseSoundboard
	if sourceGuild != 0 {
		g := s.guilds[sourceGuild]
		if !s.accountCanViewGuild(g) || s.lurking(g) {
			return VoiceAccess{}, false
		}
		if member, ok := g.members[account]; !ok || member.Pending {
			return VoiceAccess{}, false
		}
		if sourceGuild != scope.GuildID {
			required |= types.PermUseExternalSounds
		}
	}
	if scope.GuildID == 0 {
		return scope.VoiceAccess, scope.Active && scope.MessageID != 0
	}
	return scope.VoiceAccess, scope.perms.Has(required)
}

type voiceScope struct {
	VoiceAccess
	perms    types.Permissions
	selfDeaf bool
}

func (a *voiceScope) guildAudio(g *guildState) {
	a.CanSpeak = a.perms.Has(types.PermSpeak)
	a.RequiresPTT = !a.perms.Has(types.PermUseVAD)
	a.DrawingAssigned = g.streamDrawing
	a.DrawingInfra = g.streamDrawing && g.guild.HasFeature("AV_INFRA_REARCH")
}

func (s *State) voiceScope(account, channel snowflake.ID) (voiceScope, bool) {
	if account == 0 || account != s.me.ID || channel == 0 {
		return voiceScope{}, false
	}
	ch, ok := s.channels[channel]
	if !ok || ch.ScheduledForDeletion() {
		return voiceScope{}, false
	}

	access := voiceScope{VoiceAccess: VoiceAccess{GuildID: ch.GuildID, CanHear: true}}
	access.AllowVoiceRecording = ch.Type != types.ChannelGuildStageVoice && s.settings.GetClips().GetAllowVoiceRecording().GetValue()
	var voice types.VoiceState
	switch {
	case ch.Type == types.ChannelGuildVoice || ch.Type == types.ChannelGuildStageVoice || ch.Type == types.ChannelPublicThread:
		g := s.guilds[ch.GuildID]
		if ch.GuildID == 0 || g == nil {
			return voiceScope{}, false
		}
		var perms types.Permissions
		if ch.Type == types.ChannelPublicThread {
			perms = s.gameThreadVoicePerms(g, &ch)
		} else {
			perms = s.basePerms(g, account, ch.PermissionOverwrites)
		}
		if !perms.Has(types.PermConnect) || !s.accountCanView(&ch, perms) {
			return voiceScope{}, false
		}
		access.perms = perms
		voice = g.voice[account]
		if ch.Type == types.ChannelGuildStageVoice {
			access.StageID = g.stageSession(channel)
			access.StageRevocations = g.stageRevocations
			age := s.me.AgeVerificationStatus
			access.CanSpeak = stageSpeaker(&voice) && *voice.ChannelID == channel && (!s.stageAgeGate || age == 3 || age == 4)
		} else {
			access.guildAudio(g)
		}
	case ch.IsPrivate():
		allowed, ring := s.privateCallAccess(&ch)
		if !allowed {
			return voiceScope{}, false
		}
		access.CanRing = ring
		call := s.calls[channel]
		access.Active = call.Region != nil && !call.Unavailable
		access.Incoming = call.Incoming
		access.MessageID = call.MessageID
		access.CanSpeak = true
		voice = s.callVoice[account]
	default:
		return voiceScope{}, false
	}
	if voice.ChannelID != nil && *voice.ChannelID == channel {
		access.Joined = true
		access.selfDeaf = voice.SelfDeaf
		access.SessionID = voice.SessionID
		access.CanHear = !voice.Deaf
		access.CanSpeak = access.CanSpeak && !voice.Mute && !voice.Deaf && !voice.Suppress
		access.SelfVideo = voice.SelfVideo
		access.CameraRevocations = s.cameraRevocations
		access.StreamGeneration = voice.StreamGeneration
		if ch.GuildID != 0 {
			s.guilds[ch.GuildID].videoAccess(channel, &access)
			if ch.RTCRegion != nil {
				access.Region = *ch.RTCRegion
			}
		} else if access.Active {
			access.CanVideo, access.CanShare = true, true
			access.Region = *s.calls[channel].Region
		}
		if access.CanShare {
			access.ScreenPerks = s.channelScreenPerks(ch.GuildID)
		}
	}
	access.CanPriority = access.CanSpeak && access.perms.Has(types.PermPrioritySpeaker)
	return access, true
}

func (s *State) gameThreadVoicePerms(g *guildState, ch *types.Channel) types.Permissions {
	if ch.ThreadMetadata == nil || ch.ParentID == nil || *ch.ParentID == 0 {
		return 0
	}
	parent := s.channels[*ch.ParentID]
	if parent.GuildID != ch.GuildID || parent.Type != types.ChannelGuildForum || parent.Flags&types.ChannelFlagGameInvites == 0 {
		return 0
	}
	if _, member := g.members[s.me.ID]; !member || s.lurking(g) || s.isGuest(ch.GuildID) || s.participationDenied(g) {
		return 0
	}
	if len(ch.AppliedTags) != 0 {
		for _, tag := range parent.AvailableTags {
			if tag.Name == "No Mic" && slices.Contains(ch.AppliedTags, tag.ID) {
				return 0
			}
		}
	}
	perms := s.channelPerms(parent.ID, s.me.ID)
	if ch.Archived() && (ch.Locked() || !perms.Has(types.PermSendMessages|types.PermSendMessagesInThreads)) {
		return 0
	}
	return perms
}

func (s *State) channelScreenPerks(guild snowflake.ID) ScreenPerks {
	if g := s.guilds[guild]; g != nil {
		switch g.guild.PremiumTier {
		case 1:
			return s.screenPerks | Screen60FPS
		case 2, 3:
			return s.screenPerks | Screen60FPS | ScreenHD
		}
	}
	return s.screenPerks
}

func (g *guildState) videoAccess(channel snowflake.ID, access *voiceScope) {
	if !access.perms.Has(types.PermStream) || g.guild.AFKChannelID != nil && *g.guild.AFKChannelID == channel {
		return
	}
	room := g.occupancy[channel]
	if access.StageID == 0 {
		limit := g.guild.MaxVideoChannelUsers
		access.CanVideo = limit <= 0 || room.users <= limit
		access.CanShare = true
		return
	}
	if !access.CanSpeak || room.users > g.guild.MaxStageVideoChannelUsers {
		return
	}
	if access.SelfVideo {
		room.speakerCameras--
	}
	if access.StreamGeneration != 0 {
		room.streams--
	}
	access.CanVideo = room.speakerCameras < 5
	access.CanShare = room.streams == 0
}

func (s *State) privateCallAccess(ch *types.Channel) (allowed, ring bool) {
	if ch.GuildID != 0 || ch.IsMessageRequest || ch.IsSpam || ch.Flags&(types.ChannelFlagIsSpam|types.ChannelFlagUnlisted) != 0 {
		return false, false
	}
	var peer snowflake.ID
	for _, id := range ch.RecipientIDs {
		if id == s.me.ID {
			continue
		}
		if ch.Type == types.ChannelDM {
			if id == 0 || peer != 0 && id != peer {
				return false, false
			}
			peer = id
		} else if s.callableRecipient(id) {
			return true, ch.ApplicationID == nil
		}
	}
	if peer == 0 || !s.callableRecipient(peer) {
		return false, false
	}
	return true, s.relationships[peer].Type == types.RelationshipFriend
}

func (s *State) callableRecipient(id snowflake.ID) bool {
	user, ok := s.users[id]
	if !ok || user.Bot || user.System {
		return false
	}
	rel := s.relationships[id]
	switch rel.Type {
	case types.RelationshipNone, types.RelationshipFriend, types.RelationshipImplicit, types.RelationshipSuggestion:
		return !rel.UserIgnored && !rel.IsSpamRequest
	}
	return false
}
