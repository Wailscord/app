package state

import (
	"encoding/json"
	"fmt"
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) onGuildCreate(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	id := o.id("id")
	if err := s.ingestGuild(data, nil, nil, s.guilds[id]); err != nil {
		return err
	}
	s.identityChanged(id)
	return nil
}

func (s *State) onGuildUpdate(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	g := s.guilds[o.id("id")]
	if g == nil {
		return nil
	}
	if o.boolean("unavailable") {
		return s.markUnavailable(g.guild.ID, o)
	}
	if err := splitGuildSounds(o); err != nil {
		return err
	}
	patch := obj{}
	for k, v := range o {
		switch k {
		case "roles", "emojis", "stickers", "soundboard_sounds", "guild_id":
		default:
			patch[k] = v
		}
	}
	for _, k := range []string{"premium_subscription_count", "member_count", "joined_at", "geo_restricted"} {
		if v, ok := o[k]; ok {
			g.extra[k] = v
		}
	}
	props, err := types.MergeRaw(g.guild.Raw, patch.raw())
	if err != nil {
		return err
	}
	if err := s.setGuildProps(g, props); err != nil {
		return err
	}
	err = s.replaceGuildCollections(g, obj{"roles": o["roles"], "emojis": o["emojis"], "stickers": o["stickers"]}.present())
	s.pruneSounds(g)
	if err != nil {
		return err
	}
	if o.has("roles") {
		s.identityChanged(g.guild.ID)
	}
	return s.replaceSounds(g, o["soundboard_sounds"])
}

func (o obj) present() obj {
	out := obj{}
	for k, v := range o {
		if !isNull(v) {
			out[k] = v
		}
	}
	return out
}

func (s *State) onGuildDelete(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	id := o.id("id")
	if o.boolean("unavailable") {
		return s.markUnavailable(id, o)
	}
	delete(s.joinRequests, id)
	g := s.guilds[id]
	if g == nil {
		return nil
	}
	for cid := range g.channels {
		s.removeChannel(cid)
	}
	for cid := range g.threads {
		s.removeChannel(cid)
	}
	delete(s.guilds, id)
	if len(s.relationshipWatches) != 0 {
		for uid := range s.presences[id] {
			s.relationshipChanged(uid, false)
		}
	}
	delete(s.presences, id)
	delete(s.memberLists, id)
	s.guildOrder = slices.DeleteFunc(s.guildOrder, func(x snowflake.ID) bool { return x == id })
	return nil
}

func (s *State) onRoleUpsert(data json.RawMessage) error {
	var p struct {
		GuildID snowflake.ID `json:"guild_id"`
		Role    types.Role   `json:"role"`
	}
	if err := json.Unmarshal(data, &p); err != nil {
		return err
	}
	if g := s.guilds[p.GuildID]; g != nil {
		g.roles[p.Role.ID] = p.Role
		s.identityChanged(p.GuildID)
		s.pruneSounds(g)
	}
	return nil
}

func (s *State) onRoleDelete(data json.RawMessage) error {
	var p struct {
		GuildID snowflake.ID `json:"guild_id"`
		RoleID  snowflake.ID `json:"role_id"`
	}
	if err := json.Unmarshal(data, &p); err != nil {
		return err
	}
	if g := s.guilds[p.GuildID]; g != nil {
		delete(g.roles, p.RoleID)
		s.identityChanged(p.GuildID)
		s.pruneSounds(g)
	}
	return nil
}

func (s *State) onEmojisUpdate(data json.RawMessage) error {
	return s.replaceGuildKey(data, "emojis")
}

func (s *State) onStickersUpdate(data json.RawMessage) error {
	return s.replaceGuildKey(data, "stickers")
}

func (s *State) replaceGuildKey(data json.RawMessage, key string) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	g := s.guilds[o.id("guild_id")]
	if g == nil {
		return nil
	}
	return s.replaceGuildCollections(g, obj{key: o[key]}.present())
}

func (s *State) onUserCarrier(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	_, err = s.upsertUser(o["user"])
	return err
}

func (s *State) onScheduledEventUpsert(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	g := s.guilds[o.id("guild_id")]
	if g == nil {
		return nil
	}
	if o.has("creator") {
		if _, err := s.upsertUser(o["creator"]); err != nil {
			return err
		}
	}
	id := o.id("id")
	for i, e := range g.events {
		eo, err := parseObj(e)
		if err != nil {
			return fmt.Errorf("cached entry: %w", err)
		}
		if eo.id("id") == id {
			g.events[i] = data
			return nil
		}
	}
	g.events = append(g.events, data)
	return nil
}

func (s *State) onScheduledEventDelete(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	g := s.guilds[o.id("guild_id")]
	if g == nil {
		return nil
	}
	id := o.id("id")
	g.events = slices.DeleteFunc(g.events, func(e json.RawMessage) bool {
		eo, err := parseObj(e)
		return err == nil && eo.id("id") == id
	})
	return nil
}

func (s *State) onEventExceptionUpsert(data json.RawMessage) error {
	return s.applyEventException(data, false)
}

func (s *State) onEventExceptionDelete(data json.RawMessage) error {
	return s.applyEventException(data, true)
}

func (s *State) applyEventException(data json.RawMessage, remove bool) error {
	var key struct {
		GuildID     snowflake.ID `json:"guild_id"`
		EventID     snowflake.ID `json:"event_id"`
		ExceptionID snowflake.ID `json:"event_exception_id"`
	}
	if err := json.Unmarshal(data, &key); err != nil {
		return err
	}
	g := s.guilds[key.GuildID]
	if g == nil || key.EventID == 0 || key.ExceptionID == 0 {
		return nil
	}
	const field = "guild_scheduled_event_exceptions"
	for i, raw := range g.events {
		event, err := parseObj(raw)
		if err != nil {
			return fmt.Errorf("cached event: %w", err)
		}
		if event.id("id") != key.EventID || event.id("guild_id") != key.GuildID {
			continue
		}
		exceptions, err := event.list(field)
		if err != nil {
			return err
		}
		j := 0
		for ; j < len(exceptions); j++ {
			var current struct {
				ID snowflake.ID `json:"event_exception_id"`
			}
			if err := json.Unmarshal(exceptions[j], &current); err != nil {
				return fmt.Errorf("cached event exception: %w", err)
			}
			if current.ID == key.ExceptionID {
				break
			}
		}
		switch {
		case remove && j == len(exceptions):
			return nil
		case remove:
			exceptions = slices.Delete(exceptions, j, j+1)
		case j == len(exceptions):
			exceptions = append(exceptions, data)
		default:
			exceptions[j] = data
		}
		if err := event.set(field, exceptions); err != nil {
			return err
		}
		g.events[i] = event.raw()
		return nil
	}
	return nil
}

type stageEvent struct {
	ID        snowflake.ID `json:"id"`
	GuildID   snowflake.ID `json:"guild_id"`
	ChannelID snowflake.ID `json:"channel_id"`
}

type stageInstance struct {
	json.RawMessage
	id snowflake.ID
}

func (g *guildState) putStage(event stageEvent, data json.RawMessage) {
	if event.ID == 0 || event.ChannelID == 0 || event.GuildID != g.guild.ID {
		return
	}
	if g.stageInstances == nil {
		g.stageInstances = make(map[snowflake.ID]stageInstance)
	}
	g.stageInstances[event.ChannelID] = stageInstance{data, event.ID}
}

func (s *State) onStageInstanceCreate(data json.RawMessage) error {
	var event stageEvent
	if err := json.Unmarshal(data, &event); err != nil {
		return err
	}
	if g := s.guilds[event.GuildID]; g != nil {
		g.putStage(event, data)
	}
	return nil
}

func (s *State) onStageInstanceUpdate(data json.RawMessage) error {
	var event stageEvent
	if err := json.Unmarshal(data, &event); err != nil {
		return err
	}
	if g := s.guilds[event.GuildID]; g != nil {
		current, ok := g.stageInstances[event.ChannelID]
		if !ok || current.id != event.ID {
			return nil
		}
		merged, err := types.MergeRaw(current.RawMessage, data)
		if err != nil {
			return err
		}
		g.putStage(event, merged)
	}
	return nil
}

func (s *State) onStageInstanceDelete(data json.RawMessage) error {
	var event stageEvent
	if err := json.Unmarshal(data, &event); err != nil {
		return err
	}
	if g := s.guilds[event.GuildID]; g != nil && g.stageInstances[event.ChannelID].id == event.ID {
		delete(g.stageInstances, event.ChannelID)
	}
	return nil
}
