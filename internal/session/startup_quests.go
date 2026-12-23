package session

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/rand/v2"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"uuid"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

type adSession struct {
	id      string
	created time.Time
	used    time.Time
}

type startupAd struct {
	fetching    bool
	expiresAt   time.Time
	lastSuccess time.Time
	attemptedAt time.Time
	retryAt     time.Time
	backoff     time.Duration
}

type startupAdResponse struct {
	TTL       *float64 `json:"response_ttl_seconds"`
	Decisions []struct {
		TTL *float64 `json:"response_ttl_seconds"`
	} `json:"decisions"`
	Quest *struct {
		ID string `json:"id"`
	} `json:"quest"`
	Creative *struct {
		Type    string `json:"creative_type"`
		Content struct {
			ID string `json:"id"`
		} `json:"creative_content"`
	} `json:"creative"`
	UserStatus *struct {
		QuestID string `json:"quest_id"`
	} `json:"user_status"`
}

func (c *startupCandidates) runQuestTimers() {
	questDelay, heroDelay := c.questDelays(false)
	quests, hero := time.NewTimer(questDelay), time.NewTimer(heroDelay)
	defer quests.Stop()
	defer hero.Stop()
	tick := time.NewTicker(30 * time.Second)
	defer tick.Stop()
	var ticks int
	for {
		select {
		case <-c.ctx.Done():
			return
		case <-c.reconnect:
			questDelay, heroDelay = c.questDelays(true)
			quests.Reset(questDelay)
			hero.Reset(heroDelay)
			tick.Reset(30 * time.Second)
			ticks = 0
		case <-quests.C:
			c.goRun(func() { c.fetchQuests(5 * time.Minute) })
		case <-hero.C:
			c.goRun(func() { c.fetchAd(3) })
		case <-tick.C:
			ticks++
			c.pollQuestPlacements(ticks%60 == 0)
		}
	}
}

func (c *startupCandidates) questDelays(reconnect bool) (time.Duration, time.Duration) {
	jitterMS := 5000
	if variant, _ := c.experiment(1494508644); reconnect && variant == 1 {
		jitterMS = 60000
	}
	quests := time.Duration(rand.IntN(jitterMS)) * time.Millisecond
	return quests, quests + time.Duration(rand.IntN(jitterMS))*time.Millisecond
}

func (c *startupCandidates) pollQuestPlacements(halfHour bool) {
	c.mu.Lock()
	active := c.viewActive
	hero := c.ads[3]
	heroDue := hero == nil || time.Since(hero.attemptedAt) >= 55*time.Minute
	questDue := time.Since(c.stamps["quests-attempt"].at) > 24*time.Hour
	c.mu.Unlock()
	if active {
		c.goRun(func() { c.fetchAd(1) })
	}
	if halfHour {
		if questDue {
			c.goRun(func() { c.fetchQuests(0) })
		}
		if heroDue {
			c.goRun(func() { c.fetchAd(3) })
		}
	}
}

func (c *startupCandidates) fetchQuests(maxAge time.Duration) {
	st := c.s.State()
	if me, ok := st.Me(); !ok || me.ID.String() != c.uid || c.ctx.Err() != nil {
		return
	}
	c.mu.Lock()
	if !c.beginLocked("quests", maxAge) {
		c.mu.Unlock()
		return
	}
	sessionID := c.sessionID
	c.stamps["quests-attempt"] = candidateStamp{at: time.Now()}
	c.mu.Unlock()
	apply := st.BeginActivityQuestRequest(0)
	raw, err := c.get(rest.Endpoints.QuestsCurrentQuests())
	if err == nil && c.ctx.Err() == nil && st == c.s.State() {
		apply(raw)
	}
	c.mu.Lock()
	if sessionID == c.sessionID {
		c.endLocked("quests", err == nil)
	}
	c.mu.Unlock()
}

func (scope requestScope) beginQuestRequest(method, path string, query url.Values) func(json.RawMessage) {
	if len(query) != 0 {
		return nil
	}
	if method == http.MethodGet && path == rest.Endpoints.QuestsCurrentQuests() {
		return scope.st.BeginActivityQuestRequest(0)
	}
	if method == http.MethodPost {
		route, ok := strings.CutPrefix(path, "/quests/")
		if !ok {
			return nil
		}
		if value, ok := strings.CutSuffix(route, "/enroll"); ok {
			id, err := snowflake.Parse(value)
			if err == nil && id != 0 && id.String() == value {
				return scope.st.BeginActivityQuestRequest(id)
			}
		}
	}
	return nil
}

func (c *startupCandidates) adSessionID(now time.Time) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	session := &c.adSession
	if session.id == "" || now.Before(session.created) || now.Sub(session.used) > 30*time.Minute || now.Sub(session.created) > 12*time.Hour {
		*session = adSession{id: uuid.New().String(), created: now, used: now}
	}
	return session.id
}

func (c *startupCandidates) adQuery(path string) string {
	c.s.id.TouchHeartbeatSession()
	if id, _, ok := c.s.id.HeartbeatSession(); ok {
		path += "&client_heartbeat_session_id=" + url.QueryEscape(id)
	}
	return path + "&client_ad_session_id=" + url.QueryEscape(c.adSessionID(time.Now()))
}

const heroDecisionPath = "/quests/get-decisions?placement=3&num_decisions_requested=1"
const questContext = `{"connection_type":"unknown"}`

func (s *Session) questDelivery(uid, method, path string, query url.Values, body json.RawMessage, options *RequestOptions) (string, url.Values, json.RawMessage, error) {
	decision := method == http.MethodGet && path == "/quests/get-decisions" && query.Get("placement") == "3" && query.Get("num_decisions_requested") == "1"
	claim := method == http.MethodPost && strings.HasPrefix(path, "/quests/creatives/") && strings.HasSuffix(path, "/claim-reward")
	if !decision && !claim {
		return path, query, body, nil
	}
	run, ok := candidateRuns.Load(s)
	if !ok {
		return "", nil, nil, errors.New("Quest delivery is not active")
	}
	c := run.(*startupCandidates)
	if c.uid != uid || c.ctx.Err() != nil {
		return "", nil, nil, errAccountChanged
	}
	if decision {
		options.Context = json.RawMessage(questContext)
		return c.adQuery(heroDecisionPath), nil, body, nil
	}
	id := strings.TrimSuffix(strings.TrimPrefix(path, "/quests/creatives/"), "/claim-reward")
	if n, err := strconv.ParseUint(id, 10, 64); err != nil || n == 0 || strconv.FormatUint(n, 10) != id {
		return "", nil, nil, errors.New("invalid Quest creative")
	}
	var input struct {
		Type      int     `json:"ad_creative_type"`
		Decision  *string `json:"decision_metadata_sealed"`
		Traffic   *string `json:"traffic_metadata_sealed"`
		Ad        string  `json:"client_ad_session_id"`
		Heartbeat string  `json:"client_heartbeat_session_id,omitempty"`
	}
	if err := json.Unmarshal(body, &input); err != nil || input.Type != 2 {
		return "", nil, nil, errors.New("invalid Quest series claim")
	}
	input.Ad = c.adSessionID(time.Now())
	s.id.TouchHeartbeatSession()
	input.Heartbeat, _, _ = s.id.HeartbeatSession()
	data, err := json.Marshal(input)
	return path, nil, data, err
}

func (c *startupCandidates) fetchAd(placement int) {
	sharedHero, _ := c.experiment(2944248403)
	if (placement == 1 || sharedHero >= 2) && !c.s.focused.Load() {
		return
	}
	now := time.Now()
	c.mu.Lock()
	ad := c.ads[placement]
	if ad == nil {
		ad = &startupAd{}
		c.ads[placement] = ad
	}
	fresh := !ad.expiresAt.Before(now)
	if placement == 3 && sharedHero < 2 {
		fresh = !ad.lastSuccess.IsZero() && now.Sub(ad.lastSuccess) <= 5*time.Minute
	}
	if ad.fetching || fresh || now.Before(ad.retryAt) {
		c.mu.Unlock()
		return
	}
	ad.fetching, ad.attemptedAt = true, now
	c.mu.Unlock()

	fullStatus, _ := c.experiment(681027080)
	if placement == 1 && fullStatus < 1 {
		c.fetchQuests(0)
	}
	path := "/quests/decision?placement=" + strconv.Itoa(placement)
	if placement == 3 {
		path = heroDecisionPath
	}
	path = c.adQuery(path)
	contextHeader := base64.StdEncoding.EncodeToString([]byte(questContext))
	raw, err := c.s.rest.WithHeader("X-Context-Properties", contextHeader).Do(c.ctx, http.MethodGet, path, nil, nil)
	var response startupAdResponse
	if err == nil {
		err = json.Unmarshal(raw, &response)
	}
	c.mu.Lock()
	ad.fetching = false
	if err != nil {
		if ad.backoff == 0 {
			ad.backoff = 30 * time.Second
		}
		ad.backoff = min(10*time.Minute, time.Duration(float64(ad.backoff)*(1+2*rand.Float64())))
		ad.retryAt = time.Now().Add(ad.backoff)
	} else {
		ttlSeconds := response.TTL
		if placement == 3 && len(response.Decisions) > 0 {
			ttlSeconds = response.Decisions[0].TTL
		}
		ttl := 6 * time.Hour
		if ttlSeconds != nil && *ttlSeconds > 0 && *ttlSeconds < 6*60*60 {
			ttl = time.Duration(*ttlSeconds * float64(time.Second))
		}
		ad.expiresAt, ad.lastSuccess = now.Add(ttl), time.Now()
		ad.backoff, ad.retryAt = 0, time.Time{}
	}
	c.mu.Unlock()
	if err == nil && placement == 1 && fullStatus >= 1 {
		questID := ""
		if response.Quest != nil {
			questID = response.Quest.ID
		}
		if response.Creative != nil && response.Creative.Type == "quest" {
			questID = response.Creative.Content.ID
		}
		if questID != "" && (response.UserStatus == nil || response.UserStatus.QuestID != questID) {
			c.fetchQuests(0)
		}
	}
}
