package state

import (
	"encoding/json"
	"fmt"
	"slices"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

var selfMentionableSystem = []int{46}

const (
	mentionOnAllMessages = 1 << 5
	lowImportance        = 1 << 2
)

func (s *State) putReadState(raw json.RawMessage) error {
	rs, err := types.Decode[types.ReadState](raw)
	if err != nil {
		return fmt.Errorf("read state: %w", err)
	}
	s.readStates[readStateKey{rs.ReadStateType, rs.ID}] = rs
	return nil
}

func (s *State) patchReadState(typ int, id snowflake.ID, kv map[string]any) error {
	key := readStateKey{typ, id}
	base := s.readStates[key].Raw
	if base == nil {
		init := map[string]any{"id": id}
		if typ != types.ReadStateChannel {
			init["read_state_type"] = typ
		}
		var err error
		if base, err = types.SetRawKeys(nil, init); err != nil {
			return err
		}
	}
	out, err := types.SetRawKeys(base, kv)
	if err != nil {
		return err
	}
	return s.putReadState(out)
}

func (s *State) onMessageAck(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	id := o.id("channel_id")
	kv := map[string]any{"last_message_id": o["message_id"]}
	if o.has("mention_count") {
		kv["mention_count"] = o["mention_count"]
	} else {
		kv["mention_count"] = 0
	}
	if o.has("flags") {
		kv["flags"] = o["flags"]
	} else if o.boolean("manual") || o.integer("mention_count") == 0 {
		s.clearLowImportance(id, kv)
	}
	if v := o.integer("version"); v > s.readStateVersion {
		s.readStateVersion = v
	}
	return s.patchReadState(types.ReadStateChannel, id, kv)
}

func (s *State) clearLowImportance(id snowflake.ID, kv map[string]any) {
	flags := s.readStates[readStateKey{types.ReadStateChannel, id}].Flags
	if flags&lowImportance != 0 {
		kv["flags"] = flags &^ lowImportance
	}
}

func (s *State) onPinsAck(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	return s.patchReadState(types.ReadStateChannel, o.id("channel_id"),
		map[string]any{"last_pin_timestamp": rawOrNull(o["timestamp"])})
}

func (s *State) onFeatureAck(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	return s.patchReadState(int(o.integer("ack_type")), o.id("resource_id"),
		map[string]any{"last_acked_id": o["entity_id"], "badge_count": 0})
}

func (s *State) onNonChannelAck(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	return s.patchReadState(int(o.integer("ack_type")), s.me.ID,
		map[string]any{"last_acked_id": o["entity_id"], "badge_count": 0})
}

func (s *State) noteIncomingMessage(m *types.Message, ch *types.Channel) error {
	if m.Author.ID == s.me.ID && !slices.Contains(selfMentionableSystem, m.Type) {
		kv := map[string]any{"last_message_id": m.ID, "mention_count": 0}
		s.clearLowImportance(m.ChannelID, kv)
		return s.patchReadState(types.ReadStateChannel, m.ChannelID, kv)
	}
	rel := s.relationships[m.Author.ID]
	if rel.Type == types.RelationshipBlocked || rel.UserIgnored {
		return nil
	}
	const recipientRemove = 2
	if ch.Type == types.ChannelGroupDM && m.Type == recipientRemove {
		return nil
	}
	g := s.guilds[ch.GuildID]

	settings := s.guildSettings[ch.GuildID]
	high := s.mentionsMe(m, g, &settings) || ch.IsPrivate() &&
		!s.muteActive(settings.Muted, settings.MuteConfig) && !s.channelMuted(settings.overrides[ch.ID])
	if !high && (s.notificationFlags&mentionOnAllMessages == 0 || !s.allMessages(ch, g, &settings)) {
		return nil
	}
	rs := s.readStates[readStateKey{types.ReadStateChannel, m.ChannelID}]
	kv := map[string]any{"mention_count": rs.MentionCount + 1}
	if high {
		s.clearLowImportance(m.ChannelID, kv)
	} else if rs.MentionCount == 0 {
		kv["flags"] = rs.Flags | lowImportance
	}
	return s.patchReadState(types.ReadStateChannel, m.ChannelID, kv)
}

func (s *State) mentionsMe(m *types.Message, g *guildState, settings *guildSettings) bool {
	for i := range m.Mentions {
		if m.Mentions[i].ID == s.me.ID {
			return true
		}
	}
	if m.MentionEveryone && !settings.SuppressEveryone {
		return true
	}
	if len(m.MentionRoles) == 0 || settings.SuppressRoles || g == nil {
		return false
	}
	roles := g.members[s.me.ID].Roles
	for _, r := range m.MentionRoles {
		if slices.Contains(roles, r) {
			return true
		}
	}
	return false
}

func (s *State) allMessages(ch *types.Channel, g *guildState, settings *guildSettings) bool {
	if ch.IsPrivate() || ch.Type == types.ChannelGuildVoice || ch.Type == types.ChannelGuildStageVoice {
		return false
	}
	thread := ch.IsThread()
	if thread {
		const (
			allMessages  = 2
			onlyMentions = 4
			noMessages   = 8
		)
		if ch.Member == nil || ch.Member.Flags == nil {
			return false
		}
		flags := *ch.Member.Flags
		if flags&allMessages != 0 {
			return true
		}
		if flags&(onlyMentions|noMessages) != 0 || ch.ParentID == nil || s.muteActive(settings.Muted, settings.MuteConfig) {
			return false
		}
		parent, ok := s.channels[*ch.ParentID]
		if !ok {
			return false
		}
		ch = &parent
	}
	own := settings.overrides[ch.ID]
	if s.channelMuted(own) {
		return false
	}
	var category *types.ChannelOverride
	if ch.ParentID != nil {
		category = settings.overrides[*ch.ParentID]
		if thread && s.channelMuted(category) {
			return false
		}
	}
	for _, override := range []*types.ChannelOverride{own, category} {
		if override != nil && override.MessageNotifications != types.MessageNotificationsInherit {
			return override.MessageNotifications == 0
		}
	}
	if settings.GuildID != nil && settings.MessageNotifications != types.MessageNotificationsInherit {
		return settings.MessageNotifications == 0
	}
	return g.guild.DefaultMessageNotifications == 0
}

func (s *State) channelMuted(override *types.ChannelOverride) bool {
	return override != nil && s.muteActive(override.Muted, override.MuteConfig)
}

func (s *State) muteActive(muted bool, config json.RawMessage) bool {
	if !muted || isNull(config) {
		return muted
	}
	var mute struct {
		End *time.Time `json:"end_time"`
	}
	return json.Unmarshal(config, &mute) == nil && (mute.End == nil || mute.End.After(s.now()))
}
