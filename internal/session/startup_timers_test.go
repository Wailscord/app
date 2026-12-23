package session

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
)

func TestDetectableRetriesAndETags(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, _ := newCandidateTest(t, candidateReady)
		d.respond = func(_ candidateRequest, attempt int) (*httpx.Response, error) {
			if attempt == 1 {
				return &httpx.Response{Status: 502, Body: []byte(`{}`)}, nil
			}
			return &httpx.Response{Status: 200, Header: http.Header{"Etag": {`"games-v1"`}}, Body: []byte(`[]`)}, nil
		}
		start := time.Now()
		c.fetchDetectable(detectableGames)
		got := d.requests()
		if len(got) != 2 || got[0].header.Get("X-Failed-Requests") != "" || got[1].header.Get("X-Failed-Requests") != "1" {
			t.Fatalf("retry requests = %+v; want two attempts with failure count only on the retry", got)
		}
		if delay := got[1].at.Sub(start); delay < 500*time.Millisecond || delay >= 1500*time.Millisecond {
			t.Errorf("retry delay = %s; want [500ms, 1500ms)", delay)
		}
		c.fetchDetectable(detectableGames)
		if len(d.requests()) != 2 {
			t.Fatal("detectable database was fetched inside its 24-hour lifetime")
		}
		time.Sleep(24 * time.Hour)
		c.fetchDetectable(detectableGames)
		got = d.requests()
		if len(got) != 3 || got[2].header.Get("If-None-Match") != `"games-v1"` || got[2].header.Get("X-Failed-Requests") != "" {
			t.Fatalf("expired detectable request = %+v; want persisted etag and a fresh retry count", got)
		}
		c.stamps = make(map[string]candidateStamp)
		c.fetchDetectable(detectableGames)
		if got := d.requests(); len(got) != 4 || got[3].header.Get("If-None-Match") != `"games-v1"` {
			t.Fatalf("new-launch detectable request = %+v; want conditional validation regardless of the previous timestamp", got)
		}
	})
}

func TestDetectableNotModifiedAndRateLimits(t *testing.T) {
	for _, status := range []int{304, 429} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			c, d, _ := newCandidateTest(t, candidateReady)
			d.respond = func(_ candidateRequest, _ int) (*httpx.Response, error) {
				return &httpx.Response{Status: status, Body: []byte(`[]`)}, nil
			}
			c.fetchDetectable(detectableNonGames)
			if len(d.requests()) != 1 {
				t.Fatalf("status %d requests = %+v; want no immediate retry", status, d.requests())
			}
			if status == 304 {
				c.fetchDetectable(detectableNonGames)
				if len(d.requests()) != 1 {
					t.Fatal("304 did not refresh the in-memory freshness timestamp")
				}
			}
		})
	}
}

func TestBlocklistETagAndNoRetry(t *testing.T) {
	c, d, _ := newCandidateTest(t, candidateReady)
	d.respond = func(_ candidateRequest, attempt int) (*httpx.Response, error) {
		if attempt == 1 {
			return &httpx.Response{Status: 200, Header: http.Header{"Etag": {`"blocks"`}}, Body: []byte(`{}`)}, nil
		}
		return nil, &httpx.APIError{Status: 502}
	}
	c.fetchDetectable(detectableBlocks)
	c.stamps = make(map[string]candidateStamp)
	c.fetchDetectable(detectableBlocks)
	got := d.requests()
	if len(got) != 2 || got[1].header.Get("If-None-Match") != `"blocks"` || got[1].header.Get("X-Failed-Requests") != "" {
		t.Fatalf("blocklist requests = %+v; want one conditional request without retry", got)
	}
}

func TestUserAffinityRetryAndConsent(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, _ := newCandidateTest(t, candidateReady)
		c.fetchUserAffinities(false)
		if len(d.requests()) != 0 {
			t.Fatal("user affinities fetched without personalization consent")
		}
		if err := c.s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"consents":{"personalization":{"consented":true}}}`)); err != nil {
			t.Fatal(err)
		}
		d.respond = func(_ candidateRequest, attempt int) (*httpx.Response, error) {
			if attempt <= 3 {
				return nil, &httpx.APIError{Status: 502}
			}
			return &httpx.Response{Status: 200, Body: []byte(`{}`)}, nil
		}
		c.fetchUserAffinities(false)
		got := d.requests()
		if len(got) != 4 {
			t.Fatalf("affinity retries = %+v; want four attempts", got)
		}
		for i, r := range got {
			want := ""
			if i > 0 {
				want = string(rune('0' + i))
				if delay := r.at.Sub(got[i-1].at); delay < 500*time.Millisecond || delay > 5*time.Second {
					t.Errorf("retry %d delay = %s", i, delay)
				}
			}
			if r.method != "GET" || r.path != "/users/@me/affinities/v2/users" || r.body != "" || r.header.Get("X-Failed-Requests") != want {
				t.Errorf("affinity request[%d] = %+v", i, r)
			}
		}
		time.Sleep(8 * time.Hour)
		c.fetchUserAffinities(false)
		if len(d.requests()) != 4 {
			t.Fatal("affinity cache expired at the inclusive 8-hour boundary")
		}
		time.Sleep(time.Millisecond)
		c.fetchUserAffinities(false)
		if len(d.requests()) != 5 {
			t.Fatal("affinity cache did not expire after 8 hours")
		}
	})
}

func TestInventoryServerRefreshAndStaleness(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, cancel := newCandidateTest(t, candidateReady)
		d.respond = func(_ candidateRequest, attempt int) (*httpx.Response, error) {
			body := `{"wait_ms_until_next_fetch":60000,"refresh_token":"next-token"}`
			if attempt > 1 {
				body = `{"wait_ms_until_next_fetch":60000,"refresh_stale_inbox_after_ms":120000}`
			}
			return &httpx.Response{Status: 200, Body: []byte(body)}, nil
		}
		start := time.Now()
		c.goRun(c.runInventory)
		synctest.Wait()
		time.Sleep(59 * time.Second)
		if len(d.requests()) != 1 {
			t.Fatalf("inventory requests before refresh = %+v", d.requests())
		}
		time.Sleep(time.Second)
		synctest.Wait()
		got := d.requests()
		if len(got) != 2 || got[1].at.Sub(start) != time.Minute || got[1].path != "/content-inventory/users/@me?refresh_token=next-token&for_game_profile=false&feature=inbox" {
			t.Fatalf("inventory refresh = %+v; want server token after exactly 60s", got)
		}
		time.Sleep(time.Hour)
		if len(d.requests()) != 2 {
			t.Fatal("inventory refreshed without an inbox-stale event")
		}
		cancel()
		synctest.Wait()
	})
}

func TestInventoryGatewayStaleSchedule(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, cancel := newCandidateTest(t, candidateReady)
		d.respond = func(_ candidateRequest, _ int) (*httpx.Response, error) {
			return &httpx.Response{Status: 200, Body: []byte(`{"wait_ms_until_next_fetch":60000,"refresh_stale_inbox_after_ms":120000}`)}, nil
		}
		start := time.Now()
		c.goRun(c.runInventory)
		synctest.Wait()
		time.Sleep(time.Second)
		delay := float64(30000)
		c.signalInventory(inventorySignal{stale: true, RefreshAfterMS: &delay})
		synctest.Wait()
		time.Sleep(58 * time.Second)
		if len(d.requests()) != 1 {
			t.Fatal("stale signal bypassed the response expiry")
		}
		time.Sleep(time.Second)
		synctest.Wait()
		got := d.requests()
		if len(got) != 2 || got[1].at.Sub(start) != time.Minute {
			t.Fatalf("stale refresh requests = %+v; want max(expiry, stale deadline)", got)
		}
		cancel()
		synctest.Wait()
	})
}

func TestDetectableDailyJitter(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, cancel := newCandidateTest(t, candidateReady)
		start := time.Now()
		c.goRun(c.runDetectables)
		synctest.Wait()
		time.Sleep(24*time.Hour - time.Nanosecond)
		if got := d.requests(); len(got) != 3 {
			t.Fatalf("requests before daily interval = %+v; want three databases", got)
		}
		time.Sleep(time.Hour + time.Nanosecond)
		synctest.Wait()
		got := d.requests()
		if len(got) != 6 {
			t.Fatalf("requests after daily jitter = %+v; want each database refreshed once", got)
		}
		for _, r := range got[3:] {
			if delay := r.at.Sub(start); delay < 24*time.Hour || delay >= 25*time.Hour {
				t.Errorf("daily request delay = %s; want [24h,25h)", delay)
			}
		}
		cancel()
		synctest.Wait()
	})
}

func TestInventoryExperimentAndFocus(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, cancel := newCandidateTest(t, candidateReady)
		setCandidateExperiment(t, c, 2939868717, 0, 0)
		c.runInventory()
		if len(d.requests()) != 0 {
			t.Fatal("inventory experiment disablement was ignored")
		}
		setCandidateExperiment(t, c, 2939868717, 0, 8)
		c.s.focused.Store(false)
		c.goRun(c.runInventory)
		synctest.Wait()
		time.Sleep(time.Minute)
		if len(d.requests()) != 0 {
			t.Fatal("inventory fetched while unfocused")
		}
		cancel()
		synctest.Wait()
	})
}

func TestInventoryFailureBackoff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, _ := newCandidateTest(t, candidateReady)
		d.respond = func(_ candidateRequest, _ int) (*httpx.Response, error) { return nil, &httpx.APIError{Status: 502} }
		for failure := range 4 {
			if c.fetchInventory() {
				t.Fatal("failed inventory request reported success")
			}
			base := time.Minute * time.Duration(1<<failure)
			upper := base + time.Duration(failure+1)*2*time.Minute
			if delay := time.Until(c.inventoryNext); delay < base || delay >= upper {
				t.Errorf("failure %d retry = %s; want [%s, %s)", failure, delay, base, upper)
			}
		}
		if len(d.requests()) != 4 {
			t.Fatalf("inventory attempts = %+v; want one HTTP attempt per manager retry", d.requests())
		}
	})
}

func TestQuestStartupJitterAndRecurringHero(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, cancel := newCandidateTest(t, candidateReady)
		start := time.Now()
		c.goRun(c.runQuestTimers)
		synctest.Wait()
		time.Sleep(10 * time.Second)
		synctest.Wait()
		got := d.requests()
		if len(got) != 2 {
			t.Fatalf("initial quest requests = %+v; want current quests and hero", got)
		}
		for _, r := range got {
			delay := r.at.Sub(start)
			if r.path == "/quests/@me" && (delay < 0 || delay >= 5*time.Second) {
				t.Errorf("quests delay = %s; want [0,5s)", delay)
			}
			if strings.HasPrefix(r.path, "/quests/get-decisions?") && (delay < 0 || delay >= 10*time.Second) {
				t.Errorf("hero delay = %s; want [0,10s)", delay)
			}
		}
		time.Sleep(30*time.Minute - 10*time.Second)
		synctest.Wait()
		if len(d.requests()) != 2 {
			t.Fatal("hero refreshed on the first half-hour tick")
		}
		time.Sleep(30 * time.Minute)
		synctest.Wait()
		got = d.requests()
		if len(got) != 3 || !strings.HasPrefix(got[2].path, "/quests/get-decisions?") || got[2].at.Sub(start) != time.Hour {
			t.Fatalf("hourly hero request = %+v", got)
		}
		cancel()
		synctest.Wait()
	})
}

func TestRouteAccountPanelWireAndTTL(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, d, _ := newCandidateTest(t, candidateReady)
		d.respond = func(_ candidateRequest, _ int) (*httpx.Response, error) {
			return &httpx.Response{Status: 200, Body: []byte(`{"response_ttl_seconds":60}`)}, nil
		}
		candidateRuns.Store(c.s, c)
		t.Cleanup(func() { candidateRuns.Delete(c.s) })
		c.s.OnRouteView("/login")
		c.s.OnRouteView("/channels/@me")
		synctest.Wait()
		got := d.requests()
		var account candidateRequest
		for _, r := range got {
			if strings.HasPrefix(r.path, "/quests/decision?") {
				account = r
			}
		}
		assertAdRequest(t, account, "/quests/decision", "placement=1&client_heartbeat_session_id=")
		c.s.OnRouteView("/channels/2/3")
		synctest.Wait()
		if len(d.requests()) != len(got) {
			t.Fatal("switching between mounted app views refetched account-panel data")
		}
		time.Sleep(time.Minute)
		c.fetchAd(1)
		if len(d.requests()) != len(got) {
			t.Fatal("ad TTL expired at its inclusive boundary")
		}
		time.Sleep(time.Millisecond)
		c.fetchAd(1)
		next := d.requests()
		if len(next) != len(got)+2 {
			t.Fatalf("expired account-panel requests = %+v; want current quests and decision", next)
		}
		before, _ := url.Parse(account.path)
		after, _ := url.Parse(next[len(next)-1].path)
		if before.Query().Get("client_ad_session_id") != after.Query().Get("client_ad_session_id") {
			t.Fatal("ad session changed before its 30-minute idle expiry")
		}
	})
}

func assertAdRequest(t *testing.T, r candidateRequest, path, queryPrefix string) {
	t.Helper()
	u, err := url.Parse(r.path)
	if err != nil {
		t.Fatal(err)
	}
	context, err := base64.StdEncoding.DecodeString(r.header.Get("X-Context-Properties"))
	if err != nil {
		t.Fatal(err)
	}
	if r.method != "GET" || u.Path != path || !strings.HasPrefix(u.RawQuery, queryPrefix) || r.body != "" || string(context) != `{"connection_type":"unknown"}` || len(r.header) != 1 {
		t.Fatalf("ad request = %+v, context %s", r, context)
	}
	query := u.Query()
	if query.Get("client_heartbeat_session_id") == "" || len(query.Get("client_ad_session_id")) != 36 {
		t.Fatalf("ad query has no heartbeat or ad session: %s", u.RawQuery)
	}
}

func TestHeroRequestWire(t *testing.T) {
	c, d, _ := newCandidateTest(t, candidateReady)
	c.fetchAd(3)
	got := d.requests()
	if len(got) != 1 {
		t.Fatalf("hero requests = %+v; want one", got)
	}
	assertAdRequest(t, got[0], "/quests/get-decisions", "placement=3&num_decisions_requested=1&client_heartbeat_session_id=")
}
