package session

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"sync"

	"github.com/Wailscord/app/sdk/snowflake"
)

type oauthWatch struct {
	digest [sha256.Size]byte
	cancel context.CancelFunc
}

type oauthWatches struct {
	mu     sync.Mutex
	active map[*oauthWatch]struct{}
}

func (s *Session) WatchOAuthToken(token string, cancel context.CancelFunc) func() {
	watch := &oauthWatch{digest: sha256.Sum256([]byte(token)), cancel: cancel}
	w := &s.oauth
	w.mu.Lock()
	if w.active == nil {
		w.active = make(map[*oauthWatch]struct{})
	}
	w.active[watch] = struct{}{}
	w.mu.Unlock()
	return func() {
		w.mu.Lock()
		delete(w.active, watch)
		w.mu.Unlock()
	}
}

func (s *Session) revokeOAuthToken(raw json.RawMessage) {
	var event struct {
		AccessToken string `json:"access_token"`
	}
	if jsonv2.Unmarshal(raw, &event) != nil || event.AccessToken == "" {
		return
	}
	digest := sha256.Sum256([]byte(event.AccessToken))
	w := &s.oauth
	w.mu.Lock()
	for watch := range w.active {
		if watch.digest == digest {
			delete(w.active, watch)
			watch.cancel()
		}
	}
	w.mu.Unlock()

	s.mu.Lock()
	changed := false
	for id, lease := range s.embeddedActivities.leases {
		if lease.ctx.Err() != nil {
			s.closeEmbeddedActivityLocked(id, lease)
			changed = true
		}
	}
	s.mu.Unlock()
	if changed {
		s.bus.Publish(localActivityTopic, nil)
	}
}

func publicOAuthChange(raw json.RawMessage, created bool) json.RawMessage {
	var grant struct {
		ID            snowflake.ID `json:"id"`
		ApplicationID snowflake.ID `json:"application_id,omitzero"`
		Application   *struct {
			ID snowflake.ID `json:"id"`
		} `json:"application,omitempty"`
	}
	if jsonv2.Unmarshal(raw, &grant) != nil || grant.ID == 0 {
		return nil
	}
	if created {
		if grant.Application == nil || grant.Application.ID == 0 {
			return nil
		}
		grant.ApplicationID = 0
	} else {
		if grant.ApplicationID == 0 {
			return nil
		}
		grant.Application = nil
	}
	data, _ := json.Marshal(grant)
	return data
}
