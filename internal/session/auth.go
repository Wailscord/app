package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"sort"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

type MFAChallenge struct {
	Ticket          string   `json:"ticket"`
	Methods         []string `json:"methods"`
	LoginInstanceID string   `json:"-"`
}

type LoginResult struct {
	Token           string            `json:"-"`
	MFA             *MFAChallenge     `json:"mfa,omitempty"`
	Captcha         json.RawMessage   `json:"captcha,omitempty"`
	FieldErrors     map[string]string `json:"fieldErrors,omitempty"`
	Message         string            `json:"error,omitempty"`
	Status          string            `json:"status,omitempty"`
	Suspended       string            `json:"-"`
	RetryAfter      float64           `json:"retryAfter,omitempty"`
	UserID          string            `json:"userId,omitempty"`
	RequiredActions []string          `json:"requiredActions,omitempty"`
}

type loginResponse struct {
	Token           string   `json:"token"`
	MFA             bool     `json:"mfa"`
	Ticket          string   `json:"ticket"`
	SMS             bool     `json:"sms"`
	TOTP            bool     `json:"totp"`
	Backup          bool     `json:"backup"`
	WebAuthn        *string  `json:"webauthn"`
	LoginInstanceID string   `json:"login_instance_id"`
	UserID          string   `json:"user_id"`
	RequiredActions []string `json:"required_actions"`
}

func (s *Session) PrepareLogin(ctx context.Context) error {
	s.prepareMu.Lock()
	defer s.prepareMu.Unlock()
	if s.id.Fingerprint() != "" {
		return nil
	}
	return s.loadLoggedOutLocked(ctx)
}

func (s *Session) LoadLoggedOut(ctx context.Context) error {
	s.prepareMu.Lock()
	defer s.prepareMu.Unlock()
	return s.loadLoggedOutLocked(ctx)
}

func (s *Session) loadLoggedOutLocked(ctx context.Context) error {
	if s.LoggedIn() {
		return nil
	}
	previous := s.id.InstallationID()
	err := s.loadExperiments(ctx, previous)
	if s.LoggedIn() || previous != "" && s.id.InstallationID() == previous {
		return err
	}
	return errors.Join(err, s.loadInstallationExperiments(ctx))
}

func (s *Session) loadExperiments(ctx context.Context, previous string) error {
	raw, err := s.rest.Do(ctx, http.MethodGet, rest.Endpoints.Experiments(), url.Values{"with_guild_experiments": {"true"}}, nil)
	if err != nil {
		return fmt.Errorf("fetch experiments: %w", err)
	}
	var body struct {
		Fingerprint  string `json:"fingerprint"`
		Installation string `json:"installation"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		return fmt.Errorf("decode experiments: %w", err)
	}
	if err := s.id.SetInstallationID(previous, body.Installation); err != nil {
		return err
	}
	if body.Fingerprint == "" || s.id.Fingerprint() != "" || s.LoggedIn() {
		return nil
	}
	return s.id.SetFingerprint(body.Fingerprint)
}

func (s *Session) loadInstallationExperiments(ctx context.Context) error {
	previous, client := s.id.InstallationID(), s.rest
	if previous != "" {
		client = client.WithHeader("X-Installation-ID", previous)
	}
	raw, err := client.Do(ctx, http.MethodGet, rest.Endpoints.ApexExperiments(), url.Values{"surface": {"2"}}, nil)
	if err != nil {
		return fmt.Errorf("fetch installation experiments: %w", err)
	}
	var body struct {
		Installation string                                `json:"installation"`
		Assignments  map[string]map[string]json.RawMessage `json:"assignments"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		return fmt.Errorf("decode installation experiments: %w", err)
	}
	s.installationExperiments = nil
	for _, unit := range body.Assignments[installationUnit] {
		s.installationExperiments = unit
	}
	return s.id.SetInstallationID(previous, body.Installation)
}

const installationUnit = "2"

func (s *Session) loginClient(captcha *rest.Captcha) *rest.Client {
	if captcha != nil {
		return s.rest.WithCaptcha(*captcha)
	}
	return s.rest
}

func (s *Session) Login(ctx context.Context, login, password string, undelete bool, captcha *rest.Captcha) (LoginResult, error) {
	if err := s.PrepareLogin(ctx); err != nil {
		s.log.Warn("prepare login", "err", err)
	}
	raw, err := s.loginClient(captcha).Login(ctx, rest.LoginParams{Login: login, Password: password, Undelete: undelete})
	if err != nil {
		return failure(err)
	}
	return s.finishLogin(raw)
}

func (s *Session) ExchangeHandoff(ctx context.Context, key, token string) (LoginResult, error) {
	if err := s.PrepareLogin(ctx); err != nil {
		s.log.Warn("prepare login", "err", err)
	}
	raw, err := s.loginClient(nil).HandoffExchange(ctx, key, token)
	if err != nil {
		return failure(err)
	}
	return s.finishLogin(raw)
}

func (s *Session) LoginWithTicket(ctx context.Context, ticket string, captcha *rest.Captcha) (LoginResult, error) {
	if err := s.PrepareLogin(ctx); err != nil {
		s.log.Warn("prepare login", "err", err)
	}
	raw, err := s.loginClient(captcha).OneTimeLogin(ctx, ticket)
	if err != nil {
		return failure(err)
	}
	return s.finishLogin(raw)
}

func (s *Session) SubmitMFA(ctx context.Context, challenge MFAChallenge, method, code string, captcha *rest.Captcha) (LoginResult, error) {
	p := rest.LoginMFAParams{Code: code, Ticket: challenge.Ticket, LoginInstanceID: challenge.LoginInstanceID}
	raw, err := s.loginClient(captcha).LoginMFA(ctx, method, p)
	if err != nil {
		return failure(err)
	}
	return s.finishLogin(raw)
}

type SMSDelivery struct {
	Phone   string          `json:"phone,omitempty"`
	Captcha json.RawMessage `json:"captcha,omitempty"`
}

func (s *Session) SendMFASMS(ctx context.Context, ticket string, captcha *rest.Captcha) (SMSDelivery, error) {
	raw, err := s.loginClient(captcha).SendMFASMS(ctx, ticket)
	if err != nil {
		if apiErr, ok := errors.AsType[*httpx.APIError](err); ok && apiErr.IsCaptcha() {
			return SMSDelivery{Captcha: apiErr.CaptchaBody()}, nil
		}
		return SMSDelivery{}, err
	}
	var body struct {
		Phone string `json:"phone"`
	}
	if json.Unmarshal(raw, &body) != nil || len(body.Phone) <= 4 {
		return SMSDelivery{}, nil
	}
	end := body.Phone[len(body.Phone)-4:]
	for _, digit := range end {
		if digit < '0' || digit > '9' {
			return SMSDelivery{}, nil
		}
	}
	return SMSDelivery{Phone: "**** " + end}, nil
}

func (s *Session) finishLogin(raw json.RawMessage) (LoginResult, error) {
	var r loginResponse
	if err := json.Unmarshal(raw, &r); err != nil {
		return LoginResult{}, fmt.Errorf("decode login response: %w", err)
	}
	if r.MFA {
		var methods []string
		if r.WebAuthn != nil && *r.WebAuthn != "" {
			methods = append(methods, "webauthn")
		}
		if r.TOTP {
			methods = append(methods, rest.MFATOTP)
		}
		if r.Backup {
			methods = append(methods, rest.MFABackup)
		}
		if r.SMS {
			methods = append(methods, rest.MFASMS)
		}
		if r.Ticket == "" || len(methods) == 0 {
			return LoginResult{Message: "Discord didn't provide a usable verification method."}, nil
		}
		return LoginResult{
			MFA:    &MFAChallenge{Ticket: r.Ticket, Methods: methods, LoginInstanceID: r.LoginInstanceID},
			UserID: r.UserID, RequiredActions: r.RequiredActions,
		}, nil
	}
	if r.Token == "" {
		return LoginResult{Message: "Login failed."}, nil
	}
	return LoginResult{Token: r.Token, UserID: r.UserID, RequiredActions: r.RequiredActions}, nil
}

func failure(err error) (LoginResult, error) {
	apiErr, ok := errors.AsType[*httpx.APIError](err)
	if !ok {
		return LoginResult{}, err
	}
	if apiErr.IsCaptcha() {
		return LoginResult{Captcha: apiErr.CaptchaBody()}, nil
	}
	res := LoginResult{
		FieldErrors: fieldErrors(apiErr.Errors), Message: apiErr.Message,
		Status: loginStatus(apiErr), RetryAfter: apiErr.RetryAfter.Seconds(),
	}
	if res.Status == LoginSuspended {
		res.Suspended = suspendedToken(apiErr.Body)
	}
	if apiErr.Cloudflare {
		res.Message = "Discord blocked the request. Try again later."
	}
	return res, nil
}

func fieldErrors(raw json.RawMessage) map[string]string {
	if len(raw) == 0 {
		return nil
	}
	var tree map[string]json.RawMessage
	if json.Unmarshal(raw, &tree) != nil {
		return nil
	}
	out := map[string]string{}
	keys := make([]string, 0, len(tree))
	for k := range tree {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		if msg := firstError(tree[k]); msg != "" {
			out[k] = msg
		}
	}
	return out
}

func firstError(raw json.RawMessage) string {
	var node map[string]json.RawMessage
	if json.Unmarshal(raw, &node) != nil {
		return ""
	}
	if errs, ok := node["_errors"]; ok {
		var list []struct {
			Message string `json:"message"`
		}
		if json.Unmarshal(errs, &list) == nil && len(list) > 0 {
			return list[0].Message
		}
	}
	for k, v := range node {
		if k == "_errors" {
			continue
		}
		if msg := firstError(v); msg != "" {
			return msg
		}
	}
	return ""
}
