package app

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/session"
)

func (s *AppService) RegistrationOptions(ctx context.Context) (session.RegistrationOptions, error) {
	return whileSigningIn(ctx, s.c, "", func() (session.RegistrationOptions, error) { return s.c.sess.RegistrationOptions(ctx) })
}

func (s *AppService) Register(ctx context.Context, form session.Registration, captcha *CaptchaSolution) (LoginResult, error) {
	attempt, err := s.c.beginLogin("", "")
	if err != nil {
		return LoginResult{}, err
	}
	r, err := s.c.sess.Register(ctx, form, captcha.headers())
	if err != nil {
		return LoginResult{}, err
	}
	return s.c.finishLogin(ctx, attempt, r)
}

func (s *AppService) SuggestUsername(ctx context.Context, globalName string) (string, error) {
	return whileSigningIn(ctx, s.c, "", func() (string, error) { return s.c.sess.SuggestUsername(ctx, globalName) })
}

func (s *AppService) CheckUsername(ctx context.Context, username string) (session.UsernameCheck, error) {
	return whileSigningIn(ctx, s.c, "", func() (session.UsernameCheck, error) { return s.c.sess.CheckUsername(ctx, username) })
}

func (s *AppService) ForgotPassword(ctx context.Context, login string, captcha *CaptchaSolution, prompt string) (session.PasswordRecovery, error) {
	return whileSigningIn(ctx, s.c, prompt, func() (session.PasswordRecovery, error) {
		return s.c.sess.ForgotPassword(ctx, login, captcha.headers())
	})
}

func (s *AppService) VerifyLoginPhone(ctx context.Context, phone, code string, authorize bool, captcha *CaptchaSolution, prompt string) (session.PhoneProof, error) {
	return whileSigningIn(ctx, s.c, prompt, func() (session.PhoneProof, error) {
		return s.c.sess.VerifyLoginPhone(ctx, phone, code, authorize, captcha.headers())
	})
}

func (s *AppService) ResendLoginPhone(ctx context.Context, phone, prompt string) error {
	_, err := whileSigningIn(ctx, s.c, prompt, func() (struct{}, error) { return struct{}{}, s.c.sess.ResendLoginPhone(ctx, phone) })
	return err
}

func (s *AppService) ResetPassword(ctx context.Context, reset session.PasswordReset, captcha *CaptchaSolution, prompt string) (LoginResult, error) {
	attempt, err := s.c.beginLogin(prompt, reset.Ticket)
	if err != nil {
		return LoginResult{}, err
	}
	if attempt.challenge != nil && !slices.Contains(attempt.challenge.Methods, reset.Method) {
		return LoginResult{}, errChallengeExpired
	}
	source := ""
	if prompt == "" {
		source = "/reset"
	}
	r, err := s.c.sess.ResetPassword(ctx, reset, source, captcha.headers())
	if err != nil {
		return LoginResult{}, err
	}
	return s.c.finishLogin(ctx, attempt, r)
}

func whileSigningIn[T any](ctx context.Context, c *Core, prompt string, send func() (T, error)) (T, error) {
	var none T
	attempt, err := c.beginLogin(prompt, "")
	if err != nil {
		return none, err
	}
	result, err := send()
	if err != nil {
		return none, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.validLoginLocked(ctx, attempt) {
		return none, context.Canceled
	}
	return result, nil
}

var errNoSuspendedLogin = errors.New("no suspended login")

func (s *AppService) SuspendedAccount(ctx context.Context, request session.SuspendedRequest) (session.SuspendedReply, error) {
	c := s.c
	c.mu.Lock()
	token := c.suspended
	c.mu.Unlock()
	if token == "" {
		return session.SuspendedReply{}, errNoSuspendedLogin
	}
	reply, err := c.sess.Suspended(ctx, token, request)
	if err != nil {
		return session.SuspendedReply{}, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.suspended != token {
		return session.SuspendedReply{}, context.Canceled
	}
	return reply, nil
}

func (s *AppService) CloseSuspendedAccount() {
	s.c.mu.Lock()
	defer s.c.mu.Unlock()
	s.c.suspended = ""
}

type LaunchLink struct {
	Kind    string          `json:"kind"`
	Code    string          `json:"code"`
	Data    json.RawMessage `json:"data,omitempty"`
	Refused int             `json:"refused,omitempty"`
}

func (c *Core) launchLink() (link LaunchLink, ok bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.link.account != 0 {
		return link, false
	}
	if link.Code, ok = strings.CutPrefix(c.link.path, "/invite/"); ok {
		link.Kind = "invite"
	} else if link.Code, ok = strings.CutPrefix(c.link.path, "/gifts/"); ok {
		link.Kind = "gift"
	} else if ok = c.link.ticket != ""; ok {
		link = LaunchLink{Kind: "login"}
	}
	return link, ok
}

func (s *AppService) LaunchLink(ctx context.Context) (*LaunchLink, error) {
	link, ok := s.c.launchLink()
	if !ok {
		return nil, nil
	}
	if link.Kind == "login" {
		return &link, nil
	}
	resolve := s.c.sess.ResolveSignedOutInvite
	if link.Kind == "gift" {
		resolve = s.c.sess.ResolveSignedOutGift
	}
	var err error
	if link.Data, err = resolve(ctx, link.Code); err != nil {
		refused, ok := errors.AsType[*httpx.APIError](err)
		if !ok {
			return nil, err
		}
		link.Refused = refused.Status
	}
	return &link, nil
}

func (s *AppService) LoginWithLink(ctx context.Context, captcha *CaptchaSolution) (LoginResult, error) {
	attempt, err := s.c.beginLogin("", "")
	if err != nil {
		return LoginResult{}, err
	}
	s.c.mu.Lock()
	ticket := s.c.link.ticket
	s.c.mu.Unlock()
	if ticket == "" {
		return LoginResult{}, errors.New("no login link")
	}
	r, err := s.c.sess.LoginWithTicket(ctx, ticket, captcha.headers())
	if err != nil {
		return LoginResult{}, err
	}
	s.c.mu.Lock()
	if r.Captcha == nil && s.c.link.ticket == ticket {
		s.c.link = desktopLink{}
	}
	s.c.mu.Unlock()
	return s.c.finishLogin(ctx, attempt, r)
}

func (s *AppService) ForgetLaunchLink() {
	if _, ok := s.c.launchLink(); !ok {
		return
	}
	s.c.mu.Lock()
	defer s.c.mu.Unlock()
	if s.c.link.account == 0 {
		s.c.link = desktopLink{}
	}
}
