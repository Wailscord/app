package session

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
)

const boardGrant = `{"id":"7","application_id":"1070087967294631976","user_id":"10","sku_id":"8","type":1,"gift_code_flags":0,"payment_id":"private","user":{"email":"private"},"gift_code":"private"}`

func publishBoardGrant(s *Session, name, data string) {
	s.onEmbeddedActivityDispatch(gateway.Dispatch{Type: name, Data: json.RawMessage(data)})
}

func TestEmbeddedActivityGrantQueue(t *testing.T) {
	s, lease := activityTestSession(t)
	if _, err := s.SubscribeBoardGrants(t.Context(), 10, lease, boardGrantCreated, true); err == nil {
		t.Fatal("subscription without OAuth")
	}
	authorizeMoment(t, s, lease)
	if _, err := s.SubscribeBoardGrants(t.Context(), 11, lease, boardGrantCreated, true); err == nil {
		t.Fatal("subscribed from another account")
	}
	if _, err := s.SubscribeBoardGrants(t.Context(), 10, lease, "ENTITLEMENT_UPDATE", true); err == nil {
		t.Fatal("subscribed to an unrelated event")
	}
	subscribe := func(name string, enabled bool) string {
		t.Helper()
		key, err := s.SubscribeBoardGrants(t.Context(), 10, lease, name, enabled)
		if err != nil || enabled != (key != "") {
			t.Fatalf("subscribe %s: %v", name, err)
		}
		return key
	}
	created := subscribe(boardGrantCreated, true)
	if created != subscribe(boardGrantCreated, true) {
		t.Fatal("duplicate subscribe invalidated the active subscription")
	}
	deleted := subscribe(boardGrantDeleted, true)
	publishBoardGrant(s, boardGrantCreated, boardGrant)
	subscribe(boardGrantCreated, false)
	publishBoardGrant(s, boardGrantCreated, boardGrant)
	publishBoardGrant(s, boardGrantDeleted, strings.Replace(boardGrant, `"type":1`, `"type":1,"deleted":true`, 1))
	next := subscribe(boardGrantCreated, true)
	if next == created {
		t.Fatal("reused a retired subscription")
	}
	for _, data := range []string{`{`, `null`, strings.Replace(boardGrant, `"10"`, `"11"`, 1), strings.Replace(boardGrant, `"1070087967294631976"`, `"11"`, 1),
		strings.Replace(boardGrant, `"type":1`, `"type":1,"guild_id":"15"`, 1), strings.Replace(boardGrant, `"type":1`, `"type":1,"consumed":true`, 1)} {
		publishBoardGrant(s, boardGrantCreated, data)
	}
	publishBoardGrant(s, boardGrantCreated, boardGrant)
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	for _, key := range []string{deleted, next} {
		event, err := s.NextBoardGrant(ctx, 10, lease)
		if err != nil || event.Subscription != key || event.Entitlement.ID != 7 || (event.Name == boardGrantDeleted) != (key == deleted) {
			t.Fatalf("wrong entitlement or order: %+v (%v)", event, err)
		}
		raw, err := json.Marshal(event)
		if err != nil || strings.Contains(string(raw), "private") {
			t.Fatalf("unfiltered billing fields: %s (%v)", raw, err)
		}
	}
	if len(s.embeddedActivities.leases[lease].grants.events) != 0 {
		t.Fatal("unrelated or duplicate events in the guest queue")
	}
}

func TestEmbeddedActivityGrantWithdrawal(t *testing.T) {
	for _, reason := range []string{"expiry", "login", "cancel", "ready", "OAuth", "close"} {
		t.Run(reason, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s, lease, logout := activityUploadSession(t)
				authorizeMoment(t, s, lease)
				s.embeddedActivities.leases[lease].grant.expires = time.Now().Add(time.Minute)
				if _, err := s.SubscribeBoardGrants(t.Context(), 10, lease, boardGrantCreated, true); err != nil {
					t.Fatal(err)
				}
				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				done := make(chan error, 1)
				go func() {
					_, err := s.NextBoardGrant(ctx, 10, lease)
					done <- err
				}()
				synctest.Wait()
				switch reason {
				case "expiry":
					time.Sleep(time.Minute)
				case "login":
					logout()
				case "cancel":
					cancel()
				case "ready":
					s.beginEmbeddedActivityReady(json.RawMessage(activityReadyFixture))
				case "OAuth":
					s.onDispatch(gateway.Dispatch{Type: "OAUTH2_TOKEN_REVOKE", Data: json.RawMessage(`{"access_token":"board"}`)})
				case "close":
					if err := s.CloseEmbeddedActivity(10, lease); err != nil {
						t.Fatal(err)
					}
				}
				synctest.Wait()
				select {
				case err := <-done:
					if !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded) {
						t.Fatalf("unexpected result: %v", err)
					}
				default:
					t.Fatal("retired reader still waiting for a grant")
				}
			})
		})
	}
}

func TestEmbeddedActivityGrantOverflow(t *testing.T) {
	s, lease := activityTestSession(t)
	authorizeMoment(t, s, lease)
	if _, err := s.SubscribeBoardGrants(t.Context(), 10, lease, boardGrantDeleted, true); err != nil {
		t.Fatal(err)
	}
	capacity := cap(s.embeddedActivities.leases[lease].grants.events)
	for i := 0; i <= capacity; i++ {
		publishBoardGrant(s, boardGrantDeleted, boardGrant)
	}
	if _, err := s.NextBoardGrant(t.Context(), 10, lease); err == nil {
		t.Fatal("a stalled consumer retained its authorization after a lost deletion")
	}
}
