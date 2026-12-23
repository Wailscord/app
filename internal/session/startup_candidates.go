package session

import (
	"context"
	"encoding/json"
	"math/rand/v2"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk/snowflake"
)

const premiumApplicationID = "521842831262875670"

type startupCandidatesState struct {
	SurveyFetchedAt       map[string]int64          `json:"surveyFetchedAt,omitempty"`
	PromotionEntitlements map[string]bool           `json:"promotionEntitlements,omitempty"`
	CollectiblesMarketing map[string]marketingCache `json:"collectiblesMarketing,omitempty"`
	DetectableETags       map[string]string         `json:"detectableETags,omitempty"`
}

type marketingCache struct {
	FetchedAt int64           `json:"fetchedAt"`
	Body      json.RawMessage `json:"body"`
}

type candidateStamp struct {
	fetching bool
	at       time.Time
}

type startupCandidates struct {
	s           *Session
	ctx         context.Context
	file        *storage.File
	uid         string
	wg          sync.WaitGroup
	mu          sync.Mutex
	stamps      map[string]candidateStamp
	fetch       detectableFetcher
	do          func(context.Context, *httpx.Request) (*httpx.Response, error)
	closed      bool
	experiments map[uint32]int

	sessionID        string
	reconnect        chan struct{}
	sequencedRetryAt time.Time
	sequencedBackoff time.Duration
	viewActive       bool
	adSession        adSession
	ads              map[int]*startupAd
	facts            StartupFacts

	affinityMu      sync.Mutex
	dmAffinities    map[string]bool
	widgetScores    map[snowflake.ID]float64
	affinityFetched time.Time

	inventoryState
	inventoryConnected bool
	inventoryWake      chan struct{}
}

var candidateRuns sync.Map

func (s *Session) startCandidateRequests(ctx context.Context, file *storage.File, uid string) func() {
	ctx, cancel := context.WithCancel(ctx)
	c := &startupCandidates{
		s: s, ctx: ctx, file: file, uid: uid,
		stamps: make(map[string]candidateStamp), ads: make(map[int]*startupAd),
		fetch: s.http.Fetch, do: s.http.Do, reconnect: make(chan struct{}, 1),
		inventoryConnected: true, inventoryWake: make(chan struct{}, 1),
	}
	if raw, ok := s.State().ReadyField("session_id"); ok {
		_ = json.Unmarshal(raw, &c.sessionID)
	}
	c.loadExperiments()
	s.mu.Lock()
	if ctx.Err() != nil || s.conn == nil || s.userID != uid {
		s.mu.Unlock()
		return cancel
	}
	candidateRuns.Store(s, c)
	s.mu.Unlock()
	unsubscribe := s.bus.Subscribe(TopicDispatchPrefix+"*", func(e bus.Event) {
		switch strings.TrimPrefix(e.Topic, TopicDispatchPrefix) {
		case "RESUMED":
			c.goRun(c.fetchSurvey)
		case "READY":
			c.handleReady()
		case "STATE_UPDATE":
			c.loadExperiments()
		case "CONTENT_INVENTORY_INBOX_STALE":
			if d, ok := e.Payload.(gateway.Dispatch); ok {
				var signal inventorySignal
				if json.Unmarshal(d.Data, &signal) == nil {
					signal.stale = true
					c.signalInventory(signal)
				}
			}
		}
	})
	unsubscribeConnection := s.bus.Subscribe(TopicConnection, func(e bus.Event) {
		if connection, ok := e.Payload.(ConnectionEvent); ok {
			connected := (connection.State == "ready" || connection.State == "resumed") && s.MatchesLogin(c.uid)
			c.signalInventory(inventorySignal{connected: &connected})
		}
	})
	c.connectionOpen()
	c.goRun(func() { c.fetchUserAffinities(false) })
	c.goRun(c.runQuestTimers)
	c.goRun(c.watchInventory)
	c.goRun(c.runDetectables)
	s.OnRouteView(s.id.Location())
	return func() {
		unsubscribe()
		unsubscribeConnection()
		c.mu.Lock()
		c.closed = true
		c.inventoryState = inventoryState{}
		candidateRuns.CompareAndDelete(s, c)
		c.mu.Unlock()
		cancel()
		c.wg.Wait()
	}
}

func (c *startupCandidates) goRun(fn func()) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed {
		return
	}
	c.wg.Go(func() {
		if c.ctx.Err() == nil {
			fn()
		}
	})
}

func (c *startupCandidates) handleReady() {
	raw, _ := c.s.State().ReadyField("session_id")
	var id string
	if json.Unmarshal(raw, &id) != nil {
		return
	}
	c.mu.Lock()
	if c.closed || c.ctx.Err() != nil || c.sessionID == id {
		c.mu.Unlock()
		return
	}
	c.sessionID = id
	c.facts.FriendSuggestions = nil
	delete(c.stamps, "friend-suggestions")
	delete(c.stamps, "quests")
	hadInventory := !c.inventoryFeed.empty()
	c.inventoryState = inventoryState{}
	c.inventoryConnected = false
	c.mu.Unlock()
	if hadInventory {
		c.notifyInventory()
	}
	c.loadExperiments()
	c.connectionOpen()
	select {
	case c.reconnect <- struct{}{}:
	default:
	}
}

func (c *startupCandidates) connectionOpen() {
	c.goRun(c.fetchSurvey)
	c.goRun(c.fetchPromotions)
	c.goRun(c.fetchMarketing)
	c.goRun(c.fetchSequencedOffers)
	c.goRun(c.fetchPremiumOffer)
	c.goRun(c.fetchCheckoutRecovery)
	c.goRun(c.fetchFriendSuggestions)
	if !c.s.id.Mobile() {
		c.goRun(c.fetchMaintenance)
	}
}

func (c *startupCandidates) marketingPlatform() string {
	if c.s.id.Mobile() {
		return "1"
	}
	return "0"
}

func (s *Session) OnRouteView(path string) {
	run, ok := candidateRuns.Load(s)
	if !ok {
		return
	}
	c := run.(*startupCandidates)
	path, _, _ = strings.Cut(path, "?")
	active := path == "/app" || strings.HasPrefix(path, "/channels/")
	c.mu.Lock()
	mounted := active && !c.viewActive
	c.viewActive = active
	c.mu.Unlock()
	if mounted {
		c.goRun(c.fetchFractionalEntitlements)
		c.goRun(func() { c.fetchAd(1) })
	}
}

func (c *startupCandidates) begin(key string, age time.Duration) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.beginLocked(key, age)
}

func (c *startupCandidates) beginLocked(key string, age time.Duration) bool {
	stamp := c.stamps[key]
	if stamp.fetching || (!stamp.at.IsZero() && (age < 0 || time.Since(stamp.at) <= age)) {
		return false
	}
	stamp.fetching = true
	c.stamps[key] = stamp
	return true
}

func (c *startupCandidates) end(key string, success bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.endLocked(key, success)
}

func (c *startupCandidates) endLocked(key string, success bool) {
	stamp := c.stamps[key]
	stamp.fetching = false
	if success {
		stamp.at = time.Now()
	}
	c.stamps[key] = stamp
}

func (c *startupCandidates) get(path string) (json.RawMessage, error) {
	raw, err := c.s.rest.Do(c.ctx, http.MethodGet, path, nil, nil)
	if err != nil && c.ctx.Err() == nil {
		c.s.log.Debug("startup fetch", "path", path, "err", err)
	}
	return raw, err
}

func (c *startupCandidates) fetchSurvey() {
	if !c.begin("survey", 0) {
		return
	}
	defer c.end("survey", false)
	var p startupState
	if err := c.file.Load(&p); err != nil {
		c.s.log.Warn("load survey cache", "err", err)
	}
	if at := p.SurveyFetchedAt[c.uid]; at != 0 && time.Now().UnixMilli()-at < (24*time.Hour).Milliseconds() {
		return
	}
	_, _ = c.get("/users/@me/survey?supports_native=true&disable_auto_seen=true")
	if c.ctx.Err() != nil {
		return
	}
	c.s.updateStartupState(c.file, func(p *startupState) {
		if p.SurveyFetchedAt == nil {
			p.SurveyFetchedAt = make(map[string]int64)
		}
		p.SurveyFetchedAt[c.uid] = time.Now().UnixMilli()
	})
}

func (c *startupCandidates) fetchFractionalEntitlements() {
	if c.begin("fractional-entitlements", -1) {
		_, err := c.get("/users/@me/entitlements?with_sku=false&with_application=false&entitlement_type=11&exclude_ended=true")
		c.end("fractional-entitlements", err == nil)
	}
	if c.begin("premium-entitlements", -1) {
		_, err := c.get("/applications/" + premiumApplicationID + "/entitlements?exclude_consumed=true")
		c.end("premium-entitlements", err == nil)
	}
}

func (c *startupCandidates) fetchPromotions() {
	if !c.begin("promotions", -1) {
		return
	}
	raw, err := c.get("/promotions?locale=" + url.QueryEscape(c.s.id.Locale()) + "&platform=" + c.marketingPlatform())
	if err != nil {
		c.end("promotions", false)
		return
	}
	if json.Valid(raw) {
		c.updateFacts(func(f *StartupFacts) { f.Promotions = raw })
	}
	var p startupState
	if err := c.file.Load(&p); err != nil {
		c.s.log.Warn("load promotion cache", "err", err)
	}
	if !p.PromotionEntitlements[c.uid] {
		if _, err := c.get("/applications/" + premiumApplicationID + "/entitlements?exclude_consumed=false"); err != nil {
			c.end("promotions", false)
			return
		}
		c.s.updateStartupState(c.file, func(p *startupState) {
			if p.PromotionEntitlements == nil {
				p.PromotionEntitlements = make(map[string]bool)
			}
			p.PromotionEntitlements[c.uid] = true
		})
	}
	c.end("promotions", true)
}

func (c *startupCandidates) fetchMarketing() {
	if !c.begin("marketing", 0) {
		return
	}
	ttls := [...]time.Duration{0, time.Hour, 3 * time.Hour, 6 * time.Hour, 24 * time.Hour}
	variant, _ := c.experiment(903517929)
	var ttl time.Duration
	if variant >= 0 && variant < len(ttls) {
		ttl = ttls[variant]
	}
	var p startupState
	if err := c.file.Load(&p); err != nil {
		c.s.log.Warn("load collectibles cache", "err", err)
	}
	cache := p.CollectiblesMarketing[c.uid]
	age := time.Now().UnixMilli() - cache.FetchedAt
	if ttl > 0 && len(cache.Body) > 0 && age >= 0 && age < ttl.Milliseconds() {
		c.end("marketing", true)
		c.updateFacts(func(f *StartupFacts) { f.ShopMarketing = cache.Body })
		return
	}
	raw, err := c.get("/users/@me/collectibles-marketing?platform=" + c.marketingPlatform())
	c.end("marketing", err == nil)
	if err == nil {
		c.s.updateStartupState(c.file, func(p *startupState) {
			if p.CollectiblesMarketing == nil {
				p.CollectiblesMarketing = make(map[string]marketingCache)
			}
			p.CollectiblesMarketing[c.uid] = marketingCache{time.Now().UnixMilli(), raw}
		})
		if json.Valid(raw) {
			c.updateFacts(func(f *StartupFacts) { f.ShopMarketing = raw })
		}
	}
}

func (c *startupCandidates) fetchSequencedOffers() {
	c.mu.Lock()
	coolingDown := time.Now().Before(c.sequencedRetryAt)
	c.mu.Unlock()
	if coolingDown || !c.begin("sequenced-offers", 30*time.Minute-time.Nanosecond) {
		return
	}
	ctx, cancel := context.WithTimeout(c.ctx, 10*time.Second)
	defer cancel()
	_, err := c.s.rest.Do(ctx, http.MethodGet, "/collectibles-collection-sequenced-offers", nil, nil)
	c.end("sequenced-offers", err == nil)
	c.mu.Lock()
	defer c.mu.Unlock()
	if err == nil {
		c.sequencedRetryAt, c.sequencedBackoff = time.Time{}, 0
		return
	}
	if c.sequencedBackoff == 0 {
		c.sequencedBackoff = 10 * time.Second
	}
	c.sequencedBackoff = min(30*time.Minute, time.Duration(float64(c.sequencedBackoff)*(1+2*rand.Float64())))
	c.sequencedRetryAt = time.Now().Add(c.sequencedBackoff)
}

func (c *startupCandidates) fetchPremiumOffer() {
	me, ok := c.s.State().Me()
	if !ok || !me.Verified || me.PremiumType != 0 || !c.begin("premium-offer", 0) {
		return
	}
	raw, err := c.s.rest.Do(c.ctx, http.MethodPost, "/users/@me/billing/user-offer", nil, json.RawMessage(`{"allow_triggers":true}`))
	c.end("premium-offer", err == nil)
	if err == nil && json.Valid(raw) {
		c.updateFacts(func(f *StartupFacts) { f.PremiumOffer = raw })
	}
}

func (c *startupCandidates) fetchCheckoutRecovery() {
	me, ok := c.s.State().Me()
	if !ok || !me.Verified || me.PremiumType != 0 || !c.begin("checkout-recovery", -1) {
		return
	}
	raw, err := c.get("/users/@me/billing/checkout-recovery")
	c.end("checkout-recovery", true)
	if err != nil {
		return
	}
	var response struct {
		Eligible bool `json:"is_eligible"`
	}
	if json.Unmarshal(raw, &response) != nil || !response.Eligible {
		return
	}
	raw, err = c.get("/users/@me/billing/payment-sources")
	var sources []json.RawMessage
	if err == nil && json.Unmarshal(raw, &sources) == nil && len(sources) > 0 {
		c.updateFacts(func(f *StartupFacts) { f.CheckoutRecovery = true })
	}
}

func (c *startupCandidates) experiment(hash uint32) (int, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	variant, ok := c.experiments[hash]
	if !ok {
		return -1, false
	}
	return variant, true
}

func (c *startupCandidates) loadExperiments() {
	raw, _ := c.s.State().ReadyField("apex_experiments")
	var apex struct {
		Assignments map[string]map[string]struct {
			Assignments [][]json.RawMessage `json:"assignments"`
		} `json:"assignments"`
	}
	assignments := make(map[uint32]int)
	_ = json.Unmarshal(raw, &apex)
	for _, row := range apex.Assignments["1"][c.uid].Assignments {
		if len(row) < 2 {
			continue
		}
		var name uint32
		var variant, flags int
		if json.Unmarshal(row[0], &name) != nil || json.Unmarshal(row[1], &variant) != nil {
			continue
		}
		if len(row) > 2 {
			_ = json.Unmarshal(row[2], &flags)
		}
		if flags&8 == 0 {
			assignments[name] = variant
		} else {
			delete(assignments, name)
		}
	}
	c.mu.Lock()
	c.experiments = assignments
	c.mu.Unlock()
}
