package state

import (
	"encoding/json/v2"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *State) ClipsAvailable() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.me.ID != 0 && s.me.PremiumType == 2
}

func (s *State) ClipApplication(sessionID, applicationID, name string) bool {
	if sessionID == "" || applicationID == "" || name == "" {
		return false
	}
	var sessions []struct {
		ID         string `json:"session_id"`
		Activities []struct {
			Type *int         `json:"type"`
			Name string       `json:"name"`
			ID   snowflake.ID `json:"application_id"`
		} `json:"activities"`
	}
	raw, ok := s.ReadyField("sessions")
	if !ok || json.Unmarshal(raw, &sessions) != nil {
		return false
	}
	found := false
	for _, session := range sessions {
		if session.ID != sessionID {
			continue
		}
		for _, a := range session.Activities {
			if a.Type != nil && *a.Type == types.ActivityPlaying && a.Name == name {
				if found || a.ID == 0 || a.ID.String() != applicationID {
					return false
				}
				found = true
			}
		}
	}
	return found
}
