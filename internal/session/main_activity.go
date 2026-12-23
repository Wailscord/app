package session

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type MainActivityPresence struct {
	session *Session
	owner   *embeddedActivityLease
	name    string
	expires time.Time
}

func (s *Session) NewMainActivityPresence(ctx context.Context, account snowflake.ID, sessionID string, id snowflake.ID, name string, expires time.Time) (*MainActivityPresence, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	a := &s.embeddedActivities
	if ctx.Err() != nil || s.conn == nil || !s.ready.Load() || a.conn != s.conn || a.ctx == nil || a.ctx.Err() != nil || sessionID == "" || sessionID != a.sessionID || s.userID != account.String() || id == 0 || name == "" || !expires.After(time.Now()) {
		return nil, ErrNotLoggedIn
	}
	bound, cancel := context.WithDeadline(ctx, expires)
	owner := &embeddedActivityLease{applicationID: id, generation: a.generation, ctx: bound, cancel: cancel}
	p := &MainActivityPresence{session: s, owner: owner, name: name, expires: expires}
	context.AfterFunc(bound, p.clear)
	return p, nil
}

func (p *MainActivityPresence) Publish(raw json.RawMessage) (json.RawMessage, error) {
	var input *struct {
		Type       int    `json:"type"`
		Details    string `json:"details"`
		State      string `json:"state"`
		Timestamps *struct {
			Start int64 `json:"start,omitempty"`
			End   int64 `json:"end,omitempty"`
		} `json:"timestamps"`
		Assets map[string]string    `json:"assets"`
		Party  *types.ActivityParty `json:"party"`
	}
	if len(raw) > 16384 || json.Unmarshal(raw, &input) != nil {
		return nil, errors.New("invalid activity")
	}
	if input == nil {
		p.clear()
		return json.RawMessage("null"), nil
	}
	if input.Type != 0 || len(input.Details) > 512 || len(input.State) > 512 {
		return nil, errors.New("invalid activity display fields")
	}
	s := p.session
	status := map[string]any{"name": p.name, "application_id": p.owner.applicationID.String(), "type": 0, "platform": "embedded"}
	if input.Details != "" {
		status["details"] = input.Details
	}
	if input.State != "" {
		status["state"] = input.State
	}
	if input.Timestamps != nil {
		status["timestamps"] = input.Timestamps
	}
	if party := input.Party; party != nil {
		if party.ID == "" || len(party.ID) > 128 || party.Size != nil && (len(party.Size) != 2 || party.Size[0] < 1 || party.Size[1] < party.Size[0]) {
			return nil, errors.New("invalid activity party")
		}
		status["party"] = party
	}
	if input.Assets != nil {
		assets := make(map[string]any, 4)
		for _, key := range []string{"large_image", "small_image", "large_text", "small_text"} {
			if value := input.Assets[key]; value != "" && len(value) <= 512 {
				assets[key] = value
			}
		}
		s.mu.Lock()
		if !p.currentLocked() {
			s.mu.Unlock()
			return nil, ErrNotLoggedIn
		}
		rc := s.rest.WithHeader("Authorization", s.token)
		s.mu.Unlock()
		ctx, cancel := context.WithTimeout(p.owner.ctx, 10*time.Second)
		defer cancel()
		if err := resolveActivityAssets(ctx, rc, p.owner.applicationID, assets); err != nil {
			return nil, err
		}
		status["assets"] = assets
	}
	result, err := json.Marshal(status)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	if !p.currentLocked() {
		s.mu.Unlock()
		return nil, ErrNotLoggedIn
	}
	s.embeddedActivities.main = &embeddedActivityPublication{owner: p.owner, activity: status}
	s.mu.Unlock()
	s.bus.Publish(localActivityTopic, nil)
	return result, nil
}

func (p *MainActivityPresence) InviteParty() string {
	s := p.session
	s.mu.Lock()
	defer s.mu.Unlock()
	active := s.embeddedActivities.main
	if !p.currentLocked() || active == nil || active.owner != p.owner {
		return ""
	}
	party, _ := active.activity["party"].(*types.ActivityParty)
	if party == nil || len(party.Size) == 2 && party.Size[0] >= party.Size[1] {
		return ""
	}
	if !s.st.ActivityPartyVisible(p.owner.applicationID) {
		return ""
	}
	return party.ID
}

func (p *MainActivityPresence) currentLocked() bool {
	s := p.session
	a := &s.embeddedActivities
	return p.owner.ctx.Err() == nil && s.ready.Load() && a.conn == s.conn && a.ctx != nil && a.ctx.Err() == nil && a.generation == p.owner.generation && time.Now().Before(p.expires)
}

func (p *MainActivityPresence) clear() {
	s := p.session
	s.mu.Lock()
	if active := s.embeddedActivities.main; active == nil || active.owner != p.owner {
		s.mu.Unlock()
		return
	}
	s.embeddedActivities.main = nil
	s.mu.Unlock()
	s.bus.Publish(localActivityTopic, nil)
}

func (p *MainActivityPresence) Close() {
	p.owner.cancel()
	p.clear()
}
