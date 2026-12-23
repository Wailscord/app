package state

import (
	"cmp"
	"slices"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type StreamRequest struct {
	ChannelID         snowflake.ID `json:"channelId"`
	UserID            snowflake.ID `json:"userId"`
	VoiceSessionID    string       `json:"voiceSessionId"`
	ApplicationID     snowflake.ID `json:"applicationId,omitempty"`
	ActivitySessionID string       `json:"activitySessionId,omitempty"`
	PartyID           string       `json:"partyId,omitempty"`
}

func (s *State) StreamRequestSession(account snowflake.ID, session string, req StreamRequest) (string, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if session == "" || s.extra.str("session_id") != session || s.me.Bot || s.me.System ||
		req.UserID == 0 || req.UserID == account || req.VoiceSessionID == "" {
		return "", false
	}
	scope, ok := s.voiceScope(account, req.ChannelID)
	if !ok || !scope.Joined || scope.SessionID != session || scope.StageID != 0 || !s.streamRequestParticipant(&scope, &req) {
		return "", false
	}
	game := s.streamRequestGame(req.UserID)
	if game == nil {
		if req.ApplicationID != 0 || req.ActivitySessionID != "" || req.PartyID != "" || scope.GuildID == 0 ||
			s.voiceApps.sessionID != session || s.voiceApps.nonGameRequests.resolve(s.guilds[scope.GuildID].extra["experiments"]) != 1 {
			return "", false
		}
		return session, true
	}
	var party string
	if game.Party != nil {
		party = game.Party.ID
	}
	if req.ApplicationID != *game.ApplicationID || req.ActivitySessionID != game.SessionID || req.PartyID != party {
		return "", false
	}
	return cmp.Or(game.SessionID, session), true
}

func (s *State) streamRequestParticipant(scope *voiceScope, req *StreamRequest) bool {
	user := s.users[req.UserID]
	rel := s.relationships[req.UserID]
	if user.ID != req.UserID || user.Bot || user.System || rel.UserID != 0 && rel.UserID != req.UserID ||
		rel.Type == types.RelationshipBlocked || rel.UserIgnored || rel.IsSpamRequest {
		return false
	}
	ch := s.channels[req.ChannelID]
	var peer types.VoiceState
	if scope.GuildID == 0 {
		if !scope.Active || ch.ParentID != nil || !slices.Contains(ch.RecipientIDs, req.UserID) ||
			!s.callableRecipient(req.UserID) || !s.activityRecipients(&ch, 0) {
			return false
		}
		peer = s.callVoice[req.UserID]
	} else {
		g := s.guilds[scope.GuildID]
		if _, joined := g.members[s.me.ID]; !joined || s.lurking(g) || s.isGuest(scope.GuildID) || s.participationDenied(g) ||
			g.guild.AFKChannelID != nil && *g.guild.AFKChannelID == req.ChannelID {
			return false
		}
		perms := scope.perms
		if ch.Type == types.ChannelPublicThread {
			perms = threadPerms(ch, perms, ch.Member != nil, false)
		}
		if _, joined := g.members[req.UserID]; !joined || !perms.Has(types.PermSendMessages) ||
			!s.channelPerms(req.ChannelID, req.UserID).Has(types.PermViewChannel|types.PermConnect|types.PermStream) {
			return false
		}
		peer = g.voice[req.UserID]
	}
	return peer.ChannelID != nil && *peer.ChannelID == req.ChannelID && peer.SessionID == req.VoiceSessionID && !peer.SelfStream
}

func (s *State) streamRequestGame(user snowflake.ID) *types.Activity {
	presence, ok := s.latestPresence(user)
	if !ok || !visiblePresenceStatus(presence.p.Status) {
		return nil
	}
	const embedded = 1 << 8
	var game *types.Activity
	for i := range presence.p.Activities {
		a := &presence.p.Activities[i]
		if a.Type != types.ActivityPlaying || a.ApplicationID == nil || *a.ApplicationID == 0 ||
			*a.ApplicationID == 438122941302046720 || a.Flags&embedded != 0 {
			continue
		}
		switch a.Platform {
		case "xbox", "ps4", "ps5":
			continue
		}
		if game == nil || a.CreatedAt < game.CreatedAt {
			game = a
		}
	}
	return game
}
