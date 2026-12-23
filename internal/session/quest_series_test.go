package session

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
)

func TestQuestSeriesUsesActivePlacementSession(t *testing.T) {
	var requests []fakeReq
	s := requestSession(t, func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
		requests = append(requests, recordNativeRequest(t, r))
		return nativeResponse(`{}`)
	})
	c := &startupCandidates{s: s, uid: "10", ctx: t.Context()}
	candidateRuns.Store(s, c)
	t.Cleanup(func() { candidateRuns.Delete(s) })
	query := url.Values{"placement": {"3"}, "num_decisions_requested": {"1"}}
	if _, _, err := s.Request(t.Context(), http.MethodGet, "/quests/get-decisions", query, nil, RequestOptions{}); err != nil {
		t.Fatal(err)
	}
	decision, err := url.Parse(requests[0].path)
	if err != nil {
		t.Fatal(err)
	}
	q := decision.Query()
	if decision.Path != "/quests/get-decisions" || q.Get("placement") != "3" || q.Get("num_decisions_requested") != "1" || q.Get("client_ad_session_id") == "" {
		t.Fatalf("unexpected decision query: %v", q)
	}
	if requests[0].header.Get("X-Context-Properties") != base64.StdEncoding.EncodeToString([]byte(`{"connection_type":"unknown"}`)) {
		t.Error("missing placement context")
	}
	const endpoint = "/quests/creatives/123/claim-reward"
	body := json.RawMessage(`{"ad_creative_type":2,"decision_metadata_sealed":"server","traffic_metadata_sealed":null,"client_ad_session_id":"stale","client_heartbeat_session_id":"stale"}`)
	if _, _, err := s.Request(t.Context(), http.MethodPost, endpoint, nil, body, RequestOptions{}); err != nil {
		t.Fatal(err)
	}
	var claim map[string]any
	if err := json.Unmarshal(requests[1].body, &claim); err != nil {
		t.Fatal(err)
	}
	if requests[1].path != endpoint || claim["ad_creative_type"] != float64(2) || claim["decision_metadata_sealed"] != "server" || claim["traffic_metadata_sealed"] != nil || claim["client_ad_session_id"] != q.Get("client_ad_session_id") {
		t.Fatalf("unexpected series request: %+v", claim)
	}
	if heartbeat, ok := claim["client_heartbeat_session_id"]; ok && (heartbeat == "stale" || heartbeat != q.Get("client_heartbeat_session_id")) {
		t.Error("claim used a different heartbeat session from the decision")
	}
	ordinary := json.RawMessage(`{"location":11,"platform":0}`)
	if _, _, err := s.Request(t.Context(), http.MethodPost, "/quests/123/claim-reward", nil, ordinary, RequestOptions{}); err != nil || string(requests[2].body) != string(ordinary) {
		t.Fatalf("ordinary reward changed: %v", err)
	}
	for _, path := range []string{"/quests/creatives/12/other/claim-reward", "/quests/creatives/0/claim-reward"} {
		if _, _, err := s.Request(t.Context(), http.MethodPost, path, nil, body, RequestOptions{}); err == nil {
			t.Errorf("invalid creative accepted at %s", path)
		}
	}
	c.uid = "11"
	if _, _, err := s.Request(t.Context(), http.MethodPost, endpoint, nil, body, RequestOptions{}); !errors.Is(err, errAccountChanged) || len(requests) != 3 {
		t.Fatalf("detached delivery was not rejected before transport: %v", err)
	}
}
