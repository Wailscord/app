package app

import (
	"context"
	"crypto/rand"
	"errors"

	"github.com/Wailscord/app/internal/session"
)

var errChallengeExpired = errors.New("the verification request expired")

type loginAttempt struct {
	epoch     uint64
	current   string
	challenge *session.MFAChallenge
}

func (c *Core) loginLocked(prompt, ticket string) (loginAttempt, error) {
	if !c.loginAllowed {
		return loginAttempt{}, errUpdateGate
	}
	if prompt != c.addPrompt || !c.sess.MatchesLogin(c.addAccount) {
		return loginAttempt{}, context.Canceled
	}
	a := loginAttempt{epoch: c.loginEpoch, current: c.addAccount}
	if ticket != "" {
		if c.challenge == nil || c.challenge.Ticket != ticket {
			return loginAttempt{}, errChallengeExpired
		}
		a.challenge = c.challenge
	}
	return a, nil
}

func (c *Core) beginLogin(prompt, ticket string) (loginAttempt, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.loginLocked(prompt, ticket)
}

func (c *Core) validLoginLocked(ctx context.Context, a loginAttempt) bool {
	return ctx.Err() == nil && c.loginAllowed && c.loginEpoch == a.epoch &&
		(a.challenge == nil || c.challenge == a.challenge) && c.sess.MatchesLogin(a.current)
}

func (c *Core) finishLogin(ctx context.Context, a loginAttempt, result session.LoginResult) (LoginResult, error) {
	c.mu.Lock()
	if !c.validLoginLocked(ctx, a) {
		c.mu.Unlock()
		return LoginResult{}, context.Canceled
	}
	if result.Token == "" {
		if result.MFA != nil {
			c.stopRemoteAuthLocked()
			c.challenge = result.MFA
		}
		if result.Suspended != "" {
			c.stopRemoteAuthLocked()
			c.suspended = result.Suspended
		}
		c.mu.Unlock()
		return LoginResult{
			MFA: result.MFA, Captcha: result.Captcha, Error: result.Message, FieldErrors: result.FieldErrors,
			Status: result.Status, RetryAfter: result.RetryAfter, UserID: result.UserID, RequiredActions: result.RequiredActions,
		}, nil
	}
	c.mu.Unlock()
	if err := c.selectAccount(ctx, a, "", result.Token); err != nil {
		return LoginResult{}, err
	}
	return LoginResult{Done: true, UserID: result.UserID, RequiredActions: result.RequiredActions}, nil
}

func (c *Core) selectAccount(ctx context.Context, a loginAttempt, target, token string) error {
	login, err := c.sess.PrepareAccount(ctx, a.current, target, token)
	if err != nil {
		return err
	}
	c.bootMu.Lock()
	defer c.bootMu.Unlock()
	c.mu.Lock()
	if !c.validLoginLocked(ctx, a) {
		c.mu.Unlock()
		return context.Canceled
	}
	if err := c.sess.SaveAccount(a.current, login); err != nil {
		c.mu.Unlock()
		return err
	}
	c.invalidateLoginsLocked()
	if a.current == "" && target == "" {
		defer c.mu.Unlock()
		return c.sess.Start(login, false)
	}
	c.mu.Unlock()
	c.sess.EndLogin(true)
	return nil
}

func (s *AppService) SavedAccounts() ([]session.SavedAccount, error) {
	c := s.c
	c.mu.Lock()
	allowed := c.loginAllowed || c.sess.LoggedIn()
	c.mu.Unlock()
	if !allowed {
		return nil, errUpdateGate
	}
	return c.sess.SavedAccounts()
}

func (c *Core) accountAttempt(current string) (loginAttempt, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.loginAllowed {
		return loginAttempt{}, errUpdateGate
	}
	if !c.sess.MatchesLogin(current) {
		return loginAttempt{}, session.ErrNotLoggedIn
	}
	return loginAttempt{epoch: c.loginEpoch, current: current}, nil
}

func (s *AppService) BeginAddAccount(ctx context.Context, current string) (string, error) {
	c := s.c
	c.bootMu.Lock()
	defer c.bootMu.Unlock()
	a, err := c.accountAttempt(current)
	if err != nil {
		return "", err
	}
	if err := c.sess.CanAddAccount(current); err != nil {
		return "", err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.validLoginLocked(ctx, a) {
		return "", context.Canceled
	}
	c.invalidateLoginsLocked()
	c.addPrompt, c.addAccount = rand.Text(), current
	return c.addPrompt, nil
}

func (s *AppService) CancelAddAccount(prompt string) {
	c := s.c
	c.mu.Lock()
	defer c.mu.Unlock()
	if prompt != "" && c.addPrompt == prompt {
		c.invalidateLoginsLocked()
	}
}

func (s *AppService) SwitchAccount(ctx context.Context, current, target string) error {
	a, err := s.c.accountAttempt(current)
	if err != nil {
		return err
	}
	if target == "" {
		return errors.New("choose a saved account")
	}
	return s.c.selectAccount(ctx, a, target, "")
}

func (s *AppService) RemoveAccount(ctx context.Context, current, target string) error {
	c := s.c
	c.bootMu.Lock()
	defer c.bootMu.Unlock()
	c.mu.Lock()
	if current == "" && !c.loginAllowed {
		c.mu.Unlock()
		return errUpdateGate
	}
	if !c.sess.MatchesLogin(current) {
		c.mu.Unlock()
		return session.ErrNotLoggedIn
	}
	c.invalidateLoginsLocked()
	c.mu.Unlock()
	err := c.sess.RemoveAccount(ctx, current, target)
	if c.push != nil && current != target {
		c.push.accountsChanged()
	}
	return err
}

func (s *AppService) CompleteAccountRemoval(current, action string) error {
	c := s.c
	c.bootMu.Lock()
	defer c.bootMu.Unlock()
	c.mu.Lock()
	if current == "" || !c.sess.MatchesLogin(current) {
		c.mu.Unlock()
		return session.ErrNotLoggedIn
	}
	c.invalidateLoginsLocked()
	c.mu.Unlock()
	return c.sess.CompleteAccountRemoval(current, action)
}
