package session

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
)

const boardCatalog = `{"quests":[{"id":"30","config":{"id":"30","config_version":2,"expires_at":"2999-01-01T00:00:00Z",
  "rewards_config":{"platforms":[0]},"cta_config":{"link":"https://example.org/play"},
  "task_config_v2":{"tasks":{"ACHIEVEMENT_IN_ACTIVITY":{"type":"ACHIEVEMENT_IN_ACTIVITY","applications":[{"id":"1070087967294631976"}]}}}}}]}`

func TestActivityQuestStartup(t *testing.T) {
	for _, change := range []string{"current", "cancel", "ready"} {
		t.Run(change, func(t *testing.T) {
			c, doer, cancel := newCandidateTest(t, candidateReady)
			doer.respond = func(request candidateRequest, count int) (*httpx.Response, error) {
				if request.path != "/quests/@me" || count != 1 {
					t.Fatalf("unexpected request: %s", request.path)
				}
				switch change {
				case "cancel":
					cancel()
				case "ready":
					if err := c.s.st.Apply("READY", json.RawMessage(candidateReady)); err != nil {
						t.Fatal(err)
					}
				}
				return nativeResponse(boardCatalog)
			}
			c.fetchQuests(0)
			if got := c.s.st.ActivityQuest(1, whiteboardApplicationID, 0); (got.ID == 30) != (change == "current") {
				t.Fatalf("unexpected startup selection: %+v", got)
			}
		})
	}
}

func TestActivityQuestReadyDuringStartup(t *testing.T) {
	c, doer, _ := newCandidateTest(t, candidateReady)
	requests := 0
	doer.respond = func(req candidateRequest, _ int) (*httpx.Response, error) {
		if req.path != "/quests/@me" {
			return nativeResponse(`{}`)
		}
		requests++
		if requests == 1 {
			if err := c.s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"session_id":"new"}`)); err != nil {
				t.Fatal(err)
			}
			c.handleReady()
		}
		return nativeResponse(boardCatalog)
	}
	c.fetchQuests(5 * time.Minute)
	c.fetchQuests(5 * time.Minute)
	c.fetchQuests(5 * time.Minute)
	if got := c.s.st.ActivityQuest(1, whiteboardApplicationID, 0); got.ID != 30 || requests != 2 {
		t.Fatalf("old response suppressed fresh READY or lost its cooldown: %+v", got)
	}
}

func TestActivityQuestRequestShapes(t *testing.T) {
	const status = `{"user_id":"10","quest_id":"30","enrolled_at":"2026-03-19T13:00:00Z"}`
	body := boardCatalog
	s := requestSession(t, func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) { return nativeResponse(body) })
	request := func(method, path string, query url.Values) {
		t.Helper()
		if _, _, err := s.Request(t.Context(), method, path, query, nil, RequestOptions{}); err != nil {
			t.Fatal(err)
		}
	}
	query := url.Values{"preview": {"true"}}
	for _, path := range []string{"/quests/@me/claimed", "/quests/30/preview", "/quests/30", "/quests/decision"} {
		request(http.MethodGet, path, nil)
	}
	request(http.MethodGet, "/quests/@me", query)
	request(http.MethodPost, "/quests/@me", nil)
	if s.st.ActivityQuest(10, whiteboardApplicationID, 0).ID != 0 {
		t.Fatal("non-catalog route granted Quest access")
	}
	request(http.MethodGet, "/quests/@me", nil)
	body = status
	request(http.MethodPost, "/quests/30/enroll", query)
	request(http.MethodGet, "/quests/30/enroll", nil)
	for _, path := range []string{"/quests/31/enroll", "/quests/030/enroll", "/quests/30/preview/enroll", "/quests/30/claim-reward"} {
		request(http.MethodPost, path, nil)
	}
	if got := s.st.ActivityQuest(10, whiteboardApplicationID, 30); got.ID != 30 || got.EnrolledAt != "" {
		t.Fatalf("unrelated response updated the catalog: %+v", got)
	}
	request(http.MethodPost, "/quests/30/enroll", nil)
	if got := s.st.ActivityQuest(10, whiteboardApplicationID, 30); got.EnrolledAt != "2026-03-19T13:00:00Z" {
		t.Fatalf("missing enrollment: %+v", got)
	}
	body = `{"quests":[]}`
	request(http.MethodGet, "/quests/@me", nil)
	if s.st.ActivityQuest(10, whiteboardApplicationID, 30).ID != 0 {
		t.Fatal("removed campaign survived refresh")
	}
}

func TestEmbeddedActivityQuestGrant(t *testing.T) {
	s, lease := activityTestSession(t)
	s.st.BeginActivityQuestRequest(0)(json.RawMessage(boardCatalog))
	denied := func() {
		t.Helper()
		if got, err := s.EmbeddedActivityQuest(10, lease, 30); !errors.Is(err, ErrNotLoggedIn) || got.ID != 0 {
			t.Fatalf("read without an active grant: %+v (%v)", got, err)
		}
	}
	denied()
	authorizeMoment(t, s, lease)
	if got, err := s.EmbeddedActivityQuest(10, lease, 0); err != nil || got.ID != 30 || got.Link != "https://example.org/play" {
		t.Fatalf("authorized read: %+v (%v)", got, err)
	}
	if got, err := s.EmbeddedActivityQuest(11, lease, 30); err == nil || got.ID != 0 {
		t.Fatal("another account could use the grant")
	}
	if got, err := s.EmbeddedActivityQuest(10, lease, 30); err != nil || got.ID != 30 || got.Link != "" {
		t.Fatalf("enrollment included unrelated fields: %+v (%v)", got, err)
	}
	grant := &s.embeddedActivities.leases[lease].grant
	expires := grant.expires
	grant.expires = time.Now().Add(-time.Second)
	denied()
	grant.expires = expires
	if err := s.CloseEmbeddedActivity(10, lease); err != nil {
		t.Fatal(err)
	}
	denied()
}
