package rest

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"time"
)

type RegisterParams struct {
	Fingerprint      *string `json:"fingerprint"`
	Email            string  `json:"email,omitempty"`
	Username         string  `json:"username,omitempty"`
	GlobalName       string  `json:"global_name"`
	Password         string  `json:"password,omitempty"`
	Invite           *string `json:"invite"`
	Consent          bool    `json:"consent"`
	DateOfBirth      string  `json:"date_of_birth"`
	GiftCodeSKUID    *string `json:"gift_code_sku_id"`
	PromotionalEmail *bool   `json:"promotional_email_opt_in,omitempty"`
}

func (c *Client) Register(ctx context.Context, p RegisterParams) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.Register(), body: p})
}

func (c *Client) RegistrationUsername(ctx context.Context, globalName string) (json.RawMessage, error) {
	path := Endpoints.PomeloSuggestionsUnauthed() + "?" + url.Values{"global_name": {globalName}}.Encode()
	return c.raw(ctx, call{method: http.MethodGet, path: path, timeout: 1500 * time.Millisecond})
}

func (c *Client) CheckRegistrationUsername(ctx context.Context, username string) (json.RawMessage, error) {
	body := struct {
		Username string `json:"username"`
	}{username}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.PomeloAttemptUnauthed(), body: body})
}

func (c *Client) ForgotPassword(ctx context.Context, login string) (json.RawMessage, error) {
	body := struct {
		Login string `json:"login"`
	}{login}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.ForgotPassword(), body: body})
}

func (c *Client) VerifyLoginPhone(ctx context.Context, phone, code string) (string, error) {
	body := struct {
		Phone string `json:"phone"`
		Code  string `json:"code"`
	}{phone, code}
	resp, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.VerifyPhone(), body: body, noAuth: true})
	if err != nil {
		return "", err
	}
	return decodeField(resp.Body, "token")
}

func (c *Client) ResendLoginPhone(ctx context.Context, phone string) error {
	body := struct {
		Phone string `json:"phone"`
	}{phone}
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.ResendPhone(), body: body})
	return err
}

func (c *Client) AuthorizeIP(ctx context.Context, token string) error {
	body := struct {
		Token string `json:"token"`
	}{token}
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.AuthorizeIP(), body: body})
	return err
}

type ResetPasswordParams struct {
	Token    string `json:"token"`
	Password string `json:"password"`
	Source   string `json:"source,omitempty"`
}

func (c *Client) ResetPassword(ctx context.Context, p ResetPasswordParams) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.ResetPassword(), body: p})
}

type ResetPasswordMFAParams struct {
	Code     string `json:"code"`
	Ticket   string `json:"ticket"`
	Password string `json:"password"`
	Token    string `json:"token"`
	Source   string `json:"source,omitempty"`
	Method   string `json:"method"`
}

func (c *Client) ResetPasswordMFA(ctx context.Context, p ResetPasswordMFAParams) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.ResetPassword(), body: p})
}
