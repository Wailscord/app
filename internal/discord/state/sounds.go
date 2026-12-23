package state

import (
	"bytes"
	"encoding/json"
	"maps"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) ExpressionPermissions(guildID snowflake.ID) (snowflake.ID, types.Permissions) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.me.ID, s.expressionPermissions(s.guilds[guildID])
}

func (s *State) expressionPermissions(g *guildState) types.Permissions {
	if !s.accountCanViewGuild(g) {
		return 0
	}
	const access = types.PermCreateGuildExpressions | types.PermManageGuildExpressions
	return s.basePerms(g, s.me.ID, nil) & access
}

func (s *State) SoundJSON(guildID, soundID snowflake.ID) (json.RawMessage, snowflake.ID) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guildID]
	if g == nil || g.guild.ID != guildID || g.sounds[soundID] == nil || s.expressionPermissions(g) == 0 {
		return nil, 0
	}
	return g.sounds[soundID].raw(), s.me.ID
}

func (s *State) GuildSounds(guildID snowflake.ID) ([]types.ExpressionSummary, snowflake.ID) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	g := s.guilds[guildID]
	if g == nil || g.guild.ID != guildID || len(g.sounds) == 0 || s.expressionPermissions(g) == 0 {
		return nil, 0
	}
	rows := make([]types.ExpressionSummary, 0, len(g.sounds))
	for id, sound := range g.sounds {
		name := sound.str("name")
		if name == "" {
			continue
		}
		row := types.ExpressionSummary{
			ID: id, GuildID: guildID, Kind: "sound", Name: name,
			Available: !sound.has("available") || sound.boolean("available"),
		}
		if sound.has("volume") {
			var volume float64
			if json.Unmarshal(sound["volume"], &volume) == nil && volume >= 0 && volume <= 1 {
				row.Volume = &volume
			}
		}
		rows = append(rows, row)
	}
	return rows, s.me.ID
}

func (s *State) pruneSounds(g *guildState) {
	if !s.accountCanViewGuild(g) {
		g.playableSounds = nil
	}
	if len(g.sounds) != 0 && s.expressionPermissions(g) == 0 {
		g.sounds = nil
	}
}

func splitGuildSounds(o obj) error {
	if !bytes.Contains(o["properties"], []byte(`"soundboard_sounds"`)) {
		return nil
	}
	props, err := o.child("properties")
	if err != nil {
		return err
	}
	if raw, ok := props["soundboard_sounds"]; ok {
		if !o.has("soundboard_sounds") {
			o["soundboard_sounds"] = raw
		}
		delete(props, "soundboard_sounds")
		o["properties"] = props.raw()
	}
	return nil
}

func (s *State) onSounds(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	guildID := o.id("guild_id")
	g := s.guilds[guildID]
	if guildID == 0 || g == nil || g.guild.ID != guildID {
		return nil
	}
	return s.replaceSounds(g, o["soundboard_sounds"])
}

func (s *State) replaceSounds(g *guildState, raw json.RawMessage) error {
	if isNull(raw) || !s.accountCanViewGuild(g) {
		return nil
	}
	sounds, err := decodeList[obj](raw)
	if err != nil {
		return err
	}
	g.sounds = nil
	g.playableSounds = nil
	metadata := s.expressionPermissions(g) != 0
	for _, sound := range sounds {
		if err := g.putSound(sound, metadata); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) onSoundUpsert(data json.RawMessage) error {
	sound, err := parseObj(data)
	if err != nil {
		return err
	}
	g := s.guilds[sound.id("guild_id")]
	if !s.accountCanViewGuild(g) {
		return nil
	}
	return g.putSound(sound, s.expressionPermissions(g) != 0)
}

func (g *guildState) putSound(sound obj, metadata bool) error {
	id := sound.id("sound_id")
	_, scoped := sound["guild_id"]
	if id == 0 || g.guild.ID == 0 || scoped && sound.id("guild_id") != g.guild.ID {
		return nil
	}
	if g.playableSounds == nil {
		g.playableSounds = make(map[snowflake.ID]bool)
	}
	if _, known := g.playableSounds[id]; !known || sound.has("available") {
		g.playableSounds[id] = !sound.has("available") || sound.boolean("available")
	}
	if !metadata {
		return nil
	}
	if err := sound.set("guild_id", g.guild.ID); err != nil {
		return err
	}
	if err := sound.set("sound_id", id); err != nil {
		return err
	}
	if old := g.sounds[id]; old != nil {
		maps.Copy(old, sound)
		if userID := sound.id("user_id"); userID != 0 {
			if user, err := old.child("user"); err != nil || user.id("id") != userID {
				delete(old, "user")
			}
		}
		return nil
	}
	if g.sounds == nil {
		g.sounds = make(map[snowflake.ID]obj)
	}
	g.sounds[id] = sound
	return nil
}

func (s *State) onSoundDelete(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	if g := s.guilds[o.id("guild_id")]; g != nil {
		id := o.id("sound_id")
		delete(g.sounds, id)
		delete(g.playableSounds, id)
	}
	return nil
}
