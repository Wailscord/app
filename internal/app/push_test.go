package app

import (
	"context"
	"errors"
	"log/slog"
	"maps"
	"testing"
	"testing/synctest"

	"github.com/Wailscord/app/internal/session"
)

type fakePush struct {
	tokens   []string
	token    string
	err      error
	denied   bool
	asked    int
	accounts []session.SavedAccount
	login    string
	current  string
	names    map[string]string
}

func (f *fakePush) SetPushToken(token string) { f.token = token }

func (f *fakePush) RegisterPush(context.Context) error {
	f.tokens = append(f.tokens, f.token)
	return f.err
}

func (f *fakePush) SavedAccounts() ([]session.SavedAccount, error) { return f.accounts, nil }

func (f *fakePush) MatchesLogin(id string) bool { return id == f.login }

func (f *fakePush) PushAllowed(ask bool) (bool, error) {
	if ask {
		f.asked++
	}
	return !f.denied, nil
}

func (f *fakePush) SetPushAccounts(current string, names map[string]string) error {
	f.current, f.names = current, names
	return nil
}

func pushTest(t *testing.T, f *fakePush, run func(p *pushRegistration, attempts func(want int))) {
	t.Helper()
	synctest.Test(t, func(t *testing.T) {
		p := &pushRegistration{sess: f, host: f, log: slog.New(slog.DiscardHandler)}
		run(p, func(want int) {
			t.Helper()
			synctest.Wait()
			if len(f.tokens) != want {
				t.Fatalf("registered %q, want %d attempts", f.tokens, want)
			}
		})
	})
}

func TestPushRegistersOncePerConnection(t *testing.T) {
	f := &fakePush{}
	pushTest(t, f, func(p *pushRegistration, attempts func(int)) {
		p.setToken("a")
		attempts(0)
		p.connection("ready")
		attempts(1)
		p.connection("disconnected")
		p.connection("resumed")
		p.setToken("a")
		p.permissionChanged()
		attempts(1)
		p.connection("ready")
		attempts(2)
	})
}

func TestPushRegistersANewToken(t *testing.T) {
	f := &fakePush{}
	pushTest(t, f, func(p *pushRegistration, attempts func(int)) {
		p.connection("ready")
		attempts(0)
		p.setToken("a")
		attempts(1)
		p.setToken("b")
		attempts(2)
		if f.tokens[1] != "b" {
			t.Errorf("registered %q after the token changed", f.tokens[1])
		}
		p.connection("logged-out")
		p.setToken("c")
		attempts(2)
	})
}

func TestPushWaitsForPermission(t *testing.T) {
	f := &fakePush{denied: true}
	pushTest(t, f, func(p *pushRegistration, attempts func(int)) {
		p.setToken("a")
		p.connection("ready")
		attempts(0)
		if f.asked != 1 {
			t.Errorf("asked %d times, want once", f.asked)
		}
		p.permissionChanged()
		attempts(0)
		if f.asked != 2 {
			t.Errorf("asked %d times, want again when the app returns", f.asked)
		}
		f.denied = false
		p.permissionChanged()
		attempts(1)
		p.permissionChanged()
		attempts(1)
	})
}

func TestPushAsksAfterResuming(t *testing.T) {
	f := &fakePush{denied: true}
	pushTest(t, f, func(p *pushRegistration, attempts func(int)) {
		p.setToken("a")
		p.connection("ready")
		attempts(0)
		p.connection("disconnected")
		p.permissionChanged()
		attempts(0)
		if f.asked != 1 {
			t.Errorf("asked %d times while offline, want 1", f.asked)
		}
		p.connection("resumed")
		attempts(0)
		if f.asked != 2 {
			t.Errorf("asked %d times, want again after resuming", f.asked)
		}
	})
}

func TestPushRetriesAtTheNextConnection(t *testing.T) {
	f := &fakePush{err: errors.New("offline")}
	pushTest(t, f, func(p *pushRegistration, attempts func(int)) {
		p.setToken("a")
		p.connection("ready")
		attempts(1)
		p.permissionChanged()
		attempts(1)
		f.err = nil
		p.connection("disconnected")
		p.connection("resumed")
		attempts(2)
		p.connection("resumed")
		attempts(2)
	})
}

func TestPushFollowsTheAccounts(t *testing.T) {
	f := &fakePush{login: "1", accounts: []session.SavedAccount{
		{ID: "1", Username: "first"}, {ID: "2", Username: "second"}, {ID: "3", Username: "expired", Invalid: true},
	}}
	pushTest(t, f, func(p *pushRegistration, attempts func(int)) {
		p.setToken("a")
		p.connection("ready")
		attempts(1)
		if want := map[string]string{"1": "first", "2": "second"}; f.current != "1" || !maps.Equal(f.names, want) {
			t.Errorf("accounts = %q %v, want 1 %v", f.current, f.names, want)
		}
		f.accounts = f.accounts[:1]
		p.accountsChanged()
		attempts(2)
		f.login, f.accounts = "", nil
		p.connection("logged-out")
		attempts(2)
		if f.current != "" || len(f.names) != 0 {
			t.Errorf("accounts after the logout = %q %v", f.current, f.names)
		}
	})
}

func TestPushPath(t *testing.T) {
	for _, test := range []struct {
		links []string
		want  string
	}{
		{[]string{"/channels/1/2/3"}, "/channels/1/2/3"},
		{[]string{"/channels/@me/2"}, "/channels/@me/2"},
		{[]string{"https://discord.com/channels/1/2"}, "/channels/1/2"},
		{[]string{"discord://-/quest-home"}, "/quest-home"},
		{[]string{"com.discord://channels/1/2"}, "/channels/1/2"},
		{[]string{"https://example.com/channels/1/2", "/channels/1/2"}, "/channels/1/2"},
		{[]string{"discord://-/login/one-time?token=x"}, ""},
		{[]string{"javascript:alert(1)", ""}, ""},
	} {
		if got := pushPath(test.links...); got != test.want {
			t.Errorf("pushPath(%q) = %q, want %q", test.links, got, test.want)
		}
	}
}
