package state

import (
	"encoding/json"
	"maps"
	"slices"
	"strconv"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type ActivityClassification struct {
	DeveloperAgeRestricted bool        `json:"developer_age_restricted"`
	Flags                  json.Number `json:"discord_classifications"`
	Ratings                struct {
		ESRB struct {
			Rating int `json:"rating"`
		} `json:"esrb"`
		GOP struct {
			Classification int `json:"classification"`
		} `json:"gop"`
		IGDB struct {
			Themes []int `json:"themes"`
		} `json:"igdb"`
	} `json:"agency_ratings"`
}

func (c *ActivityClassification) Restricted() bool {
	if c.Flags != "" {
		mask, err := strconv.ParseUint(c.Flags.String(), 10, 64)
		if err != nil || mask&25 != 0 {
			return true
		}
	}
	return c.DeveloperAgeRestricted || c.Ratings.ESRB.Rating == 5 || c.Ratings.GOP.Classification == 1 || slices.Contains(c.Ratings.IGDB.Themes, 21)
}

func (s *State) ActivityContentFilter(account snowflake.ID) bool {
	s.mu.RLock()
	current := s.me.ID == account
	raw := s.extra["apex_experiments"]
	s.mu.RUnlock()
	if !current || len(raw) == 0 {
		return false
	}
	var apex struct {
		Assignments map[string]map[string]struct {
			Assignments [][]json.RawMessage `json:"assignments"`
		} `json:"assignments"`
	}
	if json.Unmarshal(raw, &apex) != nil {
		return false
	}
	hash := murmur3([]byte("2026-06-content-classification-embedded-activity-filter"))
	for _, row := range slices.Backward(apex.Assignments["1"][account.String()].Assignments) {
		var id uint32
		if len(row) < 2 || json.Unmarshal(row[0], &id) != nil || id != hash {
			continue
		}
		var variant, flags int
		return json.Unmarshal(row[1], &variant) == nil && variant == 1 && (len(row) < 3 || json.Unmarshal(row[2], &flags) == nil && flags&8 == 0)
	}
	return false
}

type activityExperimentUnit struct {
	Assignments [][3]int64 `json:"assignments"`
}

const (
	experimentOverride    = 1
	experimentEligibility = 8
)

func (u activityExperimentUnit) assignment(hash uint32) (bucket, flags int64) {
	for _, row := range slices.Backward(u.Assignments) {
		if row[0] == int64(hash) {
			if row[2]&experimentEligibility != 0 {
				return 0, row[2]
			}
			return row[1], row[2]
		}
	}
	return 0, 0
}

type activityGuildRollout struct {
	hash          uint32
	bucket, flags int64
}

func (u activityExperimentUnit) guildRollout(hash uint32) activityGuildRollout {
	bucket, flags := u.assignment(hash)
	return activityGuildRollout{hash: hash, bucket: bucket, flags: flags}
}

func (r activityGuildRollout) resolve(raw json.RawMessage) int64 {
	if r.flags&experimentOverride != 0 {
		return r.bucket
	}
	var guild activityExperimentUnit
	if r.flags&experimentEligibility == 0 || len(raw) == 0 || json.Unmarshal(raw, &guild) != nil {
		return 0
	}
	bucket, _ := guild.assignment(r.hash)
	return bucket
}

type voiceAppRollout struct {
	sessionID             string
	apps, nonGameRequests activityGuildRollout
	soundboardEcho        activityGuildRollout
	drawingGuild          activityGuildRollout
	drawingUser           bool
	userEnabled           bool
}

type apexExperiments struct {
	Assignments map[string]map[string]json.RawMessage `json:"assignments"`
}

func (s *State) assignAccount(session string, raw json.RawMessage) {
	var apex apexExperiments
	var user activityExperimentUnit
	if len(raw) != 0 && json.Unmarshal(raw, &apex) == nil {
		if unit := apex.Assignments["1"][s.me.ID.String()]; len(unit) == 0 || json.Unmarshal(unit, &user) != nil {
			user = activityExperimentUnit{}
		}
	}
	treatment, _ := user.assignment(murmur3([]byte("2026-07-vibegrations-user")))
	drawing, _ := user.assignment(murmur3([]byte("2026-11-stream-drawing")))
	s.voiceApps = voiceAppRollout{
		sessionID:       session,
		apps:            user.guildRollout(murmur3([]byte("2026-07-vibegrations-guild"))),
		nonGameRequests: user.guildRollout(murmur3([]byte("2026-10-request-to-stream-non-games"))),
		soundboardEcho:  user.guildRollout(murmur3([]byte("2026-09-soundboard-echo"))),
		drawingGuild:    user.guildRollout(murmur3([]byte("2026-11-stream-drawing-guild"))),
		drawingUser:     drawing == 1,
		userEnabled:     treatment == 1,
	}
	basic, _ := user.assignment(murmur3([]byte("2026-11-eclair")))
	s.eclairUploads = basic == 1
	nitro, _ := user.assignment(murmur3([]byte("2026-09-nitro-file-upload-rollout")))
	s.nitroUploads = nitro == 1
}

func (s *State) assignGuild(g *guildState, raw json.RawMessage) {
	g.voiceApps = s.voiceApps.enabled(raw)
	g.soundboardEcho = s.voiceApps.soundboardEcho.resolve(raw) == 1
	g.streamDrawing = s.voiceApps.drawingUser || s.voiceApps.drawingGuild.resolve(raw) == 1
}

func (s *State) onStateUpdate(data json.RawMessage) error {
	var update struct {
		Experiments apexExperiments `json:"apex_experiments"`
	}
	if err := json.Unmarshal(data, &update); err != nil {
		return err
	}
	if s.me.ID == 0 || len(update.Experiments.Assignments) == 0 {
		return nil
	}
	var stored apexExperiments
	if s.extra.has("apex_experiments") {
		if err := json.Unmarshal(s.extra["apex_experiments"], &stored); err != nil {
			return err
		}
	}
	if stored.Assignments == nil {
		stored.Assignments = make(map[string]map[string]json.RawMessage)
	}
	for kind, units := range update.Experiments.Assignments {
		if stored.Assignments[kind] == nil {
			stored.Assignments[kind] = units
			continue
		}
		maps.Copy(stored.Assignments[kind], units)
	}
	if err := s.extra.set("apex_experiments", stored); err != nil {
		return err
	}
	s.assignAccount(s.voiceApps.sessionID, s.extra["apex_experiments"])
	for _, g := range s.guilds {
		s.assignGuild(g, g.extra["experiments"])
	}
	return nil
}

func (r voiceAppRollout) enabled(raw json.RawMessage) bool {
	bucket := r.apps.resolve(raw)
	return bucket == 1 || bucket == 2 && r.userEnabled
}

func (s *State) CanViewAppChannel(account, guild, channel, application, bot snowflake.ID) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	r := ActivityRoom{Account: account, Guild: guild, Channel: channel, Application: application, Bot: bot, AppChannel: true}
	return s.appChannelPermissions(r).Has(types.PermViewChannel)
}

func (s *State) appChannelPermissions(r ActivityRoom) types.Permissions {
	kind := types.ChannelGuildApp
	if r.VoiceApp {
		kind = types.ChannelGuildVoice
	}
	ch := s.channels[r.Channel]
	if r.Account == 0 || s.me.ID != r.Account || r.Guild == 0 || r.Channel == 0 || r.Application == 0 ||
		ch.Type != kind || ch.GuildID != r.Guild || ch.ApplicationID == nil || *ch.ApplicationID != r.Application ||
		s.blockedOrIgnored(r.Application) || r.Bot != 0 && r.Bot != r.Application && s.blockedOrIgnored(r.Bot) || activityGated(&ch) || s.isGuest(r.Guild) {
		return 0
	}
	g := s.guilds[r.Guild]
	perms := s.activityGuildPermissions(g, r.Account, &ch)
	if r.VoiceApp {
		if !perms.Has(types.PermConnect) || !g.voiceApps || g.guild.HasFeature("INTERNAL_EMPLOYEE_ONLY") ||
			r.SessionID != s.voiceApps.sessionID || s.participationDenied(g) {
			return 0
		}
		v := g.voice[r.Account]
		if v.ChannelID == nil || *v.ChannelID != r.Channel || v.SessionID != r.SessionID {
			return 0
		}
	}
	return perms
}

func (s *State) BlockedOrIgnored(id snowflake.ID) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.blockedOrIgnored(id)
}

func (s *State) blockedOrIgnored(id snowflake.ID) bool {
	rel := s.relationships[id]
	return rel.Type == types.RelationshipBlocked || rel.UserIgnored
}

func (s *State) ActivityChannel(account, guild, channel, bot snowflake.ID, sessionID string) (int, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ch, ok := s.channels[channel]
	if account == 0 || s.me.ID != account || sessionID == "" || !ok || channel == 0 || ch.GuildID != guild || activityGated(&ch) {
		return 0, false
	}
	if ch.IsPrivate() {
		return ch.Type, guild == 0 && ch.ParentID == nil && s.activityRecipients(&ch, bot)
	}
	if bot != 0 || s.sharedActivityPermissions(account, guild, &ch, sessionID) == 0 {
		return 0, false
	}
	return ch.Type, true
}

func (s *State) CanSupplyActivitySource(account, guild, channel, application, bot snowflake.ID) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ch := s.channels[channel]
	if account == 0 || account != s.me.ID || application == 0 || channel == 0 || ch.GuildID != guild || activityGated(&ch) ||
		s.isGuest(guild) || s.blockedOrIgnored(application) || bot != 0 && s.blockedOrIgnored(bot) {
		return false
	}
	return s.activityStartPermissions(account, guild, &ch) != 0 && !s.participationDenied(s.guilds[guild])
}

func (s *State) activityStartPermissions(account, guild snowflake.ID, ch *types.Channel) types.Permissions {
	if guild == 0 || ch.Type != types.ChannelGuildText && ch.Type != types.ChannelGuildSpace && ch.Type != types.ChannelGuildVoice {
		return 0
	}
	perms := s.activityGuildPermissions(s.guilds[guild], account, ch)
	if !perms.Has(types.PermViewChannel|types.PermUseEmbeddedActivities) || ch.Type == types.ChannelGuildVoice && !perms.Has(types.PermConnect) {
		return 0
	}
	return perms
}

func (s *State) sharedActivityPermissions(account, guild snowflake.ID, ch *types.Channel, sessionID string) types.Permissions {
	perms := s.activityStartPermissions(account, guild, ch)
	if perms != 0 && ch.Type == types.ChannelGuildVoice {
		g := s.guilds[guild]
		v := g.voice[account]
		if v.ChannelID == nil || *v.ChannelID != ch.ID || v.SessionID != sessionID {
			return 0
		}
		if ch.UserLimit > 0 && g.occupancy[ch.ID].users > ch.UserLimit && !perms.Has(types.PermMoveMembers) {
			return 0
		}
	}
	return perms
}

func (s *State) activityGuildPermissions(g *guildState, account snowflake.ID, ch *types.Channel) types.Permissions {
	if !s.accountCanViewGuild(g) || g.guild.AgeRestricted() || g.guild.NSFW || s.lurking(g) || g.guild.AFKChannelID != nil && *g.guild.AFKChannelID == ch.ID {
		return 0
	}
	if member, joined := g.members[account]; member.Pending || !joined && g.guild.OwnerID != account {
		return 0
	}
	if ch.ParentID != nil {
		parent, ok := s.channels[*ch.ParentID]
		if !ok || parent.GuildID != ch.GuildID || parent.Type != types.ChannelGuildCategory || activityGated(&parent) {
			return 0
		}
	}
	return s.basePerms(g, account, ch.PermissionOverwrites)
}

type ActivityRoom struct {
	Account, Guild, Channel snowflake.ID
	SessionID               string
	AppChannel, VoiceApp    bool
	Application, Bot        snowflake.ID
}

func (s *State) roomPermissions(r ActivityRoom) types.Permissions {
	if r.SessionID == "" || r.Guild == 0 || r.AppChannel && r.VoiceApp {
		return 0
	}
	if r.AppChannel || r.VoiceApp {
		return s.appChannelPermissions(r)
	}
	ch := s.channels[r.Channel]
	if r.Account == 0 || r.Account != s.me.ID || ch.GuildID != r.Guild || activityGated(&ch) {
		return 0
	}
	return s.sharedActivityPermissions(r.Account, r.Guild, &ch, r.SessionID)
}

func (s *State) ActivityRoomPermissions(r ActivityRoom) types.Permissions {
	s.mu.RLock()
	defer s.mu.RUnlock()
	perms := s.roomPermissions(r)
	if !perms.Has(types.PermViewChannel) {
		return 0
	}
	return perms
}

type ActivityChannelInfo struct {
	Name, Topic                        *string
	Type, Bitrate, UserLimit, Position int
}

func (s *State) ActivityRoomChannel(r ActivityRoom) (ActivityChannelInfo, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if !s.roomPermissions(r).Has(types.PermViewChannel) {
		return ActivityChannelInfo{}, false
	}
	ch := s.channels[r.Channel]
	info := ActivityChannelInfo{Type: ch.Type, Bitrate: ch.Bitrate, UserLimit: ch.UserLimit, Position: ch.Position}
	if ch.Name != nil {
		info.Name = new(*ch.Name)
	}
	if ch.Topic != nil {
		info.Topic = new(*ch.Topic)
	}
	return info, true
}

func (s *State) WatchActivityIdentity(guild snowflake.ID) (<-chan struct{}, func()) {
	updates := make(chan struct{}, 1)
	s.mu.Lock()
	if s.identityWatches == nil {
		s.identityWatches = make(map[chan struct{}]snowflake.ID)
	}
	s.identityWatches[updates] = guild
	s.mu.Unlock()
	return updates, func() {
		s.mu.Lock()
		delete(s.identityWatches, updates)
		s.mu.Unlock()
	}
}

func (s *State) identityChanged(guild snowflake.ID) {
	for updates, target := range s.identityWatches {
		if guild == target {
			select {
			case updates <- struct{}{}:
			default:
			}
		}
	}
}

func (s *State) ActivitySelfMember(r ActivityRoom) (types.Member, int, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if !s.roomPermissions(r).Has(types.PermViewChannel) {
		return types.Member{}, 0, false
	}
	g := s.guilds[r.Guild]
	member, ok := g.members[r.Account]
	if !ok {
		return types.Member{}, 0, true
	}
	return clone[types.Member](member.Raw), memberRoleColor(g, member.Roles), true
}

func memberRoleColor(g *guildState, roles []snowflake.ID) int {
	var best snowflake.ID
	var position, color int
	for _, id := range roles {
		role, ok := g.roles[id]
		if !ok || best != 0 && (role.Position < position || role.Position == position && id > best) {
			continue
		}
		primary := role.Color
		if len(role.Colors) != 0 {
			var colors struct {
				Primary *int `json:"primary_color"`
			}
			if json.Unmarshal(role.Colors, &colors) == nil && colors.Primary != nil {
				primary = *colors.Primary
			}
		}
		if primary > 0 && primary <= 0xffffff {
			best, position, color = id, role.Position, primary
		}
	}
	return color
}

func activityGated(ch *types.Channel) bool {
	const spoiler = 1 << 21
	return ch.ScheduledForDeletion() || ch.AgeRestricted() || ch.Flags&spoiler != 0
}

func (s *State) PendingActivityDM(account, channel, bot snowflake.ID) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	_, exists := s.channels[channel]
	peer, known := s.users[bot]
	rel := s.relationships[bot]
	return !exists && account == s.me.ID && bot != 0 && bot != account && (!known || peer.Bot && !peer.System) &&
		rel.Type != types.RelationshipBlocked && !rel.UserIgnored && !rel.IsSpamRequest
}

func (s *State) activityRecipients(ch *types.Channel, bot snowflake.ID) bool {
	if ch.IsMessageRequest || ch.IsSpam || ch.Flags&(types.ChannelFlagIsSpam|types.ChannelFlagUnlisted|types.ChannelFlagJoinRequestInterview) != 0 || bot != 0 && ch.Type != types.ChannelDM {
		return false
	}
	peers := 0
	for _, id := range ch.RecipientIDs {
		if id == s.me.ID {
			return false
		}
		peer, known := s.users[id]
		rel := s.relationships[id]
		if id == 0 || !known || peer.System || rel.Type == types.RelationshipBlocked || rel.UserIgnored || rel.IsSpamRequest || bot != 0 && (id != bot || !peer.Bot) {
			return false
		}
		peers++
	}
	return peers > 0 && (ch.Type != types.ChannelDM || peers == 1)
}
