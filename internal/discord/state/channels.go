package state

import (
	"encoding/json"
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) onChannelCreate(data json.RawMessage) error {
	_, err := s.putChannel(data, 0, false)
	return err
}

func (s *State) onChannelUpdate(data json.RawMessage) error {
	_, err := s.putChannel(data, 0, true)
	return err
}

func (s *State) onChannelDelete(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	cid := o.id("id")
	s.removeChannel(cid)
	s.removeCall(cid, false)
	return nil
}

func (s *State) onRecipientAdd(data json.RawMessage) error {
	return s.editRecipients(data, true)
}

func (s *State) onRecipientRemove(data json.RawMessage) error {
	return s.editRecipients(data, false)
}

func (s *State) editRecipients(data json.RawMessage, add bool) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	uid, err := s.upsertUser(o["user"])
	if err != nil {
		return err
	}
	cid := o.id("channel_id")
	ch, ok := s.channels[cid]
	if !ok || !ch.IsPrivate() {
		return nil
	}
	ids := slices.DeleteFunc(slices.Clone(ch.RecipientIDs), func(x snowflake.ID) bool { return x == uid })
	if add {
		ids = append(ids, uid)
	}
	return s.patchChannel(cid, map[string]any{"recipient_ids": ids})
}

func (s *State) onPinsUpdate(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	return s.patchChannel(o.id("channel_id"), map[string]any{"last_pin_timestamp": rawOrNull(o["last_pin_timestamp"])})
}

type voiceChannelInfo struct {
	ID             snowflake.ID   `json:"id"`
	Status         *string        `json:"status"`
	VoiceStartTime *types.FlexInt `json:"voice_start_time"`
}

func (s *State) onChannelInfo(data json.RawMessage) error {
	var event struct {
		GuildID  snowflake.ID       `json:"guild_id"`
		Channels []voiceChannelInfo `json:"channels"`
	}
	if err := json.Unmarshal(data, &event); err != nil {
		return err
	}
	g := s.guilds[event.GuildID]
	if g == nil || event.Channels == nil {
		return nil
	}
	listed := make(map[snowflake.ID]voiceChannelInfo, len(event.Channels))
	for _, info := range event.Channels {
		listed[info.ID] = info
	}
	for id := range g.channels {
		if err := s.patchVoiceInfo(event.GuildID, id, listed[id], ""); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) onVoiceChannelStatus(data json.RawMessage) error {
	return s.onVoiceChannelField(data, "status")
}

func (s *State) onVoiceChannelStartTime(data json.RawMessage) error {
	return s.onVoiceChannelField(data, "voice_start_time")
}

func (s *State) onVoiceChannelField(data json.RawMessage, field string) error {
	var event struct {
		GuildID snowflake.ID `json:"guild_id"`
		voiceChannelInfo
	}
	if err := json.Unmarshal(data, &event); err != nil {
		return err
	}
	return s.patchVoiceInfo(event.GuildID, event.ID, event.voiceChannelInfo, field)
}

func (s *State) patchVoiceInfo(gid, id snowflake.ID, info voiceChannelInfo, field string) error {
	ch := s.channels[id]
	if gid == 0 || ch.GuildID != gid || ch.Type != types.ChannelGuildVoice {
		return nil
	}
	status := (field == "" || field == "status") && !equalOptional(ch.Status, info.Status)
	start := (field == "" || field == "voice_start_time") && !equalOptional(ch.VoiceStartTime, info.VoiceStartTime)
	if !status && !start {
		return nil
	}
	kv := map[string]any{}
	if status {
		kv["status"] = info.Status
	}
	if start {
		kv["voice_start_time"] = info.VoiceStartTime
	}
	return s.patchChannel(id, kv)
}

func equalOptional[T comparable](a, b *T) bool {
	return a == b || a != nil && b != nil && *a == *b
}

func rawOrNull(v json.RawMessage) json.RawMessage {
	if v == nil {
		return json.RawMessage("null")
	}
	return v
}

func (s *State) onThreadUpsert(data json.RawMessage) error {
	_, err := s.putChannel(data, 0, true)
	return err
}

func (s *State) onThreadListSync(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	gid := o.id("guild_id")
	g := s.guilds[gid]
	if g == nil {
		return nil
	}
	parents, err := o.list("channel_ids")
	if err != nil {
		return err
	}
	scope := make(map[snowflake.ID]bool, len(parents))
	for _, id := range idList(parents) {
		scope[id] = true
	}
	threads, err := o.list("threads")
	if err != nil {
		return err
	}
	listed := make(map[snowflake.ID]bool, len(threads))
	for _, raw := range threads {
		ch, err := s.putChannel(raw, gid, false)
		if err != nil {
			return err
		}
		listed[ch.ID] = true
	}
	for id := range g.threads {
		ch := s.channels[id]
		if listed[id] || ch.Archived() {
			continue
		}
		if !o.has("channel_ids") || ch.ParentID != nil && scope[*ch.ParentID] {
			s.removeChannel(id)
		}
	}
	members, err := o.list("members")
	if err != nil {
		return err
	}
	for _, m := range members {
		member, err := parseObj(m)
		if err != nil {
			return err
		}
		id := member.id("id")
		if listed[id] {
			if err := s.setThreadMember(id, member); err != nil {
				return err
			}
		}
	}
	msgs, err := o.list("most_recent_messages")
	if err != nil {
		return err
	}
	for _, m := range msgs {
		if err := s.cacheMessage(m); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) onThreadMemberUpdate(data json.RawMessage) error {
	m, err := parseObj(data)
	if err != nil {
		return err
	}
	return s.setThreadMember(m.id("id"), m)
}

func (s *State) setThreadMember(tid snowflake.ID, m obj) error {
	ch := s.channels[tid]
	if !ch.IsThread() || m.has("user_id") && m.id("user_id") != s.me.ID {
		return nil
	}
	if m.has("id") && m.id("id") != tid || m.has("guild_id") && m.id("guild_id") != ch.GuildID {
		return nil
	}
	delete(m, "guild_id")
	delete(m, "member")
	delete(m, "presence")
	return s.patchChannel(tid, map[string]any{"member": m.raw()})
}

func (s *State) onThreadMembersUpdate(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	tid, gid := o.id("id"), o.id("guild_id")
	ch := s.channels[tid]
	if !ch.IsThread() || ch.GuildID != gid {
		return nil
	}
	kv := map[string]any{}
	if v, ok := o["member_count"]; ok {
		kv["member_count"] = v
	}
	if v, ok := o["member_ids_preview"]; ok {
		kv["member_ids_preview"] = v
	}
	removed, err := o.list("removed_member_ids")
	if err != nil {
		return err
	}
	removedIDs := idList(removed)
	if _, supplied := o["member_ids_preview"]; !supplied && len(removedIDs) > 0 {
		wasRemoved := func(id snowflake.ID) bool { return slices.Contains(removedIDs, id) }
		if slices.ContainsFunc(ch.MemberIDsPreview, wasRemoved) {
			kv["member_ids_preview"] = slices.DeleteFunc(slices.Clone(ch.MemberIDsPreview), wasRemoved)
		}
	}
	if slices.Contains(removedIDs, s.me.ID) {
		kv["member"] = nil
	}
	if err := s.patchChannel(tid, kv); err != nil {
		return err
	}
	added, err := o.list("added_members")
	if err != nil {
		return err
	}
	for _, a := range added {
		if err := s.putListItemMember(gid, a); err != nil {
			return err
		}
		member, err := parseObj(a)
		if err != nil {
			return err
		}
		if member.id("user_id") == s.me.ID {
			if err := s.setThreadMember(tid, member); err != nil {
				return err
			}
		}
	}
	return nil
}
