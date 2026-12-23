package session

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

const statusAPI = "https://status.discord.com/api/v2/"

type FriendSuggestion struct {
	User    json.RawMessage          `json:"suggested_user"`
	Reasons []FriendSuggestionReason `json:"reasons"`
}

type FriendSuggestionReason struct {
	PlatformType string `json:"platform_type"`
	Name         string `json:"name"`
}

type Maintenance struct {
	ID    string     `json:"id"`
	Start time.Time  `json:"scheduled_for"`
	End   *time.Time `json:"scheduled_until"`
}

type StartupFacts struct {
	Maintenance       *Maintenance       `json:"maintenance"`
	FriendSuggestions []FriendSuggestion `json:"friendSuggestions"`
	PremiumOffer      json.RawMessage    `json:"premiumOffer"`
	CheckoutRecovery  bool               `json:"checkoutRecovery"`
	Promotions        json.RawMessage    `json:"promotions"`
	ShopMarketing     json.RawMessage    `json:"shopMarketing"`
}

type StatusIncident struct {
	Name string `json:"name"`
	Body string `json:"body"`
}

func (s *Session) SetStartupFactsNotifier(notify func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.factsChanged = notify
}

func (s *Session) StartupFacts(account snowflake.ID, sessionID string) StartupFacts {
	s.mu.Lock()
	defer s.mu.Unlock()
	var facts StartupFacts
	s.withInventoryLocked(account, sessionID, func(c *startupCandidates) {
		facts = c.facts
		facts.FriendSuggestions = slices.Clone(facts.FriendSuggestions)
	})
	return facts
}

func (c *startupCandidates) updateFacts(change func(*StartupFacts)) {
	c.s.mu.Lock()
	notify := c.s.factsChanged
	c.s.mu.Unlock()
	c.mu.Lock()
	active := !c.closed && c.ctx.Err() == nil
	if active {
		change(&c.facts)
	}
	c.mu.Unlock()
	if active && notify != nil {
		notify()
	}
}

func (c *startupCandidates) fetchFriendSuggestions() {
	raw, ok := c.s.State().ReadyField("friend_suggestion_count")
	var count int
	if !ok || json.Unmarshal(raw, &count) != nil || count <= 0 || !c.begin("friend-suggestions", -1) {
		return
	}
	body, err := c.get("/friend-suggestions")
	var suggestions []FriendSuggestion
	if err == nil {
		err = json.Unmarshal(body, &suggestions)
	}
	c.end("friend-suggestions", err == nil)
	if err == nil {
		c.updateFacts(func(f *StartupFacts) { f.FriendSuggestions = suggestions })
	}
}

func (c *startupCandidates) fetchMaintenance() {
	body, err := fetchStatus(c.ctx, c.fetch, "scheduled-maintenances/upcoming.json")
	var page struct {
		Maintenances []*Maintenance `json:"scheduled_maintenances"`
	}
	if err == nil {
		err = json.Unmarshal(body, &page)
	}
	if err != nil {
		if c.ctx.Err() == nil {
			c.s.log.Debug("scheduled maintenance", "err", err)
		}
		return
	}
	var next *Maintenance
	if len(page.Maintenances) > 0 {
		next = page.Maintenances[0]
	}
	c.updateFacts(func(f *StartupFacts) { f.Maintenance = next })
}

func fetchStatus(ctx context.Context, fetch detectableFetcher, page string) ([]byte, error) {
	var body bytes.Buffer
	_, err := readExternal(ctx, fetch, statusAPI+page, http.Header{}, func(r io.Reader) error {
		_, err := body.ReadFrom(r)
		return err
	})
	return body.Bytes(), err
}

func (s *Session) StatusIncident(ctx context.Context) (*StatusIncident, error) {
	type entry struct {
		Name    string `json:"name"`
		Updates []struct {
			Body string `json:"body"`
		} `json:"incident_updates"`
	}
	var page struct {
		Incidents    []entry `json:"incidents"`
		Maintenances []entry `json:"scheduled_maintenances"`
	}
	for _, path := range []string{"scheduled-maintenances/active.json", "incidents/unresolved.json"} {
		body, err := fetchStatus(ctx, s.http.Fetch, path)
		if err != nil {
			return nil, fmt.Errorf("fetch status page: %w", err)
		}
		if err := json.Unmarshal(body, &page); err != nil {
			return nil, fmt.Errorf("decode status page: %w", err)
		}
	}
	current := page.Incidents
	if len(current) == 0 {
		current = page.Maintenances
	}
	if len(current) == 0 {
		return nil, nil
	}
	incident := &StatusIncident{Name: current[0].Name}
	if len(current[0].Updates) > 0 {
		incident.Body = current[0].Updates[0].Body
	}
	return incident, nil
}
