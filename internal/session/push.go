package session

import (
	"context"
	"errors"
	"slices"
	"sync"

	"github.com/Wailscord/app/internal/discord/rest"
)

const pushProvider = "gcm"

func (s *Session) SetPushToken(token string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.pushToken = token
}

func (s *Session) pushDevice() rest.PushDevice {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.pushToken == "" && !s.id.Mobile() {
		return rest.PushDevice{}
	}
	return rest.PushDevice{Provider: pushProvider, Token: s.pushToken}
}

func (s *Session) validLogins() ([]savedLogin, error) {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	b, err := s.readAccounts()
	if err != nil {
		return nil, err
	}
	return slices.DeleteFunc(b.Users, func(u savedLogin) bool { return u.Invalid || u.Token == "" }), nil
}

func (s *Session) RegisterPush(ctx context.Context) error {
	device := s.pushDevice()
	s.mu.Lock()
	current, token := s.userID, s.token
	s.mu.Unlock()
	if device.Token == "" || token == "" || !s.ready.Load() {
		return ErrNotLoggedIn
	}
	users, err := s.validLogins()
	if err != nil {
		return err
	}
	client := s.rest.WithHeader("Authorization", token)
	if len(users) < 2 {
		return client.RegisterDevice(ctx, device)
	}
	if i := slices.IndexFunc(users, func(u savedLogin) bool { return u.ID == current }); i > 0 {
		user := users[i]
		users = slices.Insert(slices.Delete(users, i, i+1), 0, user)
	}
	fetched := s.pushSyncTokens(ctx, users)
	tokens := make([]string, 0, len(users))
	for _, u := range users {
		if u.PushSync != "" {
			tokens = append(tokens, u.PushSync)
		}
	}
	if len(tokens) == 0 {
		return errors.New("no account could be registered for push notifications")
	}
	invalid, err := client.SyncDevices(ctx, device, tokens)
	return errors.Join(err, s.savePushSync(fetched, invalid))
}

func (s *Session) pushSyncTokens(ctx context.Context, users []savedLogin) map[string]string {
	var wg sync.WaitGroup
	for i := range users {
		u := &users[i]
		if u.PushSync != "" {
			continue
		}
		wg.Go(func() {
			token, err := s.rest.WithHeader("Authorization", u.Token).DeviceSyncToken(ctx)
			if err != nil {
				s.log.Warn("push sync token", "account", u.ID, "err", err)
				return
			}
			u.PushSync = token
		})
	}
	wg.Wait()
	tokens := make(map[string]string, len(users))
	for _, u := range users {
		tokens[u.ID] = u.PushSync
	}
	return tokens
}

func (s *Session) savePushSync(tokens map[string]string, invalid []string) error {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	b, err := s.readAccounts()
	if err != nil {
		return err
	}
	changed := false
	for i := range b.Users {
		token, known := tokens[b.Users[i].ID]
		if slices.Contains(invalid, token) {
			token = ""
		}
		if known && token != b.Users[i].PushSync {
			b.Users[i].PushSync, changed = token, true
		}
	}
	if !changed {
		return nil
	}
	return s.writeAccounts(b)
}

func (s *Session) SelectLogin(id string) error {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	b, err := s.readAccounts()
	if err != nil {
		return err
	}
	i := b.index(id)
	if i < 0 || b.Users[i].Invalid || b.Users[i].Token == "" {
		return errLoginExpired
	}
	if s.LoggedIn() {
		return errAccountChanged
	}
	b.Selected = id
	return s.writeAccounts(b)
}

func (s *Session) AccountREST(id string) (*rest.Client, error) {
	if s.MatchesLogin(id) {
		client, _ := s.LoginREST()
		if client != nil {
			return client, nil
		}
	}
	users, err := s.validLogins()
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(users, func(u savedLogin) bool { return u.ID == id })
	if i < 0 {
		return nil, ErrNotLoggedIn
	}
	return s.rest.WithHeader("Authorization", users[i].Token), nil
}

func (s *Session) AccountID() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.userID
}
