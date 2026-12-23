package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

const (
	LoginDisabled  = "disabled"
	LoginDeletion  = "deletion"
	LoginPhone     = "phone"
	LoginSuspended = "suspended"
	LoginRequired  = "login"
)

const (
	codeScheduledForDeletion = 20011
	codeAccountDisabled      = 20013
	codePhoneRequired        = 70007
)

func loginStatus(err *httpx.APIError) string {
	switch err.Code {
	case codeScheduledForDeletion:
		return LoginDeletion
	case codeAccountDisabled:
		return LoginDisabled
	case codePhoneRequired:
		return LoginPhone
	}
	if suspendedToken(err.Body) != "" {
		return LoginSuspended
	}
	return ""
}

func suspendedToken(raw json.RawMessage) string {
	var body struct {
		Suspended string `json:"suspended_user_token"`
	}
	if json.Unmarshal(raw, &body) != nil {
		return ""
	}
	return body.Suspended
}

type RegistrationOptions struct {
	Location    json.RawMessage `json:"location"`
	Experiments json.RawMessage `json:"experiments,omitempty"`
}

func (s *Session) RegistrationOptions(ctx context.Context) (RegistrationOptions, error) {
	if err := s.PrepareLogin(ctx); err != nil {
		s.log.Warn("prepare registration", "err", err)
	}
	location, err := s.rest.LocationMetadata(ctx)
	if err != nil {
		return RegistrationOptions{}, err
	}
	s.prepareMu.Lock()
	defer s.prepareMu.Unlock()
	return RegistrationOptions{Location: location, Experiments: s.installationExperiments}, nil
}

type Registration struct {
	Email            string `json:"email"`
	GlobalName       string `json:"globalName"`
	Username         string `json:"username"`
	Password         string `json:"password"`
	Birthday         string `json:"birthday"`
	Consent          bool   `json:"consent"`
	PromotionalEmail *bool  `json:"promotionalEmail,omitempty"`
	Invite           string `json:"invite,omitempty"`
	Gift             string `json:"gift,omitempty"`
}

func (s *Session) Register(ctx context.Context, form Registration, captcha *rest.Captcha) (LoginResult, error) {
	if err := s.PrepareLogin(ctx); err != nil {
		s.log.Warn("prepare registration", "err", err)
	}
	p := rest.RegisterParams{
		Email: form.Email, Username: form.Username, GlobalName: form.GlobalName, Password: form.Password,
		Consent: form.Consent, DateOfBirth: form.Birthday, PromotionalEmail: form.PromotionalEmail,
	}
	if form.Invite != "" {
		p.Invite = &form.Invite
	}
	if form.Gift != "" {
		p.GiftCodeSKUID = &form.Gift
	}
	if fingerprint := s.id.Fingerprint(); fingerprint != "" {
		p.Fingerprint = &fingerprint
	}
	raw, err := s.loginClient(captcha).Register(ctx, p)
	if err != nil {
		return failure(err)
	}
	return s.finishLogin(raw)
}

func (s *Session) SuggestUsername(ctx context.Context, globalName string) (string, error) {
	raw, err := s.rest.RegistrationUsername(ctx, globalName)
	if err != nil {
		return "", err
	}
	var body struct {
		Username string `json:"username"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		return "", fmt.Errorf("decode username suggestion: %w", err)
	}
	return body.Username, nil
}

type UsernameCheck struct {
	Taken      bool    `json:"taken"`
	Error      string  `json:"error,omitempty"`
	RetryAfter float64 `json:"retryAfter,omitempty"`
}

func (s *Session) CheckUsername(ctx context.Context, username string) (UsernameCheck, error) {
	raw, err := s.rest.CheckRegistrationUsername(ctx, username)
	if apiErr, ok := errors.AsType[*httpx.APIError](err); ok {
		if apiErr.Status == http.StatusTooManyRequests {
			seconds := apiErr.RetryAfter.Seconds()
			if seconds == 0 {
				seconds = 7
			}
			return UsernameCheck{RetryAfter: seconds}, nil
		}
		if apiErr.Status < http.StatusInternalServerError && apiErr.Status != http.StatusUnauthorized {
			message := apiErr.Message
			for _, field := range fieldErrors(apiErr.Errors) {
				message = field
			}
			return UsernameCheck{Error: message}, nil
		}
	}
	if err != nil {
		return UsernameCheck{}, err
	}
	var check UsernameCheck
	if err := json.Unmarshal(raw, &check); err != nil {
		return UsernameCheck{}, fmt.Errorf("decode username check: %w", err)
	}
	return check, nil
}

type PasswordRecovery struct {
	OneTimeLogin bool              `json:"oneTimeLogin,omitempty"`
	Phone        bool              `json:"phone,omitempty"`
	Captcha      json.RawMessage   `json:"captcha,omitempty"`
	FieldErrors  map[string]string `json:"fieldErrors,omitempty"`
	Message      string            `json:"error,omitempty"`
}

func (s *Session) ForgotPassword(ctx context.Context, login string, captcha *rest.Captcha) (PasswordRecovery, error) {
	raw, err := s.loginClient(captcha).ForgotPassword(ctx, login)
	if err != nil {
		r, err := failure(err)
		return PasswordRecovery{Phone: r.Status == LoginPhone, Captcha: r.Captcha, FieldErrors: r.FieldErrors, Message: r.Message}, err
	}
	var body struct {
		Method string `json:"method"`
	}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &body); err != nil {
			return PasswordRecovery{}, fmt.Errorf("decode password recovery: %w", err)
		}
	}
	return PasswordRecovery{OneTimeLogin: body.Method == "one_time_login"}, nil
}

type PhoneProof struct {
	Token   string          `json:"token,omitempty"`
	Captcha json.RawMessage `json:"captcha,omitempty"`
	Message string          `json:"error,omitempty"`
}

func (s *Session) VerifyLoginPhone(ctx context.Context, phone, code string, authorize bool, captcha *rest.Captcha) (PhoneProof, error) {
	token, err := s.loginClient(captcha).VerifyLoginPhone(ctx, phone, code)
	if err == nil && authorize {
		err = s.rest.AuthorizeIP(ctx, token)
	}
	if err != nil {
		r, err := failure(err)
		return PhoneProof{Captcha: r.Captcha, Message: r.Message}, err
	}
	if authorize {
		return PhoneProof{}, nil
	}
	return PhoneProof{Token: token}, nil
}

func (s *Session) ResendLoginPhone(ctx context.Context, phone string) error {
	return s.rest.ResendLoginPhone(ctx, phone)
}

type PasswordReset struct {
	Token    string `json:"token"`
	Password string `json:"password"`
	Ticket   string `json:"ticket,omitempty"`
	Method   string `json:"method,omitempty"`
	Code     string `json:"code,omitempty"`
}

func (s *Session) ResetPassword(ctx context.Context, p PasswordReset, source string, captcha *rest.Captcha) (LoginResult, error) {
	client := s.loginClient(captcha)
	var raw json.RawMessage
	var err error
	if p.Ticket == "" {
		raw, err = client.ResetPassword(ctx, rest.ResetPasswordParams{Token: p.Token, Password: p.Password, Source: source})
	} else {
		raw, err = client.ResetPasswordMFA(ctx, rest.ResetPasswordMFAParams{
			Code: p.Code, Ticket: p.Ticket, Password: p.Password, Token: p.Token, Source: source, Method: p.Method,
		})
	}
	if err != nil {
		return failure(err)
	}
	var body struct {
		Token string `json:"token"`
		MFA   bool   `json:"mfa"`
	}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &body); err != nil {
			return LoginResult{}, fmt.Errorf("decode password reset: %w", err)
		}
	}
	if !body.MFA && body.Token == "" {
		return LoginResult{Status: LoginRequired}, nil
	}
	return s.finishLogin(raw)
}
