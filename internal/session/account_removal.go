package session

import (
	"context"
	"errors"
	"slices"
)

func (s *Session) CompleteAccountRemoval(current, action string) error {
	scope, err := s.forgetConfirmedAccount(current, action)
	if err != nil {
		return err
	}
	if !s.requestCurrent(scope) {
		return context.Canceled
	}
	s.EndLogin(false)
	return nil
}

func (s *Session) forgetConfirmedAccount(current, action string) (requestScope, error) {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	s.mu.Lock()
	confirmation := s.completedRemoval
	if confirmation == nil || confirmation.scope.userID != current || confirmation.action != action || !s.requestCurrentLocked(confirmation.scope) {
		s.mu.Unlock()
		return requestScope{}, errors.New("account removal was not confirmed for this login")
	}
	scope, savedToken := confirmation.scope, s.savedToken
	s.mu.Unlock()

	book, err := s.readAccounts()
	if err != nil {
		return requestScope{}, err
	}
	i := book.index(current)
	if i < 0 || book.Users[i].Token != savedToken {
		return requestScope{}, errAccountChanged
	}
	book.Users = slices.Delete(book.Users, i, i+1)
	if book.Selected == current {
		book.Selected = ""
	}
	if err := s.writeAccounts(book); err != nil {
		return requestScope{}, err
	}
	return scope, nil
}
