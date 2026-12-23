package session

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

type pushServer struct {
	fakeDoer
	mu      sync.Mutex
	invalid string
	refuse  string
}

func (p *pushServer) Do(ctx context.Context, r *httpx.Request) (*httpx.Response, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	resp, err := p.fakeDoer.Do(ctx, r)
	if p.refuse != "" && r.Header.Get("Authorization") == p.refuse {
		return nil, errors.New("offline")
	}
	switch r.Method {
	case http.MethodGet:
		resp.Body = []byte(`{"token":"sync-` + r.Header.Get("Authorization") + `"}`)
	case http.MethodPut:
		resp.Body = []byte(`{"invalid_push_sync_tokens":[` + p.invalid + `]}`)
	}
	return resp, err
}

func (p *pushServer) take() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	var out []string
	for _, r := range p.reqs {
		out = append(out, strings.TrimSpace(r.method+" "+r.path+" "+r.header.Get("Authorization")+" "+string(r.body)))
	}
	p.reqs = nil
	return strings.Join(out, "\n")
}

func pushSession(t *testing.T, book accountBook) (*Session, *pushServer) {
	t.Helper()
	s, p := savedSession(t, book), &pushServer{}
	s.rest = rest.New(p)
	s.SetPushToken("device")
	return s, p
}

func TestRegisterPushOfOneAccount(t *testing.T) {
	book := twoLogins()
	book.Users[1].Token, book.Users[1].Invalid = "", true
	s, p := pushSession(t, book)
	if err := s.RegisterPush(t.Context()); err != nil {
		t.Fatal(err)
	}
	want := `POST /users/@me/devices a-secret {"provider":"gcm","token":"device","bypass_server_throttling_supported":true,"bundle_id":"com.discord"}`
	if got := p.take(); got != want {
		t.Errorf("requests = %s, want %s", got, want)
	}
	s.ready.Store(false)
	if err := s.RegisterPush(t.Context()); !errors.Is(err, ErrNotLoggedIn) || p.take() != "" {
		t.Errorf("registration while disconnected = %v", err)
	}
}

func TestRegisterPushSyncsSeveralAccounts(t *testing.T) {
	book := twoLogins()
	book.Selected = "20"
	s, p := pushSession(t, book)
	sync := func(tokens string) string {
		return `PUT /users/@me/devices/sync b-secret {"provider":"gcm","token":"device","push_sync_tokens":[` + tokens +
			`],"bypass_server_throttling_supported":true,"bundle_id":"com.discord"}`
	}
	register := func() string {
		t.Helper()
		if err := s.RegisterPush(t.Context()); err != nil {
			t.Fatal(err)
		}
		return p.take()
	}
	p.refuse = "a-secret"
	if got := register(); !strings.HasSuffix(got, sync(`"sync-b-secret"`)) {
		t.Fatalf("requests with one unreachable account = %s", got)
	}
	p.refuse, p.invalid = "", `"sync-a-secret"`
	if got, want := register(), "GET /users/@me/devices/sync-token a-secret\n"+sync(`"sync-b-secret","sync-a-secret"`); got != want {
		t.Fatalf("requests = %s, want %s", got, want)
	}
	p.invalid = ""
	if got := register(); !strings.HasPrefix(got, "GET /users/@me/devices/sync-token a-secret\n") {
		t.Fatalf("an invalid sync token was not replaced: %s", got)
	}
	if got, want := register(), sync(`"sync-b-secret","sync-a-secret"`); got != want {
		t.Fatalf("requests with known sync tokens = %s, want %s", got, want)
	}
}

func TestLogoutUnregistersTheDevice(t *testing.T) {
	s, p := pushSession(t, twoLogins())
	if err := s.RemoveAccount(t.Context(), "10", "20"); err != nil {
		t.Fatal(err)
	}
	if got, want := p.take(), `POST /auth/logout b-secret {"provider":"gcm","token":"device","voip_provider":null}`; got != want {
		t.Errorf("requests = %s, want %s", got, want)
	}
}

func TestAccountRESTUsesTheSavedLogin(t *testing.T) {
	s, p := pushSession(t, twoLogins())
	for id, token := range map[string]string{"10": "a-secret", "20": "b-secret"} {
		client, err := s.AccountREST(id)
		if err != nil {
			t.Fatal(err)
		}
		if err := client.StopRinging(t.Context(), "5"); err != nil {
			t.Fatal(err)
		}
		if got, want := p.take(), "POST /channels/5/call/stop-ringing "+token+" {}"; got != want {
			t.Errorf("account %s sent %s, want %s", id, got, want)
		}
	}
	if _, err := s.AccountREST("30"); !errors.Is(err, ErrNotLoggedIn) {
		t.Errorf("unknown account = %v", err)
	}
}

func TestSelectLoginBeforeTheStart(t *testing.T) {
	s, _ := pushSession(t, twoLogins())
	if err := s.SelectLogin("20"); err == nil {
		t.Error("replaced a running login")
	}
	s.EndLogin(true)
	if err := s.SelectLogin("30"); err == nil {
		t.Error("selected an unknown account")
	}
	if err := s.SelectLogin("20"); err != nil {
		t.Fatal(err)
	}
	if login, err := s.StoredLogin(); err != nil || login.Token != "b-secret" {
		t.Errorf("next login = %+v, %v", login, err)
	}
}

func TestAppInBackgroundIsAway(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		check := observePresence(t, s, func() time.Duration { return -1 })
		time.Sleep(5 * time.Second)
		s.SetAppActive(false)
		check(2, "idle", time.Now().UnixMilli(), true)
		s.RecordActivity()
		time.Sleep(time.Minute)
		check(2, "idle", time.Now().Add(-time.Minute).UnixMilli(), true)
		s.SetAppActive(true)
		check(3, "online", 0, false)
	})
}
