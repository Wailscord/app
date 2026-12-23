package state

import (
	"encoding/json"
	"fmt"
	"slices"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
)

func (s *State) onPresenceUpdate(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	return s.putPresence(o.id("guild_id"), data)
}

func (s *State) onPresencesReplace(data json.RawMessage) error {
	var list []json.RawMessage
	if err := json.Unmarshal(data, &list); err != nil {
		return err
	}
	delete(s.presences, 0)
	if err := s.putFriendPresences(list); err != nil {
		return err
	}
	if len(s.relationshipWatches) != 0 {
		for id := range s.relationships {
			s.relationshipChanged(id, false)
		}
	}
	return nil
}

func (s *State) onSessionsReplace(data json.RawMessage) error {
	s.extra["sessions"] = data
	return nil
}

func (s *State) onAuthSessionChange(data json.RawMessage) error {
	s.library = libraryPrivacy{active: s.library.active, authEpoch: s.library.authEpoch + 1, awaiting: true}
	const key = "auth_session_id_hash"
	o, err := parseObj(data)
	if err != nil || o.str(key) == "" {
		delete(s.extra, key)
		return err
	}
	s.extra[key] = o[key]
	return nil
}

func (s *State) BeginFactorChange() func() bool {
	s.mu.RLock()
	ready, access := s.readySeq, s.accessRev
	s.mu.RUnlock()
	return func() bool {
		s.mu.RLock()
		defer s.mu.RUnlock()
		return s.readySeq == ready && s.accessRev.mfa == access.mfa &&
			s.accessRev.email == access.email && s.accessRev.phone == access.phone
	}
}

func (s *State) BeginRecoveryExport() func() bool {
	s.mu.RLock()
	ready, recovery := s.readySeq, s.accessRev.recovery
	s.mu.RUnlock()
	return func() bool {
		s.mu.RLock()
		defer s.mu.RUnlock()
		return s.readySeq == ready && s.accessRev.recovery == recovery
	}
}

func (s *State) onAuthenticatorChange(json.RawMessage) error {
	s.accessRev.mfa++
	return nil
}

func (s *State) onUpdateConsents(data json.RawMessage) error {
	if _, err := parseObj(data); err != nil {
		return err
	}
	s.extra["consents"] = slices.Clone(data)
	return nil
}

func (s *State) onRequiredAction(data json.RawMessage) error {
	update, err := parseObj(data)
	if err != nil {
		return err
	}
	action, ok := update["required_action"]
	if !ok {
		action = json.RawMessage("null")
	}
	s.extra["required_action"] = slices.Clone(action)
	return nil
}

func (s *State) onUserUpdate(data json.RawMessage) error {
	id, err := s.mergeUser(data, true)
	if err == nil && id == s.me.ID {
		s.accountUserUpdate(data, nil)
	} else if err == nil {
		s.relationshipChanged(id, false)
	}
	return err
}

func (s *State) onNotificationSettingsUpdate(data json.RawMessage) error {
	update, err := parseObj(data)
	if err != nil {
		return err
	}
	old, err := s.extra.child("notification_settings")
	if err != nil {
		return err
	}
	for k, v := range old {
		if _, ok := update[k]; !ok && k != "flags" {
			update[k] = v
		}
	}
	s.notificationFlags = update.integer("flags")
	s.extra["notification_settings"] = update.raw()
	return nil
}

func (s *State) onSettingsProtoUpdate(data json.RawMessage) error {
	var p struct {
		Settings struct {
			Type  int    `json:"type"`
			Proto string `json:"proto"`
		} `json:"settings"`
		Partial bool `json:"partial"`
	}
	if err := json.Unmarshal(data, &p); err != nil {
		return err
	}
	switch p.Settings.Type {
	case settingsproto.TypePreloadedUserSettings:
		m, err := settingsproto.DecodePreloaded(p.Settings.Proto)
		if err != nil {
			return err
		}
		if p.Partial && s.settings != nil {
			mergeTopLevel(s.settings, m)
		} else {
			s.settings = m
		}
	case settingsproto.TypeFrecencyUserSettings:
		m, err := settingsproto.DecodeFrecency(p.Settings.Proto)
		if err != nil {
			return err
		}
		if p.Partial && s.frecency != nil {
			mergeTopLevel(s.frecency, m)
		} else {
			s.frecency = m
		}
	}
	return nil
}

func (s *State) SettingsPatch(kind int, edit json.RawMessage) (string, error) {
	var patch proto.Message
	switch kind {
	case settingsproto.TypePreloadedUserSettings:
		patch = &settingsproto.PreloadedUserSettings{}
	case settingsproto.TypeFrecencyUserSettings:
		patch = &settingsproto.FrecencyUserSettings{}
	default:
		return "", fmt.Errorf("unknown settings type %d", kind)
	}
	if err := protojson.Unmarshal(edit, patch); err != nil {
		return "", fmt.Errorf("decode settings patch: %w", err)
	}
	var fields map[string]map[string]json.RawMessage
	if err := json.Unmarshal(edit, &fields); err != nil {
		return "", fmt.Errorf("read edited settings fields: %w", err)
	}

	s.mu.RLock()
	defer s.mu.RUnlock()
	var current protoreflect.Message
	if kind == settingsproto.TypePreloadedUserSettings {
		current = s.settings.ProtoReflect()
		guilds := patch.(*settingsproto.PreloadedUserSettings).GetGuilds().GetGuilds()
		if len(guilds) == 1 {
			if err := s.mergeJoinSound(guilds, fields["guilds"]["guilds"]); err != nil {
				return "", err
			}
		}
	} else {
		current = s.frecency.ProtoReflect()
	}
	patch.ProtoReflect().Range(func(section protoreflect.FieldDescriptor, value protoreflect.Value) bool {
		if !current.Has(section) {
			return true
		}
		edited := fields[section.JSONName()]
		if edited == nil {
			edited = fields[string(section.Name())]
		}
		dst, src := value.Message(), current.Get(section).Message()
		dst.SetUnknown(src.GetUnknown())
		src.Range(func(field protoreflect.FieldDescriptor, v protoreflect.Value) bool {
			if edited[field.JSONName()] == nil && edited[string(field.Name())] == nil {
				dst.Set(field, v)
			}
			return true
		})
		return true
	})
	return settingsproto.Encode(patch)
}

func (s *State) mergeJoinSound(guilds map[uint64]*settingsproto.GuildSettings, raw json.RawMessage) error {
	var edits map[uint64]obj
	if err := json.Unmarshal(raw, &edits); err != nil {
		return fmt.Errorf("read guild settings patch: %w", err)
	}
	for id, edit := range edits {
		if len(edit) != 1 || edit["joinSound"] == nil && edit["join_sound"] == nil {
			continue
		}
		for key, existing := range s.settings.GetGuilds().GetGuilds() {
			if key == id {
				updated := proto.CloneOf(existing)
				updated.JoinSound = guilds[id].JoinSound
				guilds[id] = updated
			} else {
				guilds[key] = existing
			}
		}
	}
	return nil
}

func mergeTopLevel(dst, src proto.Message) {
	d := dst.ProtoReflect()
	src.ProtoReflect().Range(func(fd protoreflect.FieldDescriptor, v protoreflect.Value) bool {
		d.Set(fd, v)
		return true
	})
}

type guildSettings struct {
	types.GuildSettings
	overrides map[snowflake.ID]*types.ChannelOverride
}

func (s *State) putGuildSettings(raw json.RawMessage) error {
	o, err := parseObj(raw)
	if err != nil {
		return fmt.Errorf("user guild settings: %w", err)
	}
	gid := o.id("guild_id")
	version := o.integer("version")
	old, cached := s.guildSettings[gid]
	if cached && o.has("version") && version < int64(old.Version) {
		return nil
	}
	if !o.has("channel_overrides") {
		o["channel_overrides"] = json.RawMessage("[]")
		raw = o.raw()
	}
	if cached {
		if raw, err = types.MergeRaw(old.Raw, raw); err != nil {
			return err
		}
	}
	gs, err := types.Decode[types.GuildSettings](raw)
	if err != nil {
		return fmt.Errorf("user guild settings: %w", err)
	}
	entry := guildSettings{GuildSettings: gs}
	if len(gs.ChannelOverrides) != 0 {
		entry.overrides = make(map[snowflake.ID]*types.ChannelOverride, len(gs.ChannelOverrides))
		for i := range gs.ChannelOverrides {
			override := &gs.ChannelOverrides[i]
			entry.overrides[override.ChannelID] = override
		}
	}
	s.guildSettings[gid] = entry
	s.guildSettingsVersion = max(s.guildSettingsVersion, version)
	return nil
}

func (s *State) putRelationship(raw json.RawMessage, update bool) error {
	o, err := parseObj(raw)
	if err != nil {
		return fmt.Errorf("relationship: %w", err)
	}
	if o.has("user") {
		uid, err := s.upsertUser(o["user"])
		if err != nil {
			return err
		}
		delete(o, "user")
		if err := o.set("user_id", uid); err != nil {
			return err
		}
	}
	id := o.id("id")
	out := o.raw()
	if old, ok := s.relationships[id]; ok && update {
		base, err := types.SetRawKeys(old.Raw, map[string]any{
			"nickname": nil, "since": nil, "note": nil, "is_spam_request": nil,
			"user_ignored": nil, "origin_application_id": nil,
		})
		if err != nil {
			return err
		}
		if out, err = types.MergeRaw(base, out); err != nil {
			return err
		}
	}
	rel, err := types.Decode[types.Relationship](out)
	if err != nil {
		return fmt.Errorf("relationship: %w", err)
	}
	if rel.Type == types.RelationshipNone {
		s.relationshipChanged(id, true)
	}
	s.relationships[id] = rel
	s.relationshipChanged(id, false)
	return nil
}

func (s *State) onRelationshipAdd(data json.RawMessage) error {
	return s.putRelationship(data, false)
}

func (s *State) onRelationshipUpdate(data json.RawMessage) error {
	return s.putRelationship(data, true)
}

func (s *State) onRelationshipRemove(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	id := o.id("id")
	s.relationshipChanged(id, true)
	delete(s.relationships, id)
	return nil
}

type gameRelationshipKey struct {
	User        snowflake.ID `json:"id"`
	Application snowflake.ID `json:"application_id"`
}

func (s *State) onGameRelationshipAdd(data json.RawMessage) error {
	var entry struct {
		gameRelationshipKey
		Profile json.RawMessage `json:"user"`
	}
	if err := json.Unmarshal(data, &entry); err != nil {
		return err
	}
	if entry.User == 0 || entry.Application == 0 || entry.User == s.me.ID {
		return nil
	}
	if !isNull(entry.Profile) {
		profile, err := parseObj(entry.Profile)
		if err != nil || profile.id("id") != entry.User {
			return fmt.Errorf("game relationship: invalid user for %d", entry.User)
		}
		if _, err := s.upsertUser(entry.Profile); err != nil {
			return err
		}
		o, err := parseObj(data)
		if err != nil {
			return err
		}
		delete(o, "user")
		data = o.raw()
	}
	if s.gameRelationships == nil {
		s.gameRelationships = make(map[gameRelationshipKey]json.RawMessage)
	}
	s.gameRelationships[entry.gameRelationshipKey] = data
	return nil
}

func (s *State) onGameRelationshipRemove(data json.RawMessage) error {
	var key gameRelationshipKey
	if err := json.Unmarshal(data, &key); err != nil {
		return err
	}
	delete(s.gameRelationships, key)
	return nil
}

func (s *State) onVoiceStateUpdate(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	return s.storeVoiceState(o.id("guild_id"), o)
}

func (s *State) onVoiceStateUpdateBatch(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	vs, err := o.list("voice_states")
	if err != nil {
		return err
	}
	for _, v := range vs {
		if err := s.onVoiceStateUpdate(v); err != nil {
			return err
		}
	}
	return nil
}

type callState struct {
	ChannelID     snowflake.ID `json:"channel_id"`
	MessageID     snowflake.ID `json:"message_id,omitempty"`
	Region        *string      `json:"region,omitempty"`
	RegionUpdated bool         `json:"region_updated,omitempty"`
	Incoming      bool         `json:"incoming"`
	Unavailable   bool         `json:"unavailable,omitempty"`
}

func (s *State) onCallCreate(data json.RawMessage) error {
	return s.putCall(data, true)
}

func (s *State) onCallUpdate(data json.RawMessage) error {
	return s.putCall(data, false)
}

func (s *State) putCall(data json.RawMessage, create bool) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	cid := o.id("channel_id")
	if cid == 0 {
		return nil
	}
	old, exists := s.calls[cid]
	call := old
	call.ChannelID = cid
	if create {
		call = callState{ChannelID: cid}
	} else if o.has("unavailable") {
		call.Unavailable = o.boolean("unavailable")
	}
	if _, ok := o["message_id"]; ok {
		call.MessageID = o.id("message_id")
	}
	replaced := exists && call.MessageID != old.MessageID
	if replaced {
		call.Incoming = false
		call.Region = nil
		call.RegionUpdated = false
	}
	if raw, ok := o["region"]; ok {
		call.Region, err = types.Decode[*string](raw)
		if err != nil {
			return fmt.Errorf("region: %w", err)
		}
		if exists && !create && !replaced && !equalOptional(old.Region, call.Region) {
			call.RegionUpdated = true
		}
	}

	if _, ok := o["ongoing_rings"]; ok {
		rings, err := o.child("ongoing_rings")
		if err != nil {
			return err
		}
		if rings != nil {
			call.Incoming = rings.has(s.me.ID.String())
		}
	} else if o.has("ringing") {
		ids, err := decodeList[snowflake.ID](o["ringing"])
		if err != nil {
			return fmt.Errorf("ringing: %w", err)
		}
		call.Incoming = slices.Contains(ids, s.me.ID)
	}

	var voices []obj
	if create {
		voices, err = decodeList[obj](o["voice_states"])
		if err != nil {
			return fmt.Errorf("voice_states: %w", err)
		}
	}
	if voices != nil || replaced {
		s.clearCallVoice(cid)
	}
	if joined := s.callVoice[s.me.ID].ChannelID; call.Unavailable || joined != nil && *joined == cid {
		call.Incoming = false
	}
	s.calls[cid] = call
	for _, v := range voices {
		if v.id("channel_id") != cid {
			continue
		}
		if err := s.storeVoiceState(0, v); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) onCallDelete(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	s.removeCall(o.id("channel_id"), o.boolean("unavailable"))
	return nil
}

func (s *State) removeCall(cid snowflake.ID, unavailable bool) {
	if call, ok := s.calls[cid]; ok && unavailable {
		call.Unavailable = true
		call.Incoming = false
		s.calls[cid] = call
	} else {
		delete(s.calls, cid)
	}
	s.clearCallVoice(cid)
}

func (s *State) clearCallVoice(cid snowflake.ID) {
	for uid, v := range s.callVoice {
		if v.ChannelID != nil && *v.ChannelID == cid {
			delete(s.callVoice, uid)
		}
	}
}

func (s *State) ClearCalls() {
	s.mu.Lock()
	defer s.mu.Unlock()
	clear(s.calls)
	clear(s.callVoice)
}

func (s *State) onTypingStart(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	cid, uid := o.id("channel_id"), o.id("user_id")
	if gid := o.id("guild_id"); gid != 0 && o.has("member") {
		if err := s.putMember(gid, o["member"], nil, true); err != nil {
			return err
		}
	}
	t := s.typing[cid]
	if t == nil {
		t = map[snowflake.ID]time.Time{}
		s.typing[cid] = t
	}
	t[uid] = s.now().Add(typingTimeout)
	return nil
}
