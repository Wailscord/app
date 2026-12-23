package state

import (
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) IncomingCall(accountID, channelID snowflake.ID) (snowflake.ID, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	call := s.calls[channelID]
	if accountID == 0 || accountID != s.me.ID || !call.Incoming || call.Unavailable {
		return 0, false
	}
	ch := s.channels[channelID]
	if !ch.IsPrivate() || ch.GuildID != 0 || ch.IsMessageRequest || ch.IsSpam || ch.Flags&types.ChannelFlagIsSpam != 0 {
		return 0, false
	}
	if joined := s.callVoice[accountID].ChannelID; joined != nil && *joined == channelID {
		return 0, false
	}
	return call.MessageID, true
}
