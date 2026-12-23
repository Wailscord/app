package state

import (
	"cmp"
	"encoding/json"
	"maps"
	"slices"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
	"google.golang.org/protobuf/proto"
)

func clone[T any](raw json.RawMessage) T {
	v, _ := types.Decode[T](raw)
	return v
}

func (s *State) Me() (types.User, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.me.ID == 0 {
		return types.User{}, false
	}
	return clone[types.User](s.me.Raw), true
}

func (s *State) User(id snowflake.ID) (types.User, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	u, ok := s.users[id]
	if !ok {
		return types.User{}, false
	}
	return clone[types.User](u.Raw), true
}

func (s *State) ReadyField(key string) (json.RawMessage, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	v, ok := s.extra[key]
	return slices.Clone(v), ok
}

func (s *State) guildCopy(g *guildState) types.Guild {
	c := clone[types.Guild](g.guild.Raw)
	c.ID = g.guild.ID
	c.JoinedAt, c.MemberCount, c.PremiumSubscriptionCount = g.guild.JoinedAt, g.guild.MemberCount, g.guild.PremiumSubscriptionCount
	c.Large, c.Lazy, c.Unavailable, c.GeoRestricted = g.guild.Large, g.guild.Lazy, g.guild.Unavailable, g.guild.GeoRestricted
	return c
}

func (s *State) Guilds() []types.Guild {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]types.Guild, 0, len(s.guildOrder))
	for _, id := range s.guildOrder {
		out = append(out, s.guildCopy(s.guilds[id]))
	}
	return out
}

func (s *State) GuildsJSON() []json.RawMessage {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]json.RawMessage, 0, len(s.guildOrder))
	for _, id := range s.guildOrder {
		out = append(out, s.guilds[id].guildJSON(false))
	}
	return out
}

func (s *State) GuildJSON(id snowflake.ID) (json.RawMessage, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[id]
	if g == nil {
		return nil, false
	}
	return g.guildJSON(true), true
}

func (g *guildState) guildJSON(detail bool) json.RawMessage {
	props, err := parseObj(g.guild.Raw)
	if err != nil {
		panic(err)
	}
	props["id"] = json.RawMessage(`"` + g.guild.ID.String() + `"`)
	for _, key := range []string{"joined_at", "premium_subscription_count", "large", "lazy", "unavailable", "geo_restricted"} {
		if v, ok := g.extra[key]; ok {
			props[key] = v
		}
	}
	if err := props.set("member_count", g.guild.MemberCount); err != nil {
		panic(err)
	}
	if detail {
		if err := props.set("roles", sortedRoles(g)); err != nil {
			panic(err)
		}
	}
	return props.raw()
}

func (s *State) ScheduledEvents(guildID snowflake.ID) []types.ScheduledEventSummary {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guildID]
	if !s.accountCanViewGuild(g) {
		return nil
	}
	out := make([]types.ScheduledEventSummary, 0, len(g.events))
	for _, raw := range g.events {
		entry, ok := types.ParseScheduledEvent(raw)
		if !ok || entry.GuildID != guildID || entry.Status != 1 && entry.Status != 2 || entry.Start.IsZero() || entry.Name == "" {
			continue
		}
		if entry.ChannelID != 0 {
			ch := s.channels[entry.ChannelID]
			if !entry.MatchesRoom(ch.GuildID, ch.ID, ch.Type) || !s.accountCanView(&ch, s.channelPerms(ch.ID, s.me.ID)) {
				continue
			}
		}
		out = append(out, entry)
	}
	return out
}

func (s *State) ScheduledEventJSON(guildID, eventID snowflake.ID) (json.RawMessage, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	event := s.scheduledEvent(guildID, eventID)
	return slices.Clone(event), event != nil
}

func (s *State) scheduledEvent(guildID, eventID snowflake.ID) json.RawMessage {
	g := s.guilds[guildID]
	if eventID == 0 || !s.accountCanViewGuild(g) {
		return nil
	}
	for _, event := range g.events {
		var key struct {
			ID      snowflake.ID `json:"id"`
			GuildID snowflake.ID `json:"guild_id"`
		}
		if json.Unmarshal(event, &key) == nil && key.ID == eventID && key.GuildID == guildID {
			return event
		}
	}
	return nil
}

func (s *State) StageJSON(channelID, stageID snowflake.ID) (json.RawMessage, snowflake.ID) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ch := s.channels[channelID]
	if ch.Type != types.ChannelGuildStageVoice || !s.accountCanView(&ch, s.channelPerms(channelID, s.me.ID)) {
		return nil, 0
	}
	stage, ok := s.guilds[ch.GuildID].stageInstances[channelID]
	if !ok || stage.id != stageID {
		return nil, 0
	}
	return slices.Clone(stage.RawMessage), s.me.ID
}

func (s *State) Guild(id snowflake.ID) (types.Guild, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g, ok := s.guilds[id]
	if !ok {
		return types.Guild{}, false
	}
	return s.guildCopy(g), true
}

func (s *State) channelCopy(ch types.Channel) types.Channel {
	c := clone[types.Channel](ch.Raw)
	for _, id := range c.RecipientIDs {
		if u, ok := s.users[id]; ok {
			c.Recipients = append(c.Recipients, clone[types.User](u.Raw))
		}
	}
	return c
}

func sortChannels(cs []types.Channel) {
	slices.SortFunc(cs, func(a, b types.Channel) int {
		return cmp.Or(cmp.Compare(a.Position, b.Position), cmp.Compare(a.ID, b.ID))
	})
}

func (s *State) Channels(guildID snowflake.ID) []types.Channel {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guildID]
	if g == nil {
		return nil
	}
	out := make([]types.Channel, 0, len(g.channels))
	for id := range g.channels {
		out = append(out, s.channelCopy(s.channels[id]))
	}
	sortChannels(out)
	return out
}

func (s *State) Channel(id snowflake.ID) (types.Channel, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ch, ok := s.channels[id]
	if !ok {
		return types.Channel{}, false
	}
	return s.channelCopy(ch), true
}

func (s *State) PrivateChannels() []types.Channel {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var out []types.Channel
	for _, ch := range s.channels {
		if ch.IsPrivate() {
			out = append(out, s.channelCopy(ch))
		}
	}
	slices.SortFunc(out, func(a, b types.Channel) int {
		return cmp.Compare(lastActivity(b), lastActivity(a))
	})
	return out
}

func lastActivity(c types.Channel) snowflake.ID {
	if c.LastMessageID != nil {
		return max(*c.LastMessageID, c.ID)
	}
	return c.ID
}

func (s *State) Threads(guildID snowflake.ID) []types.Channel {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guildID]
	if g == nil {
		return nil
	}
	var out []types.Channel
	for id := range g.threads {
		if ch := s.channels[id]; !ch.Archived() {
			out = append(out, s.channelCopy(ch))
		}
	}
	slices.SortFunc(out, func(a, b types.Channel) int { return cmp.Compare(b.ID, a.ID) })
	return out
}

func (s *State) Messages(channelID snowflake.ID, limit int) []types.Message {
	s.mu.RLock()
	defer s.mu.RUnlock()
	c := s.messages[channelID]
	if c == nil || s.restrictedRequest(channelID) {
		return nil
	}
	n := len(c.ids)
	if limit > 0 {
		n = min(n, limit)
	}
	out := make([]types.Message, 0, n)
	for i := len(c.ids) - 1; i >= 0 && len(out) < n; i-- {
		out = append(out, clone[types.Message](c.byID[c.ids[i]].Raw))
	}
	return out
}

func (s *State) MessageJSON(channelID, messageID snowflake.ID) (json.RawMessage, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	c := s.messages[channelID]
	if c == nil || s.restrictedRequest(channelID) {
		return nil, false
	}
	m, ok := c.byID[messageID]
	return slices.Clone(m.Raw), ok
}

func (s *State) memberCopy(m types.Member) types.Member {
	c := clone[types.Member](m.Raw)
	if u, ok := s.users[c.UserID]; ok {
		uc := clone[types.User](u.Raw)
		c.User = &uc
	}
	return c
}

func (s *State) Member(guildID, userID snowflake.ID) (types.Member, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guildID]
	if g == nil {
		return types.Member{}, false
	}
	m, ok := g.members[userID]
	if !ok {
		return types.Member{}, false
	}
	return s.memberCopy(m), true
}

func (s *State) Members(guildID snowflake.ID) []types.Member {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guildID]
	if g == nil {
		return nil
	}
	out := make([]types.Member, 0, len(g.members))
	for _, id := range slices.Sorted(maps.Keys(g.members)) {
		out = append(out, s.memberCopy(g.members[id]))
	}
	return out
}

func (s *State) Roles(guildID snowflake.ID) []types.Role {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guildID]
	if g == nil {
		return nil
	}
	out := sortedRoles(g)
	for i, r := range out {
		out[i] = clone[types.Role](r.Raw)
	}
	return out
}

func sortedRoles(g *guildState) []types.Role {
	out := make([]types.Role, 0, len(g.roles))
	for _, r := range g.roles {
		out = append(out, r)
	}
	slices.SortFunc(out, func(a, b types.Role) int {
		return cmp.Or(cmp.Compare(b.Position, a.Position), cmp.Compare(a.ID, b.ID))
	})
	return out
}

func (s *State) GuildExpressions(guildID snowflake.ID) []types.ExpressionSummary {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guildID]
	if !s.accountCanViewGuild(g) {
		return nil
	}
	out := make([]types.ExpressionSummary, 0, len(g.emojis)+len(g.stickers))
	for i := range g.emojis {
		e := &g.emojis[i]
		if e.ID == nil || *e.ID == 0 || e.Name == nil || *e.Name == "" || e.GuildID != nil && *e.GuildID != guildID {
			continue
		}
		out = append(out, types.ExpressionSummary{
			ID: *e.ID, GuildID: guildID, Kind: "emoji", Name: *e.Name, Available: e.Available == nil || *e.Available,
			Animated: e.Animated, RoleRestricted: len(e.Roles) != 0,
		})
	}
	for i := range g.stickers {
		st := &g.stickers[i]
		if st.ID == 0 || st.Name == "" || st.PackID != nil || st.Type != 0 && st.Type != 2 || st.GuildID != nil && *st.GuildID != guildID {
			continue
		}
		out = append(out, types.ExpressionSummary{
			ID: st.ID, GuildID: guildID, Kind: "sticker", Name: st.Name, Available: st.Available == nil || *st.Available,
			FormatType: st.FormatType,
		})
	}
	return out
}

func (s *State) EmojiJSON(id snowflake.ID) (json.RawMessage, snowflake.ID) {
	return s.guildExpression(func(g *guildState) json.RawMessage {
		for i := range g.emojis {
			e := &g.emojis[i]
			if e.ID != nil && *e.ID == id {
				return e.Raw
			}
		}
		return nil
	})
}

func (s *State) StickerJSON(id snowflake.ID) (json.RawMessage, snowflake.ID) {
	return s.guildExpression(func(g *guildState) json.RawMessage {
		for i := range g.stickers {
			if g.stickers[i].ID == id {
				return g.stickers[i].Raw
			}
		}
		return nil
	})
}

func (s *State) guildExpression(find func(*guildState) json.RawMessage) (json.RawMessage, snowflake.ID) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, id := range s.guildOrder {
		g := s.guilds[id]
		if raw := find(g); raw != nil {
			if !s.accountCanViewGuild(g) {
				return nil, id
			}
			return slices.Clone(raw), id
		}
	}
	return nil, 0
}

func (s *State) Emojis(guildID snowflake.ID) []types.Emoji {
	return guildItems(s, guildID, func(g *guildState) []types.Emoji { return g.emojis },
		func(e types.Emoji) json.RawMessage { return e.Raw })
}

func (s *State) Stickers(guildID snowflake.ID) []types.Sticker {
	return guildItems(s, guildID, func(g *guildState) []types.Sticker { return g.stickers },
		func(st types.Sticker) json.RawMessage { return st.Raw })
}

func guildItems[T any](s *State, guildID snowflake.ID, pick func(*guildState) []T, raw func(T) json.RawMessage) []T {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guildID]
	if g == nil {
		return nil
	}
	items := pick(g)
	out := make([]T, 0, len(items))
	for _, it := range items {
		out = append(out, clone[T](raw(it)))
	}
	return out
}

func (s *State) Presence(userID snowflake.ID) (types.Presence, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	best, found := s.latestPresence(userID)
	if !found {
		return types.Presence{}, false
	}
	p := clone[types.Presence](best.p.Raw)
	if u, ok := s.users[userID]; ok {
		uc := clone[types.User](u.Raw)
		p.User = &uc
	}
	return p, true
}

func (s *State) latestPresence(userID snowflake.ID) (presenceEntry, bool) {
	var best presenceEntry
	found := false
	for _, bucket := range s.presences {
		if e, ok := bucket[userID]; ok && (!found || e.seq > best.seq) {
			best, found = e, true
		}
	}
	return best, found
}

func (s *State) ReadState(channelID snowflake.ID) (types.ReadState, bool) {
	return s.ReadStateOf(types.ReadStateChannel, channelID)
}

func (s *State) ReadStateOf(typ int, id snowflake.ID) (types.ReadState, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	rs, ok := s.readStates[readStateKey{typ, id}]
	if !ok {
		return types.ReadState{}, false
	}
	return clone[types.ReadState](rs.Raw), true
}

func (s *State) Relationships() []types.Relationship {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]types.Relationship, 0, len(s.relationships))
	for _, id := range slices.Sorted(maps.Keys(s.relationships)) {
		r := clone[types.Relationship](s.relationships[id].Raw)
		uid := cmp.Or(r.UserID, r.ID)
		if u, ok := s.users[uid]; ok {
			uc := clone[types.User](u.Raw)
			r.User = &uc
		}
		out = append(out, r)
	}
	return out
}

func (s *State) UserGuildSettings(guildID snowflake.ID) (types.GuildSettings, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	gs, ok := s.guildSettings[guildID]
	if !ok {
		return types.GuildSettings{}, false
	}
	return clone[types.GuildSettings](gs.Raw), true
}

func (s *State) StreamPreviewsAllowed() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return !s.settings.GetVoiceAndVideo().GetDisableStreamPreviews().GetValue()
}

func (s *State) AFKTimeout() time.Duration {
	s.mu.RLock()
	defer s.mu.RUnlock()
	timeout := s.settings.GetVoiceAndVideo().GetAfkTimeout()
	if timeout == nil {
		return time.Minute
	}
	return time.Duration(timeout.Value) * time.Second
}

func (s *State) InterfaceLocale() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.settings.GetLocalization().GetLocale().GetValue()
}

func (s *State) SettingsProto() *settingsproto.PreloadedUserSettings {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.settings == nil {
		return nil
	}
	return proto.CloneOf(s.settings)
}

func (s *State) FrecencySettings() *settingsproto.FrecencyUserSettings {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.frecency == nil {
		return nil
	}
	return proto.CloneOf(s.frecency)
}

func (s *State) SetFrecencySettings(m *settingsproto.FrecencyUserSettings) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.frecency = proto.CloneOf(m)
}

func (s *State) Typing(channelID snowflake.ID) []snowflake.ID {
	s.mu.RLock()
	defer s.mu.RUnlock()
	now := s.now()
	type entry struct {
		id  snowflake.ID
		exp time.Time
	}
	var live []entry
	for id, exp := range s.typing[channelID] {
		if exp.After(now) {
			live = append(live, entry{id, exp})
		}
	}
	slices.SortFunc(live, func(a, b entry) int { return cmp.Or(a.exp.Compare(b.exp), cmp.Compare(a.id, b.id)) })
	out := make([]snowflake.ID, len(live))
	for i, e := range live {
		out[i] = e.id
	}
	return out
}

func (s *State) VoiceStates(guildID snowflake.ID) []types.VoiceState {
	s.mu.RLock()
	defer s.mu.RUnlock()
	bucket := s.callVoice
	if guildID != 0 {
		g := s.guilds[guildID]
		if g == nil {
			return nil
		}
		bucket = g.voice
	}
	out := make([]types.VoiceState, 0, len(bucket))
	for _, id := range slices.Sorted(maps.Keys(bucket)) {
		out = append(out, clone[types.VoiceState](bucket[id].Raw))
	}
	return out
}

func (s *State) MemberList(guildID snowflake.ID, listID string) (MemberList, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	l := s.memberLists[guildID][listID]
	if l == nil {
		return MemberList{}, false
	}
	rows := make([]json.RawMessage, len(l.rows))
	for i, r := range l.rows {
		rows[i] = slices.Clone(r)
	}
	return MemberList{
		ID:          listID,
		Groups:      slices.Clone(l.groups),
		Rows:        rows,
		MemberCount: l.memberCount,
		OnlineCount: l.onlineCount,
	}, true
}
