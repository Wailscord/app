package state

import (
	"encoding/json"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type ActivityMenuTarget struct {
	ApplicationID    snowflake.ID       `json:"applicationId"`
	SourceChannelID  snowflake.ID       `json:"sourceChannelId"`
	SourceInstanceID string             `json:"sourceInstanceId"`
	ChannelID        snowflake.ID       `json:"channelId"`
	InstanceID       string             `json:"instanceId"`
	Audience         GameInviteAudience `json:"audience"`
}

func (s *State) ActivityMenuGuard(r ActivityRoom, joined *types.ActivityInstance, target ActivityMenuTarget, share bool) func() bool {
	s.mu.RLock()
	seq := s.readySeq
	var location, launch string
	if target.ChannelID != r.Channel {
		if row := s.menuLaunch(r.Application, target.Audience.GuildID, target.ChannelID); row != nil && row.InstanceID == target.InstanceID {
			location, launch = row.Location.ID, row.LaunchID
		}
	}
	s.mu.RUnlock()
	filter := s.ActivityContentFilter(r.Account)
	return func() bool {
		s.mu.RLock()
		defer s.mu.RUnlock()
		assigned := s.channels[r.Channel].ApplicationID
		if seq != s.readySeq || r.Account == 0 || s.me.ID != r.Account || s.me.Bot || s.me.System ||
			r.SessionID == "" || s.extra.str("session_id") != r.SessionID || r.AppChannel || r.VoiceApp ||
			r.Application == 0 || r.Application != target.ApplicationID || r.Channel == 0 || r.Channel != target.SourceChannelID ||
			r.Guild == 0 || assigned != nil && *assigned != 0 || s.isGuest(r.Guild) ||
			s.blockedOrIgnored(r.Application) || r.Bot != 0 && s.blockedOrIgnored(r.Bot) ||
			!s.roomPermissions(r).Has(types.PermViewChannel|types.PermCreateInstantInvite) || s.participationDenied(s.guilds[r.Guild]) {
			return false
		}
		source := s.menuInstance(r, r.Guild, r.Channel, target.SourceInstanceID, filter)
		if source == nil || source.ApplicationID != joined.ApplicationID || source.InstanceID != joined.InstanceID ||
			source.LaunchID != joined.LaunchID || source.Location != joined.Location {
			return false
		}
		ch := s.channels[target.ChannelID]
		if target.ChannelID == 0 || ch.ID != target.ChannelID || ch.Type != target.Audience.Type ||
			ch.GuildID != target.Audience.GuildID || len(target.Audience.RecipientIDs) != 0 || activityGated(&ch) ||
			!s.activityMenuDestination(&ch, share) {
			return false
		}
		if ch.ID == r.Channel {
			return target.InstanceID == source.InstanceID
		}
		dest := s.menuInstance(r, ch.GuildID, ch.ID, target.InstanceID, filter)
		return dest != nil && dest.Location.ID == location && dest.LaunchID == launch
	}
}

func (s *State) activityMenuDestination(ch *types.Channel, share bool) bool {
	required := types.PermViewChannel | types.PermCreateInstantInvite
	switch ch.Type {
	case types.ChannelGuildText, types.ChannelGuildSpace:
		if !share {
			return false
		}
		required |= types.PermSendMessages
	case types.ChannelGuildVoice:
		if share {
			return false
		}
	default:
		return false
	}
	g := s.guilds[ch.GuildID]
	return ch.GuildID != 0 && len(ch.RecipientIDs) == 0 && !s.isGuest(ch.GuildID) &&
		s.activityGuildPermissions(g, s.me.ID, ch).Has(required) && !s.participationDenied(g)
}

func (s *State) menuLaunch(application, guild, channel snowflake.ID) *types.ActivityInstance {
	g := s.guilds[guild]
	if g == nil {
		return nil
	}
	var found *types.ActivityInstance
	for i := range g.activityInstances {
		row := &g.activityInstances[i]
		if row.ApplicationID != application || row.Location.ChannelID != channel {
			continue
		}
		if found != nil {
			return nil
		}
		found = row
	}
	return found
}

func (s *State) menuInstance(r ActivityRoom, guild, channel snowflake.ID, id string, filter bool) *types.ActivityInstance {
	row := s.menuLaunch(r.Application, guild, channel)
	if row == nil || id == "" || id == "example-cl-instance" || row.InstanceID != id || row.LaunchID == "" ||
		row.Location.ID == "" || row.Location.Kind != "gc" || row.Location.GuildID != guild ||
		row.Location.MessageID != 0 || len(row.Participants) == 0 {
		return nil
	}
	if filter {
		var classification struct {
			Loaded bool                   `json:"loaded"`
			Data   ActivityClassification `json:"data"`
		}
		if json.Unmarshal(row.Classification, &classification) != nil || !classification.Loaded || classification.Data.Restricted() {
			return nil
		}
	}
	self := false
	for _, p := range row.Participants {
		if p.UserID == 0 || p.SessionID == "" || s.blockedOrIgnored(p.UserID) {
			return nil
		}
		if p.UserID == r.Account {
			if self || p.SessionID != r.SessionID {
				return nil
			}
			self = true
		}
	}
	if self != (channel == r.Channel) {
		return nil
	}
	return row
}
