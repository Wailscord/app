package state

import (
	"encoding/json"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) readyJoinRequests(raw json.RawMessage) error {
	requests, err := decodeList[obj](raw)
	if err != nil {
		return err
	}
	for _, request := range requests {
		if err := s.putJoinRequest(request.id("guild_id"), request); err != nil {
			return err
		}
	}
	return nil
}

func (s *State) onJoinRequestUpsert(data json.RawMessage) error {
	var p struct {
		GuildID snowflake.ID `json:"guild_id"`
		Request obj          `json:"request"`
	}
	if err := json.Unmarshal(data, &p); err != nil {
		return err
	}
	if p.Request.id("guild_id") != p.GuildID {
		return nil
	}
	return s.putJoinRequest(p.GuildID, p.Request)
}

func (s *State) putJoinRequest(guildID snowflake.ID, request obj) error {
	if s.me.ID == 0 || request.id("user_id") != s.me.ID || guildID == 0 {
		return nil
	}
	id := request.id("join_request_id")
	if id == 0 || id < s.joinRequests[guildID].id("join_request_id") {
		return nil
	}
	switch request.str("application_status") {
	case "APPROVED":
		if request.has("last_seen") {
			delete(s.joinRequests, guildID)
			return nil
		}
	case "STARTED", "SUBMITTED", "REJECTED":
		if g := s.guilds[guildID]; g != nil {
			if member, ok := g.members[s.me.ID]; ok && !member.Pending {
				m, err := parseObj(member.Raw)
				if err != nil || m.has("pending") {
					return err
				}
			}
		}
	default:
		return nil
	}
	if s.joinRequests == nil {
		s.joinRequests = make(map[snowflake.ID]obj)
	}
	s.joinRequests[guildID] = request
	return nil
}

func (s *State) onJoinRequestDelete(data json.RawMessage) error {
	o, err := parseObj(data)
	if err != nil {
		return err
	}
	if o.id("user_id") == s.me.ID {
		s.deleteJoinRequest(o.id("guild_id"), o.id("id"))
	}
	return nil
}

func (s *State) deleteJoinRequest(guildID, id snowflake.ID) {
	if id != 0 && s.joinRequests[guildID].id("join_request_id") == id {
		delete(s.joinRequests, guildID)
	}
}
