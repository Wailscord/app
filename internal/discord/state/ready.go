package state

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
)

var readyOwnKeys = []string{
	"user", "users", "guilds", "merged_members", "merged_presences", "presences", "soundboard_sounds",
	"private_channels", "relationships", "game_relationships", "read_state", "user_guild_settings", "guild_join_requests",
	"user_settings_proto", CachedMessagesKey, "calls", cachedCallsKey, cachedCallVoiceStatesKey, cachedDMActivitiesKey, "gateway_seq",
	"auth_token", "analytics_token", "qos_token", "resume_gateway_url", "token",
}

var guildOwnKeys = map[string]bool{
	"id": true, "properties": true, "channels": true, "threads": true, "roles": true,
	"emojis": true, "stickers": true, "soundboard_sounds": true, "members": true, "presences": true,
	"voice_states": true, "activity_instances": true, "guild_scheduled_events": true,
	"stage_instances": true, "data_mode": true, "partial_updates": true,
	"channel_updates": true, "unable_to_sync_deletes": true,
}

func (s *State) readyAccount(r obj) error {
	user, err := types.Decode[types.User](r["user"])
	if err != nil {
		return fmt.Errorf("user: %w", err)
	}
	if user.ID == 0 {
		return errors.New("missing account ID")
	}
	if s.accountID != "" && s.accountID != user.ID.String() {
		return errors.New("unexpected account ID")
	}
	var region struct {
		AgeGates     types.FlexInt `json:"age_gated_features"`
		TeenDefaults types.FlexInt `json:"teen_by_default_settings"`
	}
	if r.has("regional_feature_config") {
		if err := json.Unmarshal(r["regional_feature_config"], &region); err != nil {
			return fmt.Errorf("regional feature config: %w", err)
		}
	}
	s.me = user
	s.users[user.ID] = user
	s.accountUserUpdate(user.Raw, r["linked_users"])
	s.screenPerks = accountScreenPerks(&s.me)
	s.stageAgeGate = region.AgeGates&128 != 0
	s.requestPreviewGate = region.TeenDefaults&4 != 0
	s.assignAccount(r.str("session_id"), r["apex_experiments"])
	return nil
}

func (s *State) onReady(data json.RawMessage) error {
	r, err := parseObj(data)
	if err != nil {
		return err
	}
	previousUser := s.me.ID
	previousLibrary := s.library
	oldGuilds, oldChannels := s.guilds, s.channels
	oldReadStates, oldSettings := s.readStates, s.guildSettings
	oldSettingsVersion := s.guildSettingsVersion
	s.reset()

	if err := s.readyAccount(r); err != nil {
		return err
	}
	if previousUser != s.me.ID {
		s.library.awaiting = previousLibrary.awaiting
		s.frecency = nil
		clear(s.messages)
		oldGuilds = nil
		oldReadStates, oldSettings = s.readStates, s.guildSettings
		oldSettingsVersion = 0
	} else {
		s.library = previousLibrary
		for _, c := range s.messages {
			c.clearEphemeral()
		}
	}
	if err := s.readyUsers(r); err != nil {
		return err
	}
	guildsIn, err := parseGuildList(r)
	if err != nil {
		return err
	}
	if err := s.readyGuilds(guildsIn, oldGuilds, oldChannels); err != nil {
		return err
	}
	if err := s.readyJoinRequests(r["guild_join_requests"]); err != nil {
		return fmt.Errorf("guild_join_requests: %w", err)
	}
	if err := s.putChannelList(r, "private_channels", 0, false); err != nil {
		return err
	}
	if s.dmActivities, err = decodeList[types.ActivityInstance](r[cachedDMActivitiesKey]); err != nil {
		return err
	}
	if err := s.restoreCalls(r); err != nil {
		return err
	}
	if err := s.readyRelationships(r); err != nil {
		return err
	}
	if s.readStateVersion, err = readyVersioned(r, "read_state", func() {
		s.readStates = oldReadStates
	}, s.putReadState); err != nil {
		return err
	}
	if err := s.readyNotificationSettings(r, oldSettings, oldSettingsVersion); err != nil {
		return err
	}
	if err := s.readySettingsProto(r); err != nil {
		return err
	}
	if err := s.putFriendPresences(guildsIn.presences.Friends); err != nil {
		return err
	}
	if err := s.readyLegacyPresences(r); err != nil {
		return err
	}
	for k, v := range r {
		if !slices.Contains(readyOwnKeys, k) {
			s.extra[k] = v
		}
	}
	return s.restoreCachedMessages(r)
}

func (s *State) readyNotificationSettings(r obj, old map[snowflake.ID]guildSettings, oldVersion int64) error {
	version, err := readyVersioned(r, "user_guild_settings", func() {
		s.guildSettings = old
		s.guildSettingsVersion = oldVersion
	}, s.putGuildSettings)
	if err != nil {
		return err
	}
	s.guildSettingsVersion = max(s.guildSettingsVersion, version)
	notifications, err := r.child("notification_settings")
	if err != nil {
		return fmt.Errorf("notification settings: %w", err)
	}
	s.notificationFlags = notifications.integer("flags")
	return nil
}

func (s *State) readyGuilds(guildsIn guildList, oldGuilds map[snowflake.ID]*guildState, oldChannels map[snowflake.ID]types.Channel) error {
	for i, gr := range guildsIn.guilds {
		var head struct {
			ID       snowflake.ID `json:"id"`
			DataMode string       `json:"data_mode"`
		}
		if err := json.Unmarshal(gr, &head); err != nil {
			return fmt.Errorf("guild: %w", err)
		}
		var prev *guildState
		if head.DataMode == "partial" {
			prev = oldGuilds[head.ID]
			if prev != nil {
				clear(prev.members)
				delete(prev.extra, "experiments")
				s.restoreGuildChannels(prev, oldChannels)
			}
		}
		if err := s.ingestGuild(gr, at(guildsIn.members, i), at(guildsIn.presences.Guilds, i), prev); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) restoreCalls(r obj) error {
	calls, err := decodeList[callState](r[cachedCallsKey])
	if err != nil {
		return fmt.Errorf("%s: %w", cachedCallsKey, err)
	}
	for _, call := range calls {
		if call.ChannelID != 0 {
			s.calls[call.ChannelID] = call
		}
	}
	voices, err := r.list(cachedCallVoiceStatesKey)
	if err != nil {
		return err
	}
	for _, v := range voices {
		if err := s.putVoiceState(0, v); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) restoreCachedMessages(r obj) error {
	if !r.has(CachedMessagesKey) {
		return nil
	}
	var cm map[snowflake.ID][]json.RawMessage
	if err := json.Unmarshal(r[CachedMessagesKey], &cm); err != nil {
		return fmt.Errorf("%s: %w", CachedMessagesKey, err)
	}
	for _, msgs := range cm {
		for _, m := range msgs {
			if err := s.cacheMessage(m); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *State) readyUsers(r obj) error {
	users, err := r.list("users")
	if err != nil {
		return err
	}
	for _, u := range users {
		if _, err := s.upsertUser(u); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) readyRelationships(r obj) error {
	rels, err := r.list("relationships")
	if err != nil {
		return err
	}
	for _, rel := range rels {
		if err := s.putRelationship(rel, false); err != nil {
			return err
		}
	}
	games, err := r.list("game_relationships")
	if err != nil {
		return err
	}
	for _, game := range games {
		if err := s.onGameRelationshipAdd(game); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) restoreGuildChannels(prev *guildState, old map[snowflake.ID]types.Channel) {
	for _, set := range []map[snowflake.ID]struct{}{prev.channels, prev.threads} {
		for id := range set {
			if ch, ok := old[id]; ok {
				s.channels[id] = ch
			}
		}
	}
}

func readyVersioned(r obj, key string, restore func(), put func(json.RawMessage) error) (int64, error) {
	if !r.has(key) {
		return 0, nil
	}
	v, err := parseVersioned(r[key])
	if err != nil {
		return 0, fmt.Errorf("%s: %w", key, err)
	}
	if v.Partial {
		restore()
	}
	for _, e := range v.Entries {
		if err := put(e); err != nil {
			return 0, err
		}
	}
	return int64(v.Version), nil
}

func (s *State) readySettingsProto(r obj) error {
	if !r.has("user_settings_proto") {
		return nil
	}
	var b64 string
	if err := json.Unmarshal(r["user_settings_proto"], &b64); err != nil {
		return fmt.Errorf("user_settings_proto: %w", err)
	}
	p, err := settingsproto.DecodePreloaded(b64)
	if err != nil {
		return err
	}
	s.settings = p
	return nil
}

func (s *State) readyLegacyPresences(r obj) error {
	legacy, err := r.list("presences")
	if err != nil {
		return err
	}
	for _, p := range legacy {
		po, err := parseObj(p)
		if err != nil {
			return err
		}
		if err := s.putPresence(po.id("guild_id"), p); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) putFriendPresences(ps []json.RawMessage) error {
	for _, p := range ps {
		if err := s.putPresence(0, p); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) putChannelList(o obj, key string, guildID snowflake.ID, merge bool) error {
	chans, err := o.list(key)
	if err != nil {
		return err
	}
	for _, c := range chans {
		if _, err := s.putChannel(c, guildID, merge); err != nil {
			return err
		}
	}
	return nil
}

type guildList struct {
	guilds    []json.RawMessage
	members   [][]json.RawMessage
	presences mergedPresences
}

func parseGuildList(r obj) (guildList, error) {
	var gl guildList
	var err error
	if gl.guilds, err = r.list("guilds"); err != nil {
		return gl, err
	}
	if r.has("merged_members") {
		if err := json.Unmarshal(r["merged_members"], &gl.members); err != nil {
			return gl, fmt.Errorf("merged_members: %w", err)
		}
	}
	gl.presences, err = parseMergedPresences(r["merged_presences"])
	return gl, err
}

func (s *State) onReadySupplemental(data json.RawMessage) error {
	r, err := parseObj(data)
	if err != nil {
		return err
	}
	gl, err := parseGuildList(r)
	if err != nil {
		return err
	}
	s.dmActivities = nil
	for _, guild := range s.guilds {
		guild.activityInstances = nil
	}
	s.presences = map[snowflake.ID]map[snowflake.ID]presenceEntry{}
	for i, gr := range gl.guilds {
		if err := s.supplementGuild(gr, at(gl.members, i), at(gl.presences.Guilds, i)); err != nil {
			return err
		}
	}
	if err := s.putFriendPresences(gl.presences.Friends); err != nil {
		return err
	}
	if err := s.putChannelList(r, "lazy_private_channels", 0, false); err != nil {
		return err
	}
	for k, v := range r {
		switch k {
		case "guilds", "merged_members", "merged_presences", "lazy_private_channels", "soundboard_sounds", "game_relationships",
			"calls", cachedCallsKey, cachedCallVoiceStatesKey, cachedDMActivitiesKey, "gateway_seq", "guild_join_requests":
		default:
			s.extra[k] = v
		}
	}
	return nil
}

func (s *State) supplementGuild(raw json.RawMessage, members, presences []json.RawMessage) error {
	o, err := parseObj(raw)
	if err != nil {
		return fmt.Errorf("guild: %w", err)
	}
	g := s.guilds[o.id("id")]
	if g == nil || g.guild.Unavailable {
		return nil
	}
	g.activityInstances, err = decodeList[types.ActivityInstance](o["activity_instances"])
	if err != nil || !o.has("voice_states") {
		return err
	}
	if err := s.putGuildMembersPresences(g.guild.ID, members, presences); err != nil {
		return err
	}
	if err := s.replaceVoiceStates(g, o); err != nil {
		return err
	}
	return s.replaceSounds(g, o["soundboard_sounds"])
}

func (s *State) putGuildMembersPresences(guildID snowflake.ID, members, presences []json.RawMessage) error {
	for _, m := range members {
		if err := s.putMember(guildID, m, nil, false); err != nil {
			return err
		}
	}
	for _, p := range presences {
		if err := s.putPresence(guildID, p); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) ingestGuild(raw json.RawMessage, members, presences []json.RawMessage, prev *guildState) error {
	o, err := parseObj(raw)
	if err != nil {
		return fmt.Errorf("guild: %w", err)
	}
	id := o.id("id")
	if o.boolean("unavailable") {
		return s.markUnavailable(id, o)
	}
	if err := splitGuildSounds(o); err != nil {
		return err
	}
	if prev != nil && !o.has("experiments") && prev.extra.has("experiments") {
		o["experiments"] = prev.extra["experiments"]
	}
	partial := o.str("data_mode") == "partial" && prev != nil
	g := s.startGuild(id, o, prev, partial)
	s.assignGuild(g, o["experiments"])
	if err := s.setGuildProps(g, guildProps(o, prev)); err != nil {
		return err
	}
	if partial {
		err = s.applyPartialUpdates(g, o)
	} else {
		err = s.replaceGuildCollections(g, o)
	}
	if err != nil {
		return err
	}
	if err := s.ingestGuildEntities(g, o); err != nil {
		return err
	}
	inlineM, err := o.list("members")
	if err != nil {
		return err
	}
	inlineP, err := o.list("presences")
	if err != nil {
		return err
	}
	if err := s.putGuildMembersPresences(id, slices.Concat(inlineM, members), slices.Concat(inlineP, presences)); err != nil {
		return err
	}
	return s.replaceSounds(g, o["soundboard_sounds"])
}

func (s *State) startGuild(id snowflake.ID, o obj, prev *guildState, partial bool) *guildState {
	g := newGuildState(id)
	if prev != nil {
		g.members = prev.members
		g.events = prev.events
		g.voice, g.occupancy = prev.voice, prev.occupancy
		g.stageRevocations = prev.stageRevocations
		if partial {
			g.roles, g.emojis, g.stickers = prev.roles, prev.emojis, prev.stickers
			g.channels, g.threads = prev.channels, prev.threads
			g.extra = prev.extra
		} else {
			listed := map[snowflake.ID]bool{}
			chans, _ := o.list("channels")
			for _, c := range chans {
				if co, err := parseObj(c); err == nil {
					listed[co.id("id")] = true
				}
			}
			for cid := range prev.channels {
				if !listed[cid] {
					s.removeChannel(cid)
				}
			}
			for tid := range prev.threads {
				delete(s.channels, tid)
			}
		}
	}
	if _, known := s.guilds[id]; !known {
		s.guildOrder = append(s.guildOrder, id)
	}
	s.guilds[id] = g
	for k, v := range o {
		if !guildOwnKeys[k] {
			g.extra[k] = v
		}
	}
	delete(g.extra, "unavailable")
	return g
}

func guildProps(o obj, prev *guildState) json.RawMessage {
	if o.has("properties") {
		return o["properties"]
	}
	if !o.has("name") && prev != nil && len(prev.guild.Raw) > 0 && !prev.guild.Unavailable {
		return prev.guild.Raw
	}
	legacy := obj{}
	for k, v := range o {
		if !guildOwnKeys[k] || k == "id" {
			legacy[k] = v
		}
	}
	return legacy.raw()
}

func (s *State) ingestGuildEntities(g *guildState, o obj) error {
	if err := s.putChannelList(o, "threads", g.guild.ID, false); err != nil {
		return err
	}
	var err error
	if o.has("guild_scheduled_events") {
		if g.events, err = o.list("guild_scheduled_events"); err != nil {
			return err
		}
	}
	if o.has("stage_instances") {
		instances, err := o.list("stage_instances")
		if err != nil {
			return err
		}
		for _, raw := range instances {
			var event stageEvent
			if err := json.Unmarshal(raw, &event); err != nil {
				return fmt.Errorf("stage instance: %w", err)
			}
			g.putStage(event, raw)
		}
	}
	if err := s.replaceVoiceStates(g, o); err != nil {
		return err
	}
	if g.activityInstances, err = decodeList[types.ActivityInstance](o["activity_instances"]); err != nil {
		return err
	}
	updates, err := o.list("channel_updates")
	if err != nil {
		return err
	}
	for _, u := range updates {
		if err := s.applyChannelUnread(u); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) markUnavailable(id snowflake.ID, o obj) error {
	if err := splitGuildSounds(o); err != nil {
		return err
	}
	delete(o, "soundboard_sounds")
	g := s.guilds[id]
	if g == nil {
		g = newGuildState(id)
		s.guilds[id] = g
		s.guildOrder = append(s.guildOrder, id)
		stub, err := types.Decode[types.Guild](o.raw())
		if err != nil {
			return err
		}
		g.guild = stub
	}
	for k, v := range o {
		if k != "id" {
			g.extra[k] = v
		}
	}
	g.sounds = nil
	g.playableSounds = nil
	g.guild.Unavailable = true
	g.guild.GeoRestricted = o.boolean("geo_restricted")
	return nil
}

func (s *State) setGuildProps(g *guildState, props json.RawMessage) error {
	gd, err := types.Decode[types.Guild](props)
	if err != nil {
		return fmt.Errorf("guild properties: %w", err)
	}
	if gd.ID == 0 {
		gd.ID = g.guild.ID
	}
	if err := gd.ApplyGateway(g.extra.raw()); err != nil {
		return err
	}
	g.guild = gd
	return nil
}

func (s *State) replaceGuildCollections(g *guildState, o obj) error {
	if err := s.putChannelList(o, "channels", g.guild.ID, false); err != nil {
		return err
	}
	var err error
	if o.has("roles") {
		g.roles = map[snowflake.ID]types.Role{}
		if err := g.putRoles(o["roles"]); err != nil {
			return err
		}
	}
	if o.has("emojis") {
		if g.emojis, err = decodeList[types.Emoji](o["emojis"]); err != nil {
			return fmt.Errorf("emojis: %w", err)
		}
	}
	if o.has("stickers") {
		if g.stickers, err = decodeList[types.Sticker](o["stickers"]); err != nil {
			return fmt.Errorf("stickers: %w", err)
		}
	}
	return nil
}

func (s *State) applyPartialUpdates(g *guildState, o obj) error {
	pu, err := o.child("partial_updates")
	if err != nil || pu == nil {
		return err
	}
	if err := s.putChannelList(pu, "channels", g.guild.ID, false); err != nil {
		return err
	}
	del, err := pu.list("deleted_channel_ids")
	if err != nil {
		return err
	}
	for _, cid := range idList(del) {
		s.removeChannel(cid)
	}
	if pu.has("roles") {
		if err := g.putRoles(pu["roles"]); err != nil {
			return err
		}
	}
	del, err = pu.list("deleted_role_ids")
	if err != nil {
		return err
	}
	for _, rid := range idList(del) {
		delete(g.roles, rid)
	}
	emojis, err := decodeList[types.Emoji](pu["emojis"])
	if err != nil {
		return err
	}
	del, err = pu.list("deleted_emoji_ids")
	if err != nil {
		return err
	}
	g.emojis = upsertByID(g.emojis, emojis, idList(del), func(e types.Emoji) snowflake.ID {
		if e.ID == nil {
			return 0
		}
		return *e.ID
	})
	stickers, err := decodeList[types.Sticker](pu["stickers"])
	if err != nil {
		return err
	}
	del, err = pu.list("deleted_sticker_ids")
	if err != nil {
		return err
	}
	g.stickers = upsertByID(g.stickers, stickers, idList(del), func(st types.Sticker) snowflake.ID { return st.ID })
	return nil
}

func (s *State) replaceVoiceStates(g *guildState, o obj) error {
	if !o.has("voice_states") {
		return nil
	}
	vs, err := o.list("voice_states")
	if err != nil {
		return err
	}
	g.voice = make(map[snowflake.ID]types.VoiceState, len(vs))
	g.occupancy = nil
	for _, v := range vs {
		if err := s.putVoiceState(g.guild.ID, v); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) applyChannelUnread(raw json.RawMessage) error {
	u, err := parseObj(raw)
	if err != nil {
		return err
	}
	kv := map[string]any{}
	if v, ok := u["last_message_id"]; ok {
		kv["last_message_id"] = v
	}
	if v, ok := u["last_pin_timestamp"]; ok {
		kv["last_pin_timestamp"] = v
	}
	if len(kv) == 0 {
		return nil
	}
	return s.patchChannel(u.id("id"), kv)
}

func (g *guildState) putRoles(raw json.RawMessage) error {
	roles, err := decodeList[types.Role](raw)
	if err != nil {
		return fmt.Errorf("roles: %w", err)
	}
	for _, r := range roles {
		g.roles[r.ID] = r
	}
	return nil
}

type mergedPresences struct {
	Friends []json.RawMessage   `json:"friends"`
	Guilds  [][]json.RawMessage `json:"guilds"`
}

func parseMergedPresences(raw json.RawMessage) (mergedPresences, error) {
	var mp mergedPresences
	if isNull(raw) {
		return mp, nil
	}
	if err := json.Unmarshal(raw, &mp); err != nil {
		return mp, fmt.Errorf("merged_presences: %w", err)
	}
	return mp, nil
}

type versioned struct {
	Entries []json.RawMessage `json:"entries"`
	Partial bool              `json:"partial"`
	Version types.FlexInt     `json:"version"`
}

func parseVersioned(raw json.RawMessage) (versioned, error) {
	var v versioned
	if isNull(raw) {
		return v, nil
	}
	if raw[0] == '[' {
		err := json.Unmarshal(raw, &v.Entries)
		return v, err
	}
	err := json.Unmarshal(raw, &v)
	return v, err
}

func at[T any](l [][]T, i int) []T {
	if i < len(l) {
		return l[i]
	}
	return nil
}

func decodeList[T any](raw json.RawMessage) ([]T, error) {
	if isNull(raw) {
		return nil, nil
	}
	var l []T
	err := json.Unmarshal(raw, &l)
	return l, err
}

func upsertByID[T any](list, writes []T, deletes []snowflake.ID, key func(T) snowflake.ID) []T {
	drop := map[snowflake.ID]bool{}
	for _, d := range deletes {
		drop[d] = true
	}
	idx := map[snowflake.ID]int{}
	out := make([]T, 0, len(list)+len(writes))
	for _, v := range list {
		if drop[key(v)] {
			continue
		}
		idx[key(v)] = len(out)
		out = append(out, v)
	}
	for _, w := range writes {
		if i, ok := idx[key(w)]; ok {
			out[i] = w
			continue
		}
		idx[key(w)] = len(out)
		out = append(out, w)
	}
	return out
}
