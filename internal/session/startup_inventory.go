package session

import (
	"encoding/json"
	"math"
	"math/rand/v2"
	"net/http"
	"net/url"
	"slices"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/sdk/snowflake"
)

type inventoryState struct {
	inventoryFeed
	inventoryLoaded     bool
	inventoryHidden     bool
	inventoryNext       time.Time
	inventoryToken      *string
	inventoryStaleAfter *time.Duration
	inventoryFailures   int
	inventoryPending    bool
	inventorySignal     inventorySignal
}

type inventorySignal struct {
	RefreshAfterMS *float64 `json:"refresh_after_ms"`
	stale          bool
	connected      *bool
}

func (s *Session) SetActivityInventoryNotifier(notify func()) {
	s.mu.Lock()
	s.inventoryChanged = notify
	s.mu.Unlock()
}

func (c *startupCandidates) inventoryOwnerLocked() bool {
	s := c.s
	current, _ := candidateRuns.Load(s)
	return current == c && s.conn != nil && s.userID == c.uid && c.ctx.Err() == nil
}

func (c *startupCandidates) notifyInventory() {
	s := c.s
	s.mu.Lock()
	notify := s.inventoryChanged
	active := c.inventoryOwnerLocked()
	s.mu.Unlock()
	if active && notify != nil {
		notify()
	}
}

func (s *Session) withInventoryLocked(account snowflake.ID, sessionID string, use func(*startupCandidates)) bool {
	run, _ := candidateRuns.Load(s)
	c, ok := run.(*startupCandidates)
	if !ok || sessionID == "" || !s.activeAccount(account) || c.uid != s.userID {
		return false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed || c.ctx.Err() != nil || c.sessionID != sessionID {
		return false
	}
	use(c)
	return true
}

func (s *Session) inventorySnapshot(account snowflake.ID, sessionID string) (inventoryFeed, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var feed inventoryFeed
	var hidden bool
	s.withInventoryLocked(account, sessionID, func(c *startupCandidates) {
		feed, hidden = c.inventoryFeed, c.inventoryHidden
	})
	return feed, hidden
}

func (s *Session) MemberActivityVisibility(account snowflake.ID, sessionID string, hidden bool) func() error {
	return func() error {
		if !s.withInventoryLocked(account, sessionID, func(c *startupCandidates) {
			if c.inventoryHidden != hidden {
				c.inventoryHidden = hidden
				c.wakeInventory()
			}
		}) {
			return ErrNotLoggedIn
		}
		return nil
	}
}

func (s *Session) ActivityInventory(account snowflake.ID, sessionID string) []ActivityInventoryEntry {
	feed, _ := s.inventorySnapshot(account, sessionID)
	entries := feed.inventoryEntries
	out := make([]ActivityInventoryEntry, len(entries))
	for i, entry := range entries {
		out[i] = entry
		out[i].Participants = slices.Clone(entry.Participants)
	}
	return out
}

func (c *startupCandidates) signalInventory(signal inventorySignal) {
	c.mu.Lock()
	if signal.connected != nil {
		c.inventoryConnected = *signal.connected
	}
	if signal.stale {
		c.inventorySignal.stale = true
		c.inventorySignal.RefreshAfterMS = signal.RefreshAfterMS
	}
	c.mu.Unlock()
	c.wakeInventory()
}

func (c *startupCandidates) wakeInventory() {
	select {
	case c.inventoryWake <- struct{}{}:
	default:
	}
}

func (c *startupCandidates) takeInventorySignal() {
	c.mu.Lock()
	defer c.mu.Unlock()
	signal := c.inventorySignal
	c.inventorySignal = inventorySignal{}
	if !signal.stale || c.inventoryStaleAfter == nil {
		return
	}
	delay := *c.inventoryStaleAfter
	if signal.RefreshAfterMS != nil {
		delay = inventoryDelay(*signal.RefreshAfterMS)
	}
	if next := time.Now().Add(delay); next.After(c.inventoryNext) {
		c.inventoryNext = next
	}
	c.inventoryPending = true
}

func inventoryDelay(ms float64) time.Duration {
	if ms >= float64(math.MaxInt64)/float64(time.Millisecond) {
		return math.MaxInt64
	}
	return time.Duration(max(0, ms) * float64(time.Millisecond))
}

func (c *startupCandidates) waitInventory(deadline <-chan time.Time) bool {
	select {
	case <-c.ctx.Done():
		return false
	case <-c.inventoryWake:
		c.takeInventorySignal()
		return false
	case <-deadline:
		return true
	}
}

func (c *startupCandidates) watchInventory() {
	for c.ctx.Err() == nil {
		c.runInventory()
		c.waitInventory(nil)
	}
}

func (c *startupCandidates) runInventory() {
	for c.ctx.Err() == nil {
		c.mu.Lock()
		variant, assigned := c.experiments[2939868717]
		stopped := assigned && variant == 0 || c.inventoryFailures > 4
		connected := c.inventoryConnected
		waiting := c.inventoryHidden && c.inventoryLoaded || c.inventoryStaleAfter != nil && !c.inventoryPending
		next := c.inventoryNext
		c.mu.Unlock()
		if stopped {
			return
		}
		if waiting {
			c.waitInventory(nil)
			continue
		}
		if !connected || !c.s.inventoryActive() {
			c.waitInventory(time.After(time.Second))
			continue
		}
		if !c.waitInventory(time.After(time.Until(next))) || !c.s.inventoryActive() {
			continue
		}
		c.fetchInventory()
	}
}

func (c *startupCandidates) fetchInventory() bool {
	c.mu.Lock()
	if c.closed || !c.inventoryConnected || c.inventoryHidden && c.inventoryLoaded {
		c.mu.Unlock()
		return false
	}
	sessionID, token := c.sessionID, c.inventoryToken
	c.mu.Unlock()

	path := "/content-inventory/users/@me?"
	if token != nil {
		path += "refresh_token=" + url.QueryEscape(*token) + "&"
	}
	path += "for_game_profile=false&feature=inbox"
	header := http.Header{}
	c.s.mu.Lock()
	if c.s.token != "" {
		if !c.inventoryOwnerLocked() {
			c.s.mu.Unlock()
			return false
		}
		header.Set("Authorization", c.s.token)
	}
	c.s.mu.Unlock()
	if c.ctx.Err() != nil {
		return false
	}
	resp, err := c.do(c.ctx, &httpx.Request{Method: http.MethodGet, Path: path, Header: header})
	var response *inventoryResponse
	if err == nil && json.Unmarshal(resp.Body, &response) != nil {
		response = nil
	}
	var feed inventoryFeed
	if response != nil && sessionID != "" {
		feed = response.project()
	}

	c.s.mu.Lock()
	current := c.inventoryOwnerLocked()
	c.s.mu.Unlock()
	c.mu.Lock()
	if c.closed || c.ctx.Err() != nil || c.sessionID != sessionID || (sessionID != "" && !current) {
		c.mu.Unlock()
		return false
	}
	if response == nil {
		failures := c.inventoryFailures
		c.inventoryFailures++
		if failures < 4 {
			base := time.Minute * time.Duration(1<<failures)
			jitter := time.Duration(rand.Float64() * float64(failures+1) * float64(2*time.Minute))
			c.inventoryNext = time.Now().Add(base + jitter)
			c.mu.Unlock()
			return false
		}
		hadInventory := !c.inventoryFeed.empty()
		c.inventoryFeed = inventoryFeed{}
		c.inventoryToken = nil
		c.mu.Unlock()
		if hadInventory {
			c.notifyInventory()
		}
		return false
	}
	c.inventoryFailures = 0
	c.inventoryLoaded = true
	c.inventoryFeed = feed
	c.inventoryPending = false
	c.inventoryToken = response.RefreshToken
	wait := inventoryDelay(response.WaitMS)
	c.inventoryNext = time.Now().Add(wait)
	c.inventoryStaleAfter = nil
	if response.StaleMS != nil {
		c.inventoryStaleAfter = new(inventoryDelay(*response.StaleMS))
	} else if wait == 0 {
		c.inventoryStaleAfter = new(time.Duration)
	}
	c.mu.Unlock()
	c.notifyInventory()
	return true
}
