package state

import (
	"encoding/json"
	"errors"
	"fmt"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

var presenceUserKeys = []string{"username", "avatar", "global_name", "discriminator", "bot", "primary_guild"}

func (s *State) upsertUser(raw json.RawMessage) (snowflake.ID, error) {
	return s.mergeUser(raw, false)
}

func (s *State) mergeUser(raw json.RawMessage, allowSelf bool) (snowflake.ID, error) {
	if isNull(raw) {
		return 0, nil
	}
	var head struct {
		ID snowflake.ID `json:"id"`
	}
	if err := json.Unmarshal(raw, &head); err != nil {
		return 0, fmt.Errorf("user: %w", err)
	}
	if head.ID == 0 || !allowSelf && head.ID == s.me.ID {
		return head.ID, nil
	}
	merged := raw
	if old, ok := s.users[head.ID]; ok {
		var err error
		if merged, err = types.MergeRaw(old.Raw, raw); err != nil {
			return 0, err
		}
	}
	u, err := types.Decode[types.User](merged)
	if err != nil {
		return 0, fmt.Errorf("user %d: %w", head.ID, err)
	}
	if head.ID == s.me.ID {
		emailChanged := s.me.Email != u.Email && (s.me.Email == nil || u.Email == nil || *s.me.Email != *u.Email)
		if emailChanged && u.Verified {
			patch, err := parseObj(raw)
			if err != nil {
				return 0, err
			}
			if !patch.has("verified") {
				u.Verified = false
				u.Raw, err = types.SetRawKeys(u.Raw, map[string]any{"verified": false})
				if err != nil {
					return 0, err
				}
			}
		}
		if emailChanged || s.me.Verified && !u.Verified || s.me.MFAEnabled && !u.MFAEnabled {
			s.accessRev.recovery++
		}
	}
	s.users[head.ID] = u
	if head.ID == s.me.ID {
		hadMFA := s.me.MFAEnabled
		couldViewNSFW := s.me.NSFWAllowed != nil && *s.me.NSFWAllowed
		s.me = u
		s.identityChanged(0)
		s.screenPerks = accountScreenPerks(&s.me)
		if hadMFA && !s.me.MFAEnabled || couldViewNSFW && (s.me.NSFWAllowed == nil || !*s.me.NSFWAllowed) {
			for _, g := range s.guilds {
				s.pruneSounds(g)
			}
		}
	}
	return head.ID, nil
}

func (s *State) patchKnownUser(raw json.RawMessage) error {
	u, err := parseObj(raw)
	if err != nil {
		return err
	}
	id := u.id("id")
	if _, ok := s.users[id]; !ok {
		if u.has("username") {
			_, err := s.upsertUser(raw)
			return err
		}
		return nil
	}
	patch := obj{"id": u["id"]}
	for _, k := range presenceUserKeys {
		if v, ok := u[k]; ok {
			patch[k] = v
		}
	}
	if len(patch) == 1 {
		return nil
	}
	_, err = s.mergeUser(patch.raw(), true)
	return err
}

func (s *State) putMember(guildID snowflake.ID, raw, user json.RawMessage, merge bool) error {
	m, err := parseObj(raw)
	if err != nil {
		return fmt.Errorf("member: %w", err)
	}
	if m.has("user") {
		user = m["user"]
	}
	uid := m.id("user_id")
	if !isNull(user) {
		if uid, err = s.upsertUser(user); err != nil {
			return err
		}
	}
	if g := s.guilds[guildID]; g != nil {
		if err := s.storeMember(g, uid, m, merge); err != nil {
			return err
		}
	}
	if uid == s.me.ID && string(m["pending"]) == "false" && s.joinRequests[guildID].str("application_status") != "APPROVED" {
		delete(s.joinRequests, guildID)
	}
	return nil
}

func (s *State) storeMember(g *guildState, uid snowflake.ID, m obj, merge bool) error {
	if uid == 0 {
		return errors.New("member without user")
	}
	delete(m, "user")
	delete(m, "guild_id")
	delete(m, "presence")
	if err := m.set("user_id", uid); err != nil {
		return err
	}
	out := m.raw()
	if old, ok := g.members[uid]; ok && merge {
		var err error
		if out, err = types.MergeRaw(old.Raw, out); err != nil {
			return err
		}
	}
	mem, err := types.Decode[types.Member](out)
	if err != nil {
		return fmt.Errorf("member %d: %w", uid, err)
	}
	g.members[uid] = mem
	if uid == s.me.ID {
		s.memberChanged = true
		s.identityChanged(g.guild.ID)
		s.pruneSounds(g)
	}
	return nil
}

func (s *State) putPresence(guildID snowflake.ID, raw json.RawMessage) error {
	p, err := parseObj(raw)
	if err != nil {
		return fmt.Errorf("presence: %w", err)
	}
	uid := p.id("user_id")
	if p.has("user") {
		if err := s.patchKnownUser(p["user"]); err != nil {
			return err
		}
		u, err := p.child("user")
		if err != nil {
			return err
		}
		uid = u.id("id")
	}
	if uid == 0 {
		return nil
	}
	if uid == s.me.ID {
		return nil
	}
	delete(p, "user")
	delete(p, "guild_id")
	if err := p.set("user_id", uid); err != nil {
		return err
	}
	pr, err := types.Decode[types.Presence](p.raw())
	if err != nil {
		return fmt.Errorf("presence %d: %w", uid, err)
	}
	s.relationshipChanged(uid, false)
	bucket := s.presences[guildID]
	if pr.Status == types.StatusOffline && len(pr.HiddenActivities) == 0 {
		if bucket != nil {
			delete(bucket, uid)
			if len(bucket) == 0 {
				delete(s.presences, guildID)
			}
		}
		return nil
	}
	if bucket == nil {
		bucket = map[snowflake.ID]presenceEntry{}
		s.presences[guildID] = bucket
	}
	s.presenceSeq++
	bucket[uid] = presenceEntry{p: pr, seq: s.presenceSeq}
	return nil
}

func (s *State) normalizeChannel(raw json.RawMessage, guildID snowflake.ID, merge bool) (obj, error) {
	c, err := parseObj(raw)
	if err != nil {
		return nil, fmt.Errorf("channel: %w", err)
	}
	typ := int(c.integer("type"))
	if merge && !c.has("type") {
		typ = s.channels[c.id("id")].Type
	}
	if types.IsPrivateType(typ) {
		if c.has("recipients") {
			rs, err := c.list("recipients")
			if err != nil {
				return nil, err
			}
			ids := make([]snowflake.ID, 0, len(rs))
			for _, r := range rs {
				id, err := s.upsertUser(r)
				if err != nil {
					return nil, err
				}
				ids = append(ids, id)
			}
			if err := c.set("recipient_ids", ids); err != nil {
				return nil, err
			}
		}
		delete(c, "recipients")
		return c, nil
	}
	if guildID != 0 && !c.has("guild_id") {
		if err := c.set("guild_id", guildID); err != nil {
			return nil, err
		}
	}
	delete(c, "newly_created")
	return c, nil
}

func (s *State) putChannel(raw json.RawMessage, guildID snowflake.ID, merge bool) (types.Channel, error) {
	c, err := s.normalizeChannel(raw, guildID, merge)
	if err != nil {
		return types.Channel{}, err
	}
	id := c.id("id")
	out := c.raw()
	if old, ok := s.channels[id]; ok && merge {
		if out, err = types.MergeRaw(old.Raw, out); err != nil {
			return types.Channel{}, err
		}
	}
	ch, err := types.Decode[types.Channel](out)
	if err != nil {
		return types.Channel{}, fmt.Errorf("channel %d: %w", id, err)
	}
	if ch.IsThread() && ch.Member != nil && (ch.Member.UserID != 0 && ch.Member.UserID != s.me.ID || ch.Member.ID != 0 && ch.Member.ID != id) {
		ch.Member = nil
		if ch.Raw, err = types.SetRawKeys(ch.Raw, map[string]any{"member": nil}); err != nil {
			return types.Channel{}, err
		}
	}
	s.channels[id] = ch
	if ch.GuildID != 0 {
		if g := s.guilds[ch.GuildID]; g != nil {
			if ch.IsThread() {
				g.threads[id] = struct{}{}
			} else {
				g.channels[id] = struct{}{}
			}
		}
	}
	return ch, nil
}

func (s *State) patchChannel(id snowflake.ID, kv map[string]any) error {
	ch, ok := s.channels[id]
	if !ok {
		return nil
	}
	out, err := types.SetRawKeys(ch.Raw, kv)
	if err != nil {
		return err
	}
	ch, err = types.Decode[types.Channel](out)
	if err != nil {
		return err
	}
	s.channels[id] = ch
	return nil
}

func (s *State) removeChannel(id snowflake.ID) {
	ch, ok := s.channels[id]
	if !ok {
		return
	}
	delete(s.channels, id)
	delete(s.messages, id)
	delete(s.typing, id)
	if g := s.guilds[ch.GuildID]; g != nil {
		delete(g.channels, id)
		delete(g.threads, id)
		delete(g.stageInstances, id)
		g.activityInstances = withoutActivityChannel(g.activityInstances, id)
	} else if ch.IsPrivate() {
		s.dmActivities = withoutActivityChannel(s.dmActivities, id)
	}
}

func (s *State) putVoiceState(guildID snowflake.ID, raw json.RawMessage) error {
	v, err := parseObj(raw)
	if err != nil {
		return fmt.Errorf("voice state: %w", err)
	}
	return s.storeVoiceState(guildID, v)
}

func (s *State) storeVoiceState(guildID snowflake.ID, v obj) error {
	uid := v.id("user_id")
	if guildID == 0 {
		if uid == 0 || v.id("guild_id") != 0 {
			return nil
		}
		for key := range v {
			switch key {
			case "channel_id", "user_id", "session_id", "deaf", "mute", "self_deaf",
				"self_mute", "self_stream", "self_video", "suppress", "request_to_speak_timestamp", "discoverable":
			default:
				delete(v, key)
			}
		}
	} else if v.has("member") {
		if err := s.putMember(guildID, v["member"], nil, true); err != nil {
			return err
		}
	}
	delete(v, "member")
	var vs types.VoiceState
	if v.has("channel_id") {
		if err := json.Unmarshal(v.raw(), &vs); err != nil {
			return err
		}
	}
	bucket := s.callVoice
	if guildID != 0 {
		g := s.guilds[guildID]
		if g == nil {
			return nil
		}
		bucket = g.voice
		g.adjustOccupancy(bucket[uid], -1)
		g.adjustOccupancy(vs, 1)
		if uid == s.me.ID {
			g.trackStageSpeaker(bucket[uid], &vs)
		}
	}
	if uid == s.me.ID {
		prev := bucket[uid]
		if prev.SelfVideo && (!vs.SelfVideo || vs.ChannelID == nil || *vs.ChannelID != *prev.ChannelID || vs.SessionID != prev.SessionID) {
			s.cameraRevocations++
		}
	}
	if vs.ChannelID == nil {
		delete(bucket, uid)
		return nil
	}
	if vs.SelfStream {
		prev := bucket[uid]
		if prev.StreamGeneration != 0 && prev.SessionID == vs.SessionID && *prev.ChannelID == *vs.ChannelID &&
			prev.Suppress == vs.Suppress && (prev.RequestToSpeakTimestamp == nil) == (vs.RequestToSpeakTimestamp == nil) {
			vs.StreamGeneration = prev.StreamGeneration
		} else {
			s.streamSerial++
			vs.StreamGeneration = s.streamSerial
		}
	}
	bucket[uid] = vs
	if guildID == 0 && uid == s.me.ID {
		if call := s.calls[*vs.ChannelID]; call.Incoming {
			call.Incoming = false
			s.calls[*vs.ChannelID] = call
		}
	}
	return nil
}
