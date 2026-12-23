package state

import (
	"strings"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type WatchInviteRequest struct {
	ChannelID         snowflake.ID       `json:"channelId"`
	Audience          GameInviteAudience `json:"audience"`
	ApplicationID     snowflake.ID       `json:"applicationId"`
	Name              string             `json:"name"`
	ActivitySessionID string             `json:"activitySessionId"`
	PartyID           string             `json:"partyId"`
}

func (s *State) WatchInviteSession(account snowflake.ID, gateway string, req WatchInviteRequest) (string, bool) {
	if req.ApplicationID == 0 || strings.TrimSpace(req.Name) == "" || strings.HasPrefix(req.PartyID, "spotify:") {
		return "", false
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.me.Bot || s.me.System || !s.activityPartyVisible(req.ApplicationID) ||
		!s.frameAudience(account, gateway, req.ChannelID, &req.Audience, types.PermSendMessages) {
		return "", false
	}
	ch := s.channels[req.ChannelID]
	if ch.IsPrivate() {
		if !s.privateInviteAudience(&ch, req.PartyID, func(*types.Activity) bool { return req.PartyID != "" }) {
			return "", false
		}
	} else {
		g := s.guilds[ch.GuildID]
		if g == nil || s.isGuest(ch.GuildID) || s.lurking(g) || s.participationDenied(g) || len(ch.RecipientIDs) != 0 {
			return "", false
		}
		if _, ok := g.members[account]; !ok || ch.IsThread() && !s.channelPerms(ch.ID, account).Has(types.PermSendMessagesInThreads) {
			return "", false
		}
	}
	self := activeSelfSession[watchActivity](s.extra["sessions"])
	if self == nil || !self.Active || !visiblePresenceStatus(self.Status) {
		return "", false
	}
	const sync, embedded = 16, 256
	for i := range self.Activities {
		a := &self.Activities[i]
		if a.Type != types.ActivityWatching || a.ApplicationID != req.ApplicationID || a.Name != req.Name || a.Platform == "embedded" ||
			a.Flags&(sync|embedded) != sync || a.Party.ID != req.PartyID {
			continue
		}
		if a.SessionID == nil && req.ActivitySessionID == "" {
			return gateway, true
		}
		if a.SessionID != nil && *a.SessionID != "" && *a.SessionID == req.ActivitySessionID {
			return *a.SessionID, true
		}
	}
	return "", false
}

type watchActivity struct {
	Name          string              `json:"name"`
	Type          int                 `json:"type"`
	ApplicationID snowflake.ID        `json:"application_id"`
	Platform      string              `json:"platform"`
	Flags         uint32              `json:"flags"`
	SessionID     *string             `json:"session_id"`
	Party         types.ActivityParty `json:"party"`
}
