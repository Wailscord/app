package session

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/storage"
)

type candidateRequest struct {
	method, path, body, contentType string
	header                          http.Header
	at                              time.Time
	deadline                        time.Time
}

type candidateDoer struct {
	mu      sync.Mutex
	reqs    []candidateRequest
	respond func(candidateRequest, int) (*httpx.Response, error)
}

func (d *candidateDoer) Do(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
	r := candidateRequest{method: req.Method, path: req.Path, contentType: req.ContentType, header: req.Header.Clone(), at: time.Now()}
	r.deadline, _ = ctx.Deadline()
	if req.Body != nil {
		body, err := io.ReadAll(req.Body)
		if err != nil {
			return nil, err
		}
		r.body = string(body)
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	d.reqs = append(d.reqs, r)
	if d.respond != nil {
		return d.respond(r, len(d.reqs))
	}
	return &httpx.Response{Status: 200, Header: http.Header{}, Body: []byte(`{}`)}, nil
}

func (d *candidateDoer) Fetch(ctx context.Context, method, path string, header http.Header, body io.Reader) (*http.Response, error) {
	response, err := d.Do(ctx, &httpx.Request{Method: method, Path: path, Header: header, Body: body})
	if response == nil {
		return nil, err
	}
	return &http.Response{StatusCode: response.Status, Header: response.Header, Body: io.NopCloser(strings.NewReader(string(response.Body)))}, err
}

func (d *candidateDoer) requests() []candidateRequest {
	d.mu.Lock()
	defer d.mu.Unlock()
	return append([]candidateRequest(nil), d.reqs...)
}

func newCandidateTest(t *testing.T, ready string) (*startupCandidates, *candidateDoer, context.CancelFunc) {
	t.Helper()
	d := &candidateDoer{}
	s := testSession(t, &fakeDoer{})
	s.rest, s.bus, s.st = rest.New(d), &bus.Bus{}, state.New()
	if err := s.st.Apply("READY", json.RawMessage(ready)); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	c := &startupCandidates{s: s, ctx: ctx, uid: "1", file: storage.NewFile(filepath.Join(s.opts.DataDir, "startup.json")), stamps: make(map[string]candidateStamp), ads: make(map[int]*startupAd), fetch: d.Fetch, do: d.Do, inventoryConnected: true, inventoryWake: make(chan struct{}, 1)}
	c.loadExperiments()
	t.Cleanup(func() {
		c.mu.Lock()
		c.closed = true
		c.mu.Unlock()
		cancel()
		c.wg.Wait()
	})
	return c, d, cancel
}

const candidateReady = `{"user":{"id":"1","verified":true},"guilds":[],"private_channels":[],"friend_suggestion_count":2}`

func TestCandidateRequestShapes(t *testing.T) {
	tests := []struct {
		name string
		run  func(*startupCandidates)
		want []candidateRequest
	}{
		{"quests", func(c *startupCandidates) { c.fetchQuests(0) }, []candidateRequest{{method: "GET", path: "/quests/@me"}}},
		{"entitlements", (*startupCandidates).fetchFractionalEntitlements, []candidateRequest{
			{method: "GET", path: "/users/@me/entitlements?with_sku=false&with_application=false&entitlement_type=11&exclude_ended=true"},
			{method: "GET", path: "/applications/521842831262875670/entitlements?exclude_consumed=true"},
		}},
		{"promotions", (*startupCandidates).fetchPromotions, []candidateRequest{
			{method: "GET", path: "/promotions?locale=en-US&platform=0"},
			{method: "GET", path: "/applications/521842831262875670/entitlements?exclude_consumed=false"},
		}},
		{"marketing", (*startupCandidates).fetchMarketing, []candidateRequest{{method: "GET", path: "/users/@me/collectibles-marketing?platform=0"}}},
		{"sequenced offers", (*startupCandidates).fetchSequencedOffers, []candidateRequest{{method: "GET", path: "/collectibles-collection-sequenced-offers"}}},
		{"user offer", (*startupCandidates).fetchPremiumOffer, []candidateRequest{{method: "POST", path: "/users/@me/billing/user-offer", body: `{"allow_triggers":true}`, contentType: "application/json"}}},
		{"checkout recovery", (*startupCandidates).fetchCheckoutRecovery, []candidateRequest{{method: "GET", path: "/users/@me/billing/checkout-recovery"}}},
		{"friend suggestions", (*startupCandidates).fetchFriendSuggestions, []candidateRequest{{method: "GET", path: "/friend-suggestions"}}},
		{"survey", (*startupCandidates).fetchSurvey, []candidateRequest{{method: "GET", path: "/users/@me/survey?supports_native=true&disable_auto_seen=true"}}},
		{"content inventory", func(c *startupCandidates) { c.fetchInventory() }, []candidateRequest{{method: "GET", path: "/content-inventory/users/@me?for_game_profile=false&feature=inbox"}}},
		{"games", func(c *startupCandidates) { c.fetchDetectable(detectableGames) }, []candidateRequest{{method: "GET", path: detectableGames, header: http.Header{"If-None-Match": {""}}}}},
		{"non games", func(c *startupCandidates) { c.fetchDetectable(detectableNonGames) }, []candidateRequest{{method: "GET", path: detectableNonGames, header: http.Header{"If-None-Match": {""}}}}},
		{"blocklist", func(c *startupCandidates) { c.fetchDetectable(detectableBlocks) }, []candidateRequest{{method: "GET", path: detectableBlocks, header: http.Header{"If-None-Match": {""}}}}},
		{"maintenance", (*startupCandidates).fetchMaintenance, []candidateRequest{{method: "GET", path: "https://status.discord.com/api/v2/scheduled-maintenances/upcoming.json"}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				c, d, _ := newCandidateTest(t, candidateReady)
				c.s.id.SetLocale("en-US")
				now := time.Now()
				tt.run(c)
				got := d.requests()
				if len(got) != len(tt.want) {
					t.Fatalf("requests = %+v; want %+v", got, tt.want)
				}
				for i, want := range tt.want {
					r := got[i]
					if r.at != now || r.method != want.method || r.path != want.path || r.body != want.body || r.contentType != want.contentType {
						t.Errorf("request[%d] = %+v; want %+v at %v", i, r, want, now)
					}
					if len(want.header) == 0 {
						want.header = http.Header{}
					}
					if !reflect.DeepEqual(r.header, want.header) {
						t.Errorf("headers = %#v; want %#v", r.header, want.header)
					}
					if tt.name == "sequenced offers" && r.deadline.Sub(now) != 10*time.Second {
						t.Errorf("timeout = %s; want 10s", r.deadline.Sub(now))
					}
				}
			})
		})
	}
}

func TestCandidateAccountGates(t *testing.T) {
	for _, ready := range []string{
		`{"user":{"id":"1","verified":false},"friend_suggestion_count":0}`,
		`{"user":{"id":"1","verified":true,"premium_type":2},"friend_suggestion_count":0}`,
	} {
		c, d, _ := newCandidateTest(t, ready)
		c.fetchPremiumOffer()
		c.fetchCheckoutRecovery()
		c.fetchFriendSuggestions()
		if got := d.requests(); len(got) != 0 {
			t.Errorf("gated requests = %+v; want none", got)
		}
	}
}

func TestCheckoutRecoveryPaymentSources(t *testing.T) {
	c, d, _ := newCandidateTest(t, candidateReady)
	d.respond = func(_ candidateRequest, _ int) (*httpx.Response, error) {
		return &httpx.Response{Status: 200, Body: []byte(`{"is_eligible":true}`)}, nil
	}
	c.fetchCheckoutRecovery()
	c.fetchCheckoutRecovery()
	got := d.requests()
	if len(got) != 2 || got[1].method != "GET" || got[1].path != "/users/@me/billing/payment-sources" || got[1].body != "" || len(got[1].header) != 0 {
		t.Fatalf("requests = %+v; want recovery then one bodyless payment-sources GET", got)
	}
}

func TestCheckoutRecoveryFact(t *testing.T) {
	for sources, want := range map[string]bool{`[{"id":"1"}]`: true, `[]`: false, `{}`: false} {
		c, d, _ := newCandidateTest(t, candidateReady)
		d.respond = func(r candidateRequest, _ int) (*httpx.Response, error) {
			if strings.HasSuffix(r.path, "/payment-sources") {
				return &httpx.Response{Status: 200, Body: []byte(sources)}, nil
			}
			return &httpx.Response{Status: 200, Body: []byte(`{"is_eligible":true}`)}, nil
		}
		c.fetchCheckoutRecovery()
		if got := c.facts.CheckoutRecovery; got != want {
			t.Errorf("payment sources %s: CheckoutRecovery = %t; want %t", sources, got, want)
		}
	}
}

func TestShopMarketingFact(t *testing.T) {
	c, d, _ := newCandidateTest(t, candidateReady)
	const body = `{"marketings":{"0":{"type":1,"version":3}}}`
	d.respond = func(candidateRequest, int) (*httpx.Response, error) {
		return &httpx.Response{Status: 200, Body: []byte(body)}, nil
	}
	c.fetchMarketing()
	if got := string(c.facts.ShopMarketing); got != body {
		t.Fatalf("ShopMarketing = %s; want %s", got, body)
	}
}

func TestSurveyFailureCacheSurvivesOtherStartupSaves(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, _ := newCandidateTest(t, candidateReady)
		d.respond = func(r candidateRequest, _ int) (*httpx.Response, error) {
			if strings.Contains(r.path, "/survey?") {
				return nil, &httpx.APIError{Status: 500}
			}
			return &httpx.Response{Status: 200, Body: []byte(`{}`)}, nil
		}
		c.fetchSurvey()
		c.s.fetchGuildAffinities(c.ctx, c.file, c.uid)
		time.Sleep(24*time.Hour - time.Millisecond)
		c.fetchSurvey()
		if got := d.requests(); len(got) != 2 {
			t.Fatalf("requests before expiry = %+v; want survey and guild affinities", got)
		}
		time.Sleep(time.Millisecond)
		c.fetchSurvey()
		if got := d.requests(); len(got) != 3 || !strings.Contains(got[2].path, "/survey?") {
			t.Fatalf("requests at expiry = %+v; want survey retry", got)
		}
	})
}

func setCandidateExperiment(t *testing.T, c *startupCandidates, hash uint32, variant, flags int) {
	t.Helper()
	apex := map[string]any{"assignments": map[string]any{"1": map[string]any{c.uid: map[string]any{"assignments": [][]any{{hash, variant, flags}}}}}}
	data, err := json.Marshal(map[string]any{"user": map[string]any{"id": c.uid}, "apex_experiments": apex})
	if err != nil {
		t.Fatal(err)
	}
	if err := c.s.st.Apply("READY", data); err != nil {
		t.Fatal(err)
	}
	c.loadExperiments()
}

func TestMarketingExperimentCache(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, _ := newCandidateTest(t, candidateReady)
		setCandidateExperiment(t, c, 903517929, 1, 0)
		p := startupState{startupCandidatesState: startupCandidatesState{CollectiblesMarketing: map[string]marketingCache{"1": {FetchedAt: time.Now().UnixMilli(), Body: json.RawMessage(`{}`)}}}}
		if err := c.file.Save(&p); err != nil {
			t.Fatal(err)
		}
		c.fetchMarketing()
		if got := d.requests(); len(got) != 0 {
			t.Fatalf("fresh marketing requests = %+v; want none", got)
		}
		c.stamps = make(map[string]candidateStamp)
		time.Sleep(time.Hour)
		c.fetchMarketing()
		if got := d.requests(); len(got) != 1 || got[0].path != "/users/@me/collectibles-marketing?platform=0" {
			t.Fatalf("expired marketing requests = %+v", got)
		}
	})
}

func TestPromotionConsumedCheckPersists(t *testing.T) {
	c, d, _ := newCandidateTest(t, candidateReady)
	c.s.id.SetLocale("en-US")
	c.fetchPromotions()
	c.stamps = make(map[string]candidateStamp)
	c.fetchPromotions()
	got := d.requests()
	if len(got) != 3 || got[2].path != "/promotions?locale=en-US&platform=0" {
		t.Fatalf("promotion requests across launches = %+v; want consumed-entitlement check only on the first launch", got)
	}
}

func TestSequencedOffersBackoff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, _ := newCandidateTest(t, candidateReady)
		d.respond = func(_ candidateRequest, _ int) (*httpx.Response, error) {
			return nil, &httpx.APIError{Status: 502}
		}
		c.fetchSequencedOffers()
		delay := time.Until(c.sequencedRetryAt)
		if delay < 10*time.Second || delay >= 30*time.Second {
			t.Fatalf("sequenced offer cooldown = %s; want [10s,30s)", delay)
		}
		c.fetchSequencedOffers()
		if len(d.requests()) != 1 {
			t.Fatal("sequenced offers retried during the manager cooldown")
		}
		time.Sleep(delay)
		c.fetchSequencedOffers()
		if len(d.requests()) != 2 {
			t.Fatal("sequenced offers did not retry on a new trigger after cooldown")
		}
	})
}

func TestDefaultMarketingIgnoresCache(t *testing.T) {
	c, d, _ := newCandidateTest(t, candidateReady)
	c.fetchMarketing()
	c.stamps = make(map[string]candidateStamp)
	c.fetchMarketing()
	if got := d.requests(); len(got) != 2 {
		t.Fatalf("requests across launches = %+v; want a fetch without the cache experiment", got)
	}
}

func TestStartupNonRetryingRequests(t *testing.T) {
	for _, status := range []int{429, 502} {
		c, d, _ := newCandidateTest(t, candidateReady)
		d.respond = func(_ candidateRequest, _ int) (*httpx.Response, error) { return nil, &httpx.APIError{Status: status} }
		c.fetchPremiumOffer()
		if got := d.requests(); len(got) != 1 {
			t.Errorf("status %d requests = %+v; want one attempt", status, got)
		}
	}
}

func TestStartupRetryCanceled(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, cancel := newCandidateTest(t, candidateReady)
		d.respond = func(_ candidateRequest, _ int) (*httpx.Response, error) {
			cancel()
			return nil, errors.New("network failure")
		}
		_, err := startupGET(c.ctx, c.s.rest, "/users/@me/affinities/v2/users", 3)
		if err == nil || len(d.requests()) != 1 {
			t.Fatalf("canceled retry = %v, %+v; want one failed attempt", err, d.requests())
		}
	})
}
