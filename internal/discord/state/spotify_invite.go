package state

import (
	"regexp"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type SpotifyInviteRequest struct {
	ChannelID         snowflake.ID       `json:"channelId"`
	Audience          GameInviteAudience `json:"audience"`
	SyncID            string             `json:"syncId"`
	ActivitySessionID string             `json:"activitySessionId"`
}

var (
	spotifyTrackID   = regexp.MustCompile(`^[A-Za-z0-9]{22}$`)
	spotifySessionID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)
)

type spotifyActivity struct {
	Type          int                 `json:"type"`
	Name          string              `json:"name"`
	ApplicationID *snowflake.ID       `json:"application_id"`
	SessionID     *string             `json:"session_id"`
	SyncID        string              `json:"sync_id"`
	Flags         uint32              `json:"flags"`
	Platform      string              `json:"platform"`
	Party         types.ActivityParty `json:"party"`
}

func (s *State) SpotifyInviteSession(account snowflake.ID, session string, req SpotifyInviteRequest) (string, bool) {
	if !spotifyTrackID.MatchString(req.SyncID) || !spotifySessionID.MatchString(session) {
		return "", false
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.me.Bot || s.me.System || !s.statusSettingVisible() || !s.frameAudience(account, session, req.ChannelID, &req.Audience, types.PermSendMessages) {
		return "", false
	}
	party := "spotify:" + account.String()
	if !s.spotifyInviteAudience(req.ChannelID, party) {
		return "", false
	}
	self := activeSelfSession[spotifyActivity](s.extra["sessions"])
	if self == nil || !visiblePresenceStatus(self.Status) {
		return "", false
	}
	const sync, embedded = 16, 256
	for i := range self.Activities {
		a := &self.Activities[i]
		if a.Type != types.ActivityListening || a.Name != "Spotify" || a.ApplicationID != nil || a.Platform == "embedded" ||
			a.Flags&(sync|embedded) != sync || a.Party.ID != party || a.SyncID != req.SyncID {
			continue
		}
		if a.SessionID == nil && req.ActivitySessionID == "" {
			return session, true
		}
		if a.SessionID != nil && *a.SessionID == req.ActivitySessionID && spotifySessionID.MatchString(*a.SessionID) {
			return *a.SessionID, true
		}
	}
	return "", false
}

func (s *State) spotifyInviteAudience(channel snowflake.ID, party string) bool {
	ch := s.channels[channel]
	if !ch.IsPrivate() {
		g := s.guilds[ch.GuildID]
		_, joined := g.members[s.me.ID]
		return joined && !s.lurking(g) && !s.isGuest(ch.GuildID) && !s.participationDenied(g) && len(ch.RecipientIDs) == 0
	}
	return s.privateInviteAudience(&ch, party, func(a *types.Activity) bool {
		return a.Type == types.ActivityListening && a.Name == "Spotify" && a.ApplicationID == nil
	})
}
