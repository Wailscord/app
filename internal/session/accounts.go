package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/storage"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

var (
	errAccountChanged = errors.New("the current account changed")
	errAccountLimit   = errors.New("you can't save more accounts")
	errLoginExpired   = errors.New("session expired. Log in again")

	ErrLoginRefused = errors.New("login refused by Discord. Log in again")
)

type SavedAccount struct {
	ID            string  `json:"id"`
	Username      string  `json:"username"`
	Discriminator string  `json:"discriminator"`
	Avatar        *string `json:"avatar"`
	Invalid       bool    `json:"invalid"`
}

type savedLogin struct {
	SavedAccount
	Token    string `json:"token,omitempty"`
	PushSync string `json:"pushSync,omitempty"`
}

type accountBook struct {
	Selected string       `json:"selected"`
	Users    []savedLogin `json:"users"`
	legacy   string
}

func (b *accountBook) index(id string) int {
	return slices.IndexFunc(b.Users, func(u savedLogin) bool { return u.ID == id })
}

func (s *Session) readAccounts() (accountBook, error) {
	var b accountBook
	value, err := s.opts.Secrets.Get(secretToken)
	if errors.Is(err, storage.ErrNoSecret) {
		return b, nil
	}
	if err != nil {
		return b, err
	}
	if !strings.HasPrefix(value, "{") {
		b.legacy = value
		return b, nil
	}
	if err := json.Unmarshal([]byte(value), &b); err != nil {
		return accountBook{}, errors.New("could not read saved Discord logins")
	}
	if b.Selected != "" && b.index(b.Selected) < 0 {
		return accountBook{}, errors.New("selected Discord account is missing")
	}
	return b, nil
}

func (s *Session) writeAccounts(b accountBook) error {
	if len(b.Users) == 0 {
		return s.opts.Secrets.Delete(secretToken)
	}
	data, err := json.Marshal(b)
	if err != nil {
		return err
	}
	return s.opts.Secrets.Set(secretToken, string(data))
}

type LoginChoice struct {
	Token   string `json:"-"`
	account SavedAccount
	stored  bool
}

func (s *Session) StoredLogin() (*LoginChoice, error) {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	b, err := s.readAccounts()
	if err != nil {
		return nil, err
	}
	if b.legacy != "" {
		return &LoginChoice{Token: b.legacy, stored: true}, nil
	}
	if b.Selected == "" {
		return nil, nil
	}
	u := b.Users[b.index(b.Selected)]
	if u.Invalid || u.Token == "" {
		return nil, errLoginExpired
	}
	return &LoginChoice{Token: u.Token, account: u.SavedAccount, stored: true}, nil
}

func (s *Session) SavedAccounts() ([]SavedAccount, error) {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	b, err := s.readAccounts()
	if err != nil {
		return nil, err
	}
	accounts := make([]SavedAccount, len(b.Users))
	for i, u := range b.Users {
		accounts[i] = u.SavedAccount
	}
	return accounts, nil
}

func (s *Session) MatchesLogin(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if id == "" {
		return s.conn == nil
	}
	return s.conn != nil && s.userID == id
}

func (s *Session) CanAddAccount(current string) error {
	if current == "" || !s.MatchesLogin(current) {
		return errAccountChanged
	}
	users, err := s.SavedAccounts()
	if err != nil {
		return err
	}
	if len(users) >= s.clientOptions().AccountLimit && !slices.ContainsFunc(users, func(u SavedAccount) bool { return u.Invalid }) {
		return errAccountLimit
	}
	return nil
}

func (s *Session) accountsFor(current string) (accountBook, error) {
	b, err := s.readAccounts()
	if err != nil {
		return b, err
	}
	if b.legacy != "" || b.Selected != current || !s.MatchesLogin(current) {
		return b, errAccountChanged
	}
	return b, nil
}

func (s *Session) PrepareAccount(ctx context.Context, current, target, token string) (LoginChoice, error) {
	s.accountsMu.Lock()
	b, err := s.accountsFor(current)
	s.accountsMu.Unlock()
	if err != nil {
		return LoginChoice{}, err
	}
	if target != "" {
		i := b.index(target)
		if i < 0 || target == current {
			return LoginChoice{}, errors.New("choose another saved account")
		}
		token = b.Users[i].Token
	}
	if token == "" {
		return LoginChoice{}, errLoginExpired
	}
	if err := ctx.Err(); err != nil {
		return LoginChoice{}, err
	}
	raw, err := s.rest.WithHeader("Authorization", token).Me(ctx)
	if err != nil {
		if api, ok := errors.AsType[*httpx.APIError](err); ok && !api.Cloudflare && !api.IsCaptcha() {
			if api.Status == http.StatusUnauthorized || api.Status == http.StatusForbidden && api.Code != 40117 {
				if target == "" {
					return LoginChoice{}, errors.Join(ErrLoginRefused, s.expireLogin(current, target, token))
				}
				return LoginChoice{}, errors.Join(errLoginExpired, s.expireLogin(current, target, token))
			}
		}
		return LoginChoice{}, err
	}
	var account SavedAccount
	if err := json.Unmarshal(raw, &account); err != nil {
		return LoginChoice{}, errors.New("could not read Discord account")
	}
	id, err := snowflake.Parse(account.ID)
	if err != nil || id == 0 || target != "" && account.ID != target {
		return LoginChoice{}, errors.Join(errAccountChanged, s.expireLogin(current, target, token))
	}
	account.Invalid = false
	return LoginChoice{Token: token, account: account, stored: true}, nil
}

func (b *accountBook) selectLogin(login savedLogin, limit int) error {
	if i := b.index(login.ID); i >= 0 {
		login.PushSync = b.Users[i].PushSync
		b.Users[i] = login
	} else if len(b.Users) >= limit {
		return errAccountLimit
	} else {
		b.Users = append(b.Users, login)
	}
	b.Selected = login.ID
	return nil
}

func (s *Session) SaveAccount(current string, login LoginChoice) error {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	b, err := s.accountsFor(current)
	if err != nil {
		return err
	}
	if !login.stored || login.account.ID == "" || login.Token == "" {
		return errLoginExpired
	}
	if err := b.selectLogin(savedLogin{SavedAccount: login.account, Token: login.Token}, s.clientOptions().AccountLimit); err != nil {
		return err
	}
	return s.writeAccounts(b)
}

func (s *Session) rememberLogin(me types.User, previous, token string) error {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	b, err := s.readAccounts()
	if err != nil {
		return err
	}
	id := me.ID.String()
	if b.legacy == "" {
		i := b.index(id)
		if b.Selected != id || b.Users[i].Token != previous {
			return nil
		}
		old := b.Users[i]
		if old.Token == token && old.Username == me.Username && old.Discriminator == me.Discriminator && equalAvatar(old.Avatar, me.Avatar) {
			return nil
		}
	} else if b.legacy != previous {
		return nil
	}
	account := SavedAccount{ID: id, Username: me.Username, Discriminator: me.Discriminator, Avatar: me.Avatar}
	if err := b.selectLogin(savedLogin{SavedAccount: account, Token: token}, s.clientOptions().AccountLimit); err != nil {
		return err
	}
	return s.writeAccounts(b)
}

func equalAvatar(a, b *string) bool {
	return a == b || a != nil && b != nil && *a == *b
}

func (s *Session) expireLogin(selected, id, token string) error {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	b, err := s.readAccounts()
	if err != nil {
		return err
	}
	if b.legacy != "" && b.legacy == token {
		return s.opts.Secrets.Delete(secretToken)
	}
	if b.Selected != selected || id == "" {
		return nil
	}
	i := b.index(id)
	if i < 0 || b.Users[i].Token != token {
		return nil
	}
	b.Users[i].Token = ""
	b.Users[i].Invalid = true
	if b.Selected == id {
		b.Selected = ""
	}
	return s.writeAccounts(b)
}

func (s *Session) EndLogin(switching bool) {
	s.Stop()
	s.endSession()
	s.bus.Publish(TopicConnection, ConnectionEvent{State: "logged-out", Switching: switching})
}

func (s *Session) RemoveAccount(ctx context.Context, current, target string) error {
	s.accountsMu.Lock()
	b, err := s.accountsFor(current)
	if err != nil {
		s.accountsMu.Unlock()
		return err
	}
	i := b.index(target)
	if i < 0 {
		s.accountsMu.Unlock()
		return errors.New("account is no longer saved")
	}
	token := b.Users[i].Token
	b.Users = slices.Delete(b.Users, i, i+1)
	if current == target {
		b.Selected = ""
	}
	err = s.writeAccounts(b)
	s.accountsMu.Unlock()
	if err != nil {
		return err
	}
	if current == target {
		s.EndLogin(false)
	}
	if token != "" {
		if err := s.rest.WithHeader("Authorization", token).Logout(ctx, s.pushDevice()); err != nil {
			return fmt.Errorf("removed locally but Discord sign-out failed: %w", err)
		}
	}
	return nil
}
