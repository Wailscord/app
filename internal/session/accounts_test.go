package session

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/storage"
	types "github.com/Wailscord/app/sdk/discord"
)

func savedSession(t *testing.T, book accountBook) *Session {
	t.Helper()
	t.Cleanup(storage.MockKeychain(nil))
	s, err := New(Options{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.writeAccounts(book); err != nil {
		t.Fatal(err)
	}
	if book.Selected != "" {
		s.userID = book.Selected
		s.token = book.Users[book.index(s.userID)].Token
		s.savedToken = s.token
		s.stored = true
		s.conn = gateway.New(gateway.Options{})
		s.runCtx, s.cancel = context.WithCancel(t.Context())
		s.done = s.runCtx.Done()
		t.Cleanup(s.cancel)
		s.ready.Store(true)
	}
	return s
}

func twoLogins() accountBook {
	return accountBook{Selected: "10", Users: []savedLogin{
		{SavedAccount: SavedAccount{ID: "10", Username: "first"}, Token: "a-secret"},
		{SavedAccount: SavedAccount{ID: "20", Username: "second"}, Token: "b-secret"},
	}}
}

func TestReleaseWarningBeforeFirstReady(t *testing.T) {
	s := savedSession(t, twoLogins())
	s.ready.Store(false)
	s.opening = true
	login := s.runCtx
	s.InterruptLogin()
	if login.Err() == nil || s.claimLogin(login) || s.LoggedIn() || s.Connected() {
		t.Fatal("late gateway result could complete an interrupted sign-in")
	}
	if client, conn := s.LoginREST(); client != nil || conn != nil {
		t.Fatal("interrupted account still has a transport")
	}
	s.Stop()
	next, err := s.StoredLogin()
	if err != nil || next == nil || next.account.ID != "10" {
		t.Fatalf("interrupted sign-in lost the selected account: %v", err)
	}
}

func TestReleaseWarningKeepsEstablishedLogin(t *testing.T) {
	s := savedSession(t, twoLogins())
	s.opening = true
	if !s.claimLogin(s.runCtx) {
		t.Fatal("first READY rejected before a warning")
	}
	s.InterruptLogin()
	if !s.Connected() || !s.MatchesLogin("10") {
		t.Fatal("warning interrupted an active session")
	}
	s.onState(gateway.StateChange{State: gateway.StateDisconnected})
	s.InterruptLogin()
	if !s.LoggedIn() || s.runCtx.Err() != nil {
		t.Fatal("warning interrupted a reconnect")
	}
	s.onState(gateway.StateChange{State: gateway.StateResumed})
	if !s.Connected() || !s.MatchesLogin("10") {
		t.Fatal("established account did not resume")
	}
}

func TestAccountSwitch(t *testing.T) {
	s := savedSession(t, twoLogins())
	if err := s.State().Apply("READY", json.RawMessage(`{"user":{"id":"10"},"private_channels":[{"id":"55","type":1}]}`)); err != nil {
		t.Fatal(err)
	}
	f := &fakeDoer{}
	s.rest = rest.New(settingsDoer(func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
		r, err := f.Do(ctx, req)
		r.Body = []byte(`{"id":"20","username":"updated","email":"private@example.invalid","avatar":"picture"}`)
		return r, err
	}))
	rc, _ := s.LoginREST()
	choice, err := s.PrepareAccount(t.Context(), "10", "20", "")
	if err != nil {
		t.Fatal(err)
	}
	if prior, err := s.StoredLogin(); err != nil || prior == nil || prior.account.ID != "10" {
		t.Fatalf("selection changed before consent: %v", err)
	}
	if err := s.SaveAccount("10", choice); err != nil {
		t.Fatal(err)
	}
	var event ConnectionEvent
	s.bus.Subscribe(TopicConnection, func(e bus.Event) { event = e.Payload.(ConnectionEvent) })
	s.EndLogin(true)
	if !event.Switching || event.State != "logged-out" || s.LoggedIn() || s.Connected() || s.runCtx.Err() == nil {
		t.Fatal("renderer was not asked to reload after stopping the first login")
	}
	if _, ok := s.State().Channel(55); ok {
		t.Fatal("old DM still visible to extensions")
	}
	if _, err := rc.Me(t.Context()); err != nil {
		t.Fatal(err)
	}
	if len(f.reqs) != 2 || f.reqs[0].header.Get("Authorization") != "b-secret" || f.reqs[1].header.Get("Authorization") != "a-secret" {
		t.Fatal("account validation and previously queued requests used the wrong logins")
	}
	login, err := s.StoredLogin()
	if err != nil || login == nil || login.Token != "b-secret" || login.account.ID != "20" {
		t.Fatalf("next boot did not select the verified login: %v", err)
	}
	cards, err := s.SavedAccounts()
	if err != nil || len(cards) != 2 || cards[0].ID != "10" || cards[1].Username != "updated" {
		t.Fatalf("bad switcher cards: %+v, %v", cards, err)
	}
	raw, err := json.Marshal([]any{cards, choice, event})
	if err != nil || bytes.Contains(raw, []byte("secret")) || bytes.Contains(raw, []byte("private@")) {
		t.Fatalf("switcher exposed private fields: %v", err)
	}
}

func TestAccountValidationFailure(t *testing.T) {
	for _, tc := range []struct {
		name    string
		body    string
		err     error
		expired bool
	}{
		{"wrong user", `{"id":"30"}`, nil, true},
		{"expired", "", &httpx.APIError{Status: http.StatusUnauthorized}, true},
		{"forbidden", "", &httpx.APIError{Status: http.StatusForbidden}, true},
		{"downtime", "", &httpx.APIError{Status: http.StatusForbidden, Code: 40117}, false},
		{"challenge", "", &httpx.APIError{Status: http.StatusForbidden, CaptchaKey: []string{"required"}}, false},
		{"offline", "", context.Canceled, false},
		{"malformed", `{`, nil, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := savedSession(t, twoLogins())
			s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
				return &httpx.Response{Body: []byte(tc.body)}, tc.err
			}))
			if _, err := s.PrepareAccount(t.Context(), "10", "20", ""); err == nil {
				t.Fatal("accepted an unverified login")
			}
			book, err := s.readAccounts()
			if err != nil || book.Selected != "10" || !s.MatchesLogin("10") || len(book.Users) != 2 {
				t.Fatalf("failed switch displaced the active user: %v", err)
			}
			if user := book.Users[1]; user.Invalid != tc.expired || (user.Token == "") != tc.expired {
				t.Errorf("expired = %t, want %t", user.Invalid, tc.expired)
			}
		})
	}
}

func TestRefusedNewLoginKeepsEveryAccount(t *testing.T) {
	s := savedSession(t, twoLogins())
	s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		return nil, &httpx.APIError{Status: http.StatusUnauthorized}
	}))
	for _, token := range []string{"wrong", "a-secret"} {
		if _, err := s.PrepareAccount(t.Context(), "10", "", token); !errors.Is(err, ErrLoginRefused) {
			t.Fatalf("refused login: %v", err)
		}
	}
	book, err := s.readAccounts()
	if err != nil || book.Selected != "10" || !s.MatchesLogin("10") || len(book.Users) != 2 || book.Users[0].Token != "a-secret" || book.Users[0].Invalid {
		t.Fatalf("a refused login changed the saved accounts: %+v, %v", book, err)
	}
}

func TestLateAccountValidationFailure(t *testing.T) {
	s := savedSession(t, twoLogins())
	s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		choice := LoginChoice{account: SavedAccount{ID: "20"}, Token: "b-secret", stored: true}
		if err := s.SaveAccount("10", choice); err != nil {
			t.Fatal(err)
		}
		return nil, &httpx.APIError{Status: http.StatusUnauthorized}
	}))
	if _, err := s.PrepareAccount(t.Context(), "10", "20", ""); !errors.Is(err, errLoginExpired) {
		t.Fatalf("late account check: %v", err)
	}
	login, err := s.StoredLogin()
	if err != nil || login == nil || login.account.ID != "20" || login.Token != "b-secret" {
		t.Fatalf("an earlier request erased the selected login: %v", err)
	}
}

func TestAccountRemoval(t *testing.T) {
	for target, token := range map[string]string{"10": "a-secret", "20": "b-secret"} {
		t.Run(target, func(t *testing.T) {
			book := twoLogins()
			s := savedSession(t, book)
			f := &fakeDoer{}
			s.rest = rest.New(f)
			if err := s.RemoveAccount(t.Context(), "20", target); !errors.Is(err, errAccountChanged) {
				t.Fatalf("stale removal: %v", err)
			}
			if err := s.RemoveAccount(t.Context(), "10", target); err != nil {
				t.Fatal(err)
			}
			if len(f.reqs) != 1 || f.reqs[0].path != "/auth/logout" || f.reqs[0].header.Get("Authorization") != token {
				t.Fatal("sign-out did not target only the removed account")
			}
			cards, err := s.SavedAccounts()
			if err != nil || len(cards) != 1 || cards[0].ID == target {
				t.Fatalf("remaining accounts = %+v, %v", cards, err)
			}
			login, err := s.StoredLogin()
			if err != nil || (login == nil) != (target == "10") || s.LoggedIn() != (target != "10") {
				t.Fatalf("unexpected automatic login after removal: %v", err)
			}
		})
	}
}

func TestAccountLimitAndReauthentication(t *testing.T) {
	book := twoLogins()
	for _, id := range []string{"30", "40", "50"} {
		book.Users = append(book.Users, savedLogin{SavedAccount: SavedAccount{ID: id}, Token: "saved-" + id})
	}
	s := savedSession(t, book)
	if !errors.Is(s.CanAddAccount("10"), errAccountLimit) {
		t.Fatal("offered a sixth login")
	}
	if err := s.expireLogin("10", "20", "b-secret"); err != nil {
		t.Fatal(err)
	}
	if err := s.CanAddAccount("10"); err != nil {
		t.Fatalf("refused reauthentication: %v", err)
	}
	newLogin := LoginChoice{account: SavedAccount{ID: "60"}, Token: "fresh", stored: true}
	if err := s.SaveAccount("10", newLogin); !errors.Is(err, errAccountLimit) {
		t.Fatalf("replaced a different account: %v", err)
	}
	newLogin.account.ID = "20"
	if err := s.SaveAccount("10", newLogin); err != nil {
		t.Fatal(err)
	}
	login, err := s.StoredLogin()
	if err != nil || login == nil || login.Token != "fresh" || login.account.Invalid {
		t.Fatalf("failed to restore the reauthenticated login: %v", err)
	}
}

func TestSavedLoginMigrationAndRefresh(t *testing.T) {
	s := savedSession(t, accountBook{})
	if err := s.opts.Secrets.Set(secretToken, "old-login"); err != nil {
		t.Fatal(err)
	}
	login, err := s.StoredLogin()
	if err != nil || login == nil || login.Token != "old-login" {
		t.Fatalf("could not restore the single saved login: %v", err)
	}
	me := types.User{ID: 10, Username: "first"}
	if err := s.rememberLogin(me, login.Token, "updated"); err != nil {
		t.Fatal(err)
	}
	if err := s.expireLogin("10", "10", login.Token); err != nil {
		t.Fatal(err)
	}
	if err := s.rememberLogin(me, login.Token, "stale"); err != nil {
		t.Fatal(err)
	}
	current, err := s.StoredLogin()
	if err != nil || current == nil || current.Token != "updated" || current.account.Username != "first" {
		t.Fatalf("stale event overwrote refreshed account: %v", err)
	}
	if err := s.expireLogin("10", "10", current.Token); err != nil {
		t.Fatal(err)
	}
	if next, err := s.StoredLogin(); err != nil || next != nil {
		t.Fatalf("expired session still selected: %v", err)
	}
	if err := s.RemoveAccount(t.Context(), "", "10"); err != nil {
		t.Fatal(err)
	}
	if cards, err := s.SavedAccounts(); err != nil || len(cards) != 0 {
		t.Fatalf("expired login still offered: %+v, %v", cards, err)
	}
}
