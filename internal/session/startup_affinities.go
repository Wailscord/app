package session

import (
	"context"
	"encoding/json"
	"math/rand/v2"
	"net/http"
	"strconv"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *Session) personalizationAllowed() bool {
	var consent struct {
		Personalization struct {
			Consented bool `json:"consented"`
		} `json:"personalization"`
	}
	raw, ok := s.State().ReadyField("consents")
	return ok && json.Unmarshal(raw, &consent) == nil && consent.Personalization.Consented
}

const friendsWidgetExperiment = 208675351

func (c *startupCandidates) fetchUserAffinities(forView bool) map[string]bool {
	c.affinityMu.Lock()
	defer c.affinityMu.Unlock()
	if c.ctx.Err() != nil || !c.s.personalizationAllowed() {
		c.dmAffinities = nil
		c.widgetScores = nil
		c.affinityFetched = time.Time{}
		return nil
	}
	if !c.affinityFetched.IsZero() && time.Since(c.affinityFetched) <= userAffinitiesMaxAge {
		return c.dmAffinities
	}
	if !forView {
		var p startupState
		if err := c.file.Load(&p); err == nil && time.Now().UnixMilli()-p.UserAffinitiesAt[c.uid] <= userAffinitiesMaxAge.Milliseconds() {
			return nil
		}
	}
	raw, err := startupGET(c.ctx, c.s.rest, "/users/@me/affinities/v2/users", 3)
	if err != nil {
		c.s.log.Debug("fetch user affinities", "err", err)
		return nil
	}
	var data struct {
		Users []struct {
			ID            string  `json:"other_user_id"`
			Probability   float64 `json:"dm_probability"`
			Communication float64 `json:"communication_probability"`
		} `json:"user_affinities"`
	}
	if json.Unmarshal(raw, &data) != nil || c.ctx.Err() != nil || !c.s.personalizationAllowed() {
		return nil
	}
	positive := make(map[string]bool)
	var scores map[snowflake.ID]float64
	if bucket, _ := c.experiment(friendsWidgetExperiment); bucket == 1 {
		scores = make(map[snowflake.ID]float64)
	}
	for _, user := range data.Users {
		if user.Probability > 0 {
			positive[user.ID] = true
		}
		if scores != nil && user.Communication > 0 {
			if id, err := snowflake.Parse(user.ID); err == nil && id.String() == user.ID {
				scores[id] = user.Communication
			}
		}
	}
	c.dmAffinities, c.widgetScores, c.affinityFetched = positive, scores, time.Now()
	c.s.updateStartupState(c.file, func(p *startupState) {
		if p.UserAffinitiesAt == nil {
			p.UserAffinitiesAt = make(map[string]int64)
		}
		p.UserAffinitiesAt[c.uid] = c.affinityFetched.UnixMilli()
	})
	return positive
}

func (s *Session) FriendsWidgetOrder(account snowflake.ID, sessionID string) state.FriendsWidgetOrder {
	current := func() *startupCandidates {
		s.mu.Lock()
		defer s.mu.Unlock()
		var run *startupCandidates
		s.withInventoryLocked(account, sessionID, func(c *startupCandidates) {
			if c.experiments[friendsWidgetExperiment] == 1 {
				run = c
			}
		})
		return run
	}
	c := current()
	if c == nil || c.fetchUserAffinities(true) == nil {
		return state.FriendsWidgetOrder{}
	}
	c.affinityMu.Lock()
	scores := c.widgetScores
	c.affinityMu.Unlock()
	order := s.State().RankWidgetPeople(account, scores)
	if current() != c || !s.personalizationAllowed() {
		return state.FriendsWidgetOrder{}
	}
	return order
}

func (s *Session) HasDMAffinity(account snowflake.ID, sessionID string, recipient snowflake.ID) bool {
	value, _ := candidateRuns.Load(s)
	c, ok := value.(*startupCandidates)
	if !ok || recipient == 0 || recipient == account || sessionID == "" {
		return false
	}
	current := func() bool {
		s.mu.Lock()
		run, _ := candidateRuns.Load(s)
		active := run == c && s.activeAccount(account) && c.uid == s.userID
		s.mu.Unlock()
		c.mu.Lock()
		defer c.mu.Unlock()
		return active && !c.closed && c.ctx.Err() == nil && c.sessionID == sessionID
	}
	return current() && c.fetchUserAffinities(true)[recipient.String()] && current() && s.personalizationAllowed()
}

func startupGET(ctx context.Context, client *rest.Client, path string, retries int) (json.RawMessage, error) {
	backoff := 500 * time.Millisecond
	for failed := 0; ; failed++ {
		request := client
		if failed > 0 {
			request = client.WithHeader("X-Failed-Requests", strconv.Itoa(failed))
		}
		raw, err := request.Do(ctx, http.MethodGet, path, nil, nil)
		if err == nil || failed >= retries || !startupRetryable(ctx, err) {
			return raw, err
		}
		backoff = min(5*time.Second, time.Duration(float64(backoff)*(1+2*rand.Float64())))
		if !sleepCtx(ctx, backoff) {
			return nil, context.Cause(ctx)
		}
	}
}
