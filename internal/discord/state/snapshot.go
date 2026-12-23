package state

import (
	"cmp"
	"encoding/json"
	"fmt"
	"maps"
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
)

const CachedMessagesKey = "cached_messages"

const (
	cachedDMActivitiesKey    = "cached_dm_activities"
	cachedCallsKey           = "cached_calls"
	cachedCallVoiceStatesKey = "cached_call_voice_states"
)

func (s *State) Snapshot() (json.RawMessage, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	doc := map[string]any{}
	for k, v := range s.extra {
		doc[k] = v
	}
	if s.gatewaySeq != 0 {
		doc["gateway_seq"] = s.gatewaySeq
	}
	if s.me.ID != 0 {
		doc["user"] = s.me.Raw
	}
	doc["users"] = s.snapshotUsers()

	guilds := make([]json.RawMessage, 0, len(s.guildOrder))
	members := make([][]types.Member, 0, len(s.guildOrder))
	presences := make([][]types.Presence, 0, len(s.guildOrder))
	for _, id := range s.guildOrder {
		g := s.guilds[id]
		raw, err := s.snapshotGuild(g)
		if err != nil {
			return nil, err
		}
		guilds = append(guilds, raw)
		members = append(members, sortedValues(g.members))
		presences = append(presences, s.snapshotPresences(id))
	}
	doc["guilds"] = guilds
	doc["guild_join_requests"] = sortedValues(s.joinRequests)
	doc["merged_members"] = members
	doc["merged_presences"] = map[string]any{"friends": s.snapshotPresences(0), "guilds": presences}
	doc["presences"] = []any{}

	var private []types.Channel
	for _, id := range slices.Sorted(maps.Keys(s.channels)) {
		if ch := s.channels[id]; ch.IsPrivate() {
			private = append(private, ch)
		}
	}
	doc["private_channels"] = nonNil(private)
	doc[cachedCallsKey] = sortedValues(s.calls)
	if len(s.dmActivities) > 0 {
		doc[cachedDMActivitiesKey] = s.dmActivities
	}
	doc[cachedCallVoiceStatesKey] = nonNil(sortedValues(s.callVoice))
	doc["relationships"] = nonNil(sortedValues(s.relationships))
	games := make([]json.RawMessage, 0, len(s.gameRelationships))
	for _, k := range slices.SortedFunc(maps.Keys(s.gameRelationships), func(a, b gameRelationshipKey) int {
		return cmp.Or(cmp.Compare(a.User, b.User), cmp.Compare(a.Application, b.Application))
	}) {
		games = append(games, s.gameRelationships[k])
	}
	doc["game_relationships"] = games
	doc["read_state"] = map[string]any{
		"entries": s.snapshotReadStates(),
		"partial": false,
		"version": s.readStateVersion,
	}
	doc["user_guild_settings"] = map[string]any{
		"entries": nonNil(sortedValues(s.guildSettings)),
		"partial": false,
		"version": s.guildSettingsVersion,
	}
	if s.settings != nil {
		b64, err := settingsproto.Encode(s.settings)
		if err != nil {
			return nil, fmt.Errorf("snapshot settings: %w", err)
		}
		doc["user_settings_proto"] = b64
	}
	doc[CachedMessagesKey] = s.snapshotMessages()
	return json.Marshal(doc)
}

func (s *State) snapshotUsers() []types.User {
	return nonNil(sortedValues(s.users))
}

func (s *State) snapshotPresences(guildID snowflake.ID) []types.Presence {
	b := s.presences[guildID]
	out := make([]types.Presence, 0, len(b))
	for _, id := range slices.Sorted(maps.Keys(b)) {
		out = append(out, b[id].p)
	}
	return out
}

func (s *State) snapshotReadStates() []types.ReadState {
	keys := slices.SortedFunc(maps.Keys(s.readStates), func(a, b readStateKey) int {
		return cmp.Or(cmp.Compare(a.typ, b.typ), cmp.Compare(a.id, b.id))
	})
	out := make([]types.ReadState, 0, len(keys))
	for _, k := range keys {
		out = append(out, s.readStates[k])
	}
	return out
}

func (s *State) snapshotMessages() map[snowflake.ID][]types.Message {
	out := make(map[snowflake.ID][]types.Message, len(s.messages))
	for id, c := range s.messages {
		if len(c.ids) == 0 || !s.canReadHistory(id) {
			continue
		}
		msgs := make([]types.Message, 0, len(c.ids))
		for i := len(c.ids) - 1; i >= 0; i-- {
			msgs = append(msgs, c.byID[c.ids[i]])
		}
		out[id] = msgs
	}
	return out
}

func (s *State) snapshotGuild(g *guildState) (json.RawMessage, error) {
	o := obj{}
	for k, v := range g.extra {
		o[k] = v
	}
	if err := o.set("id", g.guild.ID); err != nil {
		return nil, err
	}
	if g.guild.Unavailable {
		o["unavailable"] = json.RawMessage("true")
		return o.raw(), nil
	}
	var chans, threads []types.Channel
	for id := range g.channels {
		chans = append(chans, s.channels[id])
	}
	for id := range g.threads {
		if ch := s.channels[id]; !ch.Archived() {
			threads = append(threads, ch)
		}
	}
	sortChannels(chans)
	sortChannels(threads)
	set := map[string]any{
		"properties":             g.guild.Raw,
		"data_mode":              "full",
		"channels":               nonNil(chans),
		"threads":                nonNil(threads),
		"roles":                  nonNil(sortedRoles(g)),
		"emojis":                 nonNil(g.emojis),
		"stickers":               nonNil(g.stickers),
		"guild_scheduled_events": nonNil(g.events),
		"stage_instances":        sortedValues(g.stageInstances),
		"voice_states":           nonNil(sortedValues(g.voice)),
		"activity_instances":     nonNil(g.activityInstances),
	}
	for k, v := range set {
		if err := o.set(k, v); err != nil {
			return nil, err
		}
	}
	return o.raw(), nil
}

func sortedValues[V any](m map[snowflake.ID]V) []V {
	out := make([]V, 0, len(m))
	for _, k := range slices.Sorted(maps.Keys(m)) {
		out = append(out, m[k])
	}
	return out
}

func nonNil[T any](l []T) []T {
	if l == nil {
		return []T{}
	}
	return l
}
