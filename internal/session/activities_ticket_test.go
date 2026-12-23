package session

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

const ticketApplication = `{"id":"1070087967294631976","embedded_surfaces":[5]}`

func TestBoardTicket(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, lease := activityTestSession(t)
		if ticket, err := s.RefreshBoardTicket(t.Context(), 10, lease); err == nil || ticket != nil {
			t.Fatal("unauthenticated frame received a ticket")
		}
		authorizeMoment(t, s, lease)
		calls := 0
		s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			calls++
			if req.Header.Get("Authorization") != s.token {
				t.Fatal("ticket request used delegated credentials")
			}
			if req.Method == "GET" && req.Path == "/applications/1070087967294631976/public" {
				return nativeResponse(ticketApplication)
			}
			if req.Method != "POST" || req.Path != "/applications/1070087967294631976/proxy-tickets" {
				t.Fatal("unexpected ticket destination")
			}
			body, err := io.ReadAll(req.Body)
			if err != nil || string(body) != `{"use_stateless_ticket":true,"channel_id":"101"}` {
				t.Fatal("expected the gateway room without a FRAME surface")
			}
			return nativeResponse(`{"ticket":"renewed","extra":"private"}`)
		}))
		if ticket, err := s.RefreshBoardTicket(t.Context(), 11, lease); err == nil || ticket != nil || calls != 0 {
			t.Fatal("another account could use the grant")
		}
		for i := 1; i <= 2; i++ {
			if ticket, err := s.RefreshBoardTicket(t.Context(), 10, lease); err != nil || string(ticket) != `{"ticket":"renewed"}` {
				t.Fatalf("expected only the refreshed ticket, err=%v", err)
			}
			if ticket, err := s.RefreshBoardTicket(t.Context(), 10, lease); !errors.Is(err, ErrBoardTicketLimited) || ticket != nil || calls != 2*i {
				t.Fatal("refresh flood reached Discord")
			}
			time.Sleep(30 * time.Second)
		}
	})
}

func TestBoardTicketEligibility(t *testing.T) {
	for _, reason := range []string{"no surfaces", "different application", "developer revoked", "removed before issue", "transport"} {
		t.Run(reason, func(t *testing.T) {
			s, lease := activityTestSession(t)
			authorizeMoment(t, s, lease)
			s.embeddedActivities.leases[lease].grant.testMode = reason == "developer revoked"
			calls := 0
			s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
				calls++
				if reason == "developer revoked" {
					if req.Path != "/activities/1070087967294631976/test-mode" {
						t.Fatal("skipped Test Mode revalidation")
					}
					return &httpx.Response{Status: 403, Body: []byte(`{"message":"private"}`)}, nil
				}
				if req.Method == "POST" {
					if reason != "transport" {
						t.Fatal("issued a ticket without current authority")
					}
					return &httpx.Response{Status: 403, Body: []byte(`{"message":"private"}`)}, nil
				}
				switch reason {
				case "different application":
					return nativeResponse(`{"id":"1","embedded_surfaces":[5]}`)
				case "no surfaces":
					return nativeResponse(`{"id":"1070087967294631976","embedded_surfaces":[]}`)
				case "removed before issue":
					s.onDispatch(gateway.Dispatch{Type: "CHANNEL_DELETE", Data: json.RawMessage(`{"id":"101","guild_id":"100"}`)})
				}
				return nativeResponse(ticketApplication)
			}))
			result, err := s.RefreshBoardTicket(t.Context(), 10, lease)
			if err == nil || result != nil || strings.Contains(err.Error(), "private") || calls == 0 || reason == "transport" && calls != 2 {
				t.Fatalf("invalid ticket authorization: %v", err)
			}
			if reason == "no surfaces" && !errors.Is(err, ErrBoardTicketUnsupported) {
				t.Fatal("unavailable application not distinguished from transport failure")
			}
		})
	}
}

func TestBoardTicketWithdrawal(t *testing.T) {
	for _, reason := range []string{"grant", "expiry", "login", "replacement", "channel access", "reload"} {
		t.Run(reason, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s, lease, end := activityUploadSession(t)
				authorizeMoment(t, s, lease)
				s.embeddedActivities.leases[lease].grant.expires = time.Now().Add(time.Second)
				issued := false
				s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
					if req.Method == "GET" {
						return nativeResponse(ticketApplication)
					}
					issued = true
					switch reason {
					case "grant":
						s.onDispatch(gateway.Dispatch{Type: "OAUTH2_TOKEN_REVOKE", Data: json.RawMessage(`{"access_token":"board"}`)})
					case "expiry":
						time.Sleep(time.Second)
					case "login":
						end()
					case "replacement":
						s.onDispatch(gateway.Dispatch{Type: "EMBEDDED_ACTIVITY_UPDATE_V2", Data: json.RawMessage(`{"application_id":"1070087967294631976","launch_id":"901","composite_instance_id":"gc:101:900","location":{"id":"101","kind":"gc","channel_id":"101","guild_id":"100"},"participants":[{"user_id":"10","session_id":"gateway-session"}]}`)})
					case "channel access":
						s.onDispatch(gateway.Dispatch{Type: "CHANNEL_UPDATE", Data: json.RawMessage(`{"id":"101","guild_id":"100","type":0,"name":"general"}`)})
					case "reload":
						if err := s.CloseEmbeddedActivity(10, lease); err != nil {
							t.Fatal(err)
						}
					}
					synctest.Wait()
					return nativeResponse(`{"ticket":"private"}`)
				}))
				if ticket, err := s.RefreshBoardTicket(t.Context(), 10, lease); !issued || err == nil || ticket != nil {
					t.Fatalf("late ticket not discarded: issued=%v, error=%v", issued, err)
				}
			})
		})
	}
}
