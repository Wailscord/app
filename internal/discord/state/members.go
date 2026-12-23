package state

import (
	"encoding/json"
	"fmt"
	"slices"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) onMemberAdd(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	return s.putMember(o.id("guild_id"), data, nil, false)
}

func (s *State) onMemberUpdate(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	return s.putMember(o.id("guild_id"), data, nil, true)
}

func (s *State) onMemberRemove(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	gid := o.id("guild_id")
	uid, err := s.upsertUser(o["user"])
	if err != nil {
		return err
	}
	if uid == s.me.ID {
		delete(s.joinRequests, gid)
	}
	if g := s.guilds[gid]; g != nil {
		delete(g.members, uid)
		if uid == s.me.ID {
			g.sounds = nil
			g.playableSounds = nil
			s.identityChanged(gid)
		}
	}
	if b := s.presences[gid]; b != nil {
		if _, present := b[uid]; present {
			s.relationshipChanged(uid, false)
		}
		delete(b, uid)
	}
	return nil
}

func (s *State) onMembersChunk(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	members, err := o.list("members")
	if err != nil {
		return err
	}
	presences, err := o.list("presences")
	if err != nil {
		return err
	}
	return s.putGuildMembersPresences(o.id("guild_id"), members, presences)
}

func (s *State) onThreadMemberListUpdate(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	gid := o.id("guild_id")
	ch := s.channels[o.id("thread_id")]
	if !ch.IsThread() || ch.GuildID != gid {
		return nil
	}
	items, err := o.list("members")
	if err != nil {
		return err
	}
	for _, it := range items {
		if err := s.putListItemMember(gid, it); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) putListItemMember(guildID snowflake.ID, raw json.RawMessage) error {
	it, err := parseObj(raw)
	if err != nil {
		return err
	}
	m, err := it.child("member")
	if err != nil || m == nil {
		return err
	}
	if err := s.putMember(guildID, it["member"], nil, false); err != nil {
		return err
	}
	switch {
	case it.has("presence"):
		return s.putPresence(guildID, it["presence"])
	case m.has("presence"):
		return s.putPresence(guildID, m["presence"])
	}
	return nil
}

func (s *State) onPassiveUpdate(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	gid := o.id("guild_id")
	members, err := o.list("updated_members")
	if err != nil {
		return err
	}
	if err := s.putGuildMembersPresences(gid, members, nil); err != nil {
		return err
	}
	chans, err := o.list("updated_channels")
	if err != nil {
		return err
	}
	for _, c := range chans {
		if err := s.applyChannelUnread(c); err != nil {
			return err
		}
	}
	vs, err := o.list("updated_voice_states")
	if err != nil {
		return err
	}
	for _, v := range vs {
		if err := s.putVoiceState(gid, v); err != nil {
			return err
		}
	}
	removed, err := o.list("removed_voice_states")
	if err != nil {
		return err
	}
	if g := s.guilds[gid]; g != nil {
		for _, uid := range idList(removed) {
			g.adjustOccupancy(g.voice[uid], -1)
			delete(g.voice, uid)
		}
	}
	return nil
}

type MemberListGroup struct {
	ID    string `json:"id"`
	Count int    `json:"count"`
}

type MemberList struct {
	ID          string
	Groups      []MemberListGroup
	Rows        []json.RawMessage
	MemberCount int
	OnlineCount int
}

type memberList struct {
	groups      []MemberListGroup
	rows        []json.RawMessage
	memberCount int
	onlineCount int
}

type memberListOp struct {
	Op    string            `json:"op"`
	Range [2]int            `json:"range"`
	Items []json.RawMessage `json:"items"`
	Index int               `json:"index"`
	Item  json.RawMessage   `json:"item"`
}

func (s *State) onMemberListUpdate(data json.RawMessage) error {
	var p struct {
		GuildID     snowflake.ID      `json:"guild_id"`
		ID          string            `json:"id"`
		Ops         []memberListOp    `json:"ops"`
		Groups      []MemberListGroup `json:"groups"`
		MemberCount int               `json:"member_count"`
		OnlineCount int               `json:"online_count"`
	}
	if err := json.Unmarshal(data, &p); err != nil {
		return err
	}
	lists := s.memberLists[p.GuildID]
	if lists == nil {
		lists = map[string]*memberList{}
		s.memberLists[p.GuildID] = lists
	}
	l := lists[p.ID]
	if l == nil {
		l = &memberList{}
		lists[p.ID] = l
	}
	for _, op := range p.Ops {
		if err := s.applyMemberListOp(p.GuildID, l, op); err != nil {
			return fmt.Errorf("op %s: %w", op.Op, err)
		}
	}
	l.setGroups(p.Groups)
	l.memberCount, l.onlineCount = p.MemberCount, p.OnlineCount
	return nil
}

func (s *State) applyMemberListOp(guildID snowflake.ID, l *memberList, op memberListOp) error {
	switch op.Op {
	case "SYNC":
		for i, it := range op.Items {
			if err := s.putListItemMember(guildID, it); err != nil {
				return err
			}
			l.update(op.Range[0]+i, it)
		}
	case "INSERT":
		if err := s.putListItemMember(guildID, op.Item); err != nil {
			return err
		}
		l.insert(op.Index, op.Item)
	case "UPDATE":
		if err := s.putListItemMember(guildID, op.Item); err != nil {
			return err
		}
		l.update(op.Index, op.Item)
	case "DELETE":
		l.delete(op.Index)
	case "INVALIDATE":
		l.invalidate(op.Range)
	}
	return nil
}

func (l *memberList) grow(n int) {
	if n > len(l.rows) {
		l.rows = append(l.rows, make([]json.RawMessage, n-len(l.rows))...)
	}
}

func (l *memberList) update(i int, item json.RawMessage) {
	if i < 0 {
		return
	}
	l.grow(i + 1)
	l.rows[i] = item
}

func (l *memberList) insert(i int, item json.RawMessage) {
	if i < 0 {
		return
	}
	l.grow(i)
	l.rows = slices.Insert(l.rows, i, item)
}

func (l *memberList) delete(i int) {
	if i < 0 || i >= len(l.rows) || l.rows[i] == nil {
		return
	}
	l.rows = slices.Delete(l.rows, i, i+1)
}

func (l *memberList) invalidate(r [2]int) {
	for i := max(r[0], 0); i <= r[1] && i < len(l.rows); i++ {
		if l.rows[i] == nil {
			break
		}
		l.rows[i] = nil
	}
}

func (l *memberList) setGroups(groups []MemberListGroup) {
	total := 0
	for _, g := range groups {
		total += max(0, g.Count) + 1
	}
	l.groups = groups
	if total < len(l.rows) {
		l.rows = l.rows[:total]
		return
	}
	l.grow(total)
}
