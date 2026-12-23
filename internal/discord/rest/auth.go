package rest

import (
	"context"
	"encoding/json"
	"net/http"
)

type LoginParams struct {
	Login         string  `json:"login"`
	Password      string  `json:"password"`
	Undelete      bool    `json:"undelete"`
	LoginSource   *string `json:"login_source"`
	GiftCodeSKUID *string `json:"gift_code_sku_id"`
}

func (c *Client) Login(ctx context.Context, p LoginParams) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.Login(), body: p, retries: 2, noAuth: true})
}

func (c *Client) LoggedOut(ctx context.Context, method, path string, body any) (json.RawMessage, error) {
	return c.raw(ctx, call{method: method, path: path, body: body, noAuth: true, omitTrace: true})
}

type LoginMFAParams struct {
	Code            string  `json:"code"`
	Ticket          string  `json:"ticket"`
	LoginSource     *string `json:"login_source"`
	GiftCodeSKUID   *string `json:"gift_code_sku_id"`
	LoginInstanceID string  `json:"login_instance_id,omitempty"`
}

const (
	MFATOTP   = "totp"
	MFASMS    = "sms"
	MFABackup = "backup"
)

func (c *Client) LoginMFA(ctx context.Context, mfaType string, p LoginMFAParams) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.LoginMFA(mfaType), body: p, retries: 2, noAuth: true})
}

func (c *Client) SendMFASMS(ctx context.Context, ticket string) (json.RawMessage, error) {
	body := struct {
		Ticket string `json:"ticket"`
	}{ticket}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.LoginSMSSend(), body: body, noAuth: true})
}

func (c *Client) StartPasswordlessLogin(ctx context.Context) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.WebauthnPasswordlessChallenge(), noAuth: true})
}

func (c *Client) LoginWebAuthn(ctx context.Context, ticket, credential string, source, giftCodeSKUID *string) (json.RawMessage, error) {
	body := struct {
		Credential    string  `json:"credential"`
		Ticket        string  `json:"ticket"`
		Source        *string `json:"source"`
		GiftCodeSKUID *string `json:"giftCodeSKUId"`
	}{credential, ticket, source, giftCodeSKUID}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.WebauthnConditionalUILogin(), body: body, retries: 1, noAuth: true})
}

func (c *Client) FinishMFA(ctx context.Context, proof *MFAVerification) (string, error) {
	if proof.Captcha != nil {
		c = c.WithCaptcha(*proof.Captcha)
	}
	body := struct {
		Ticket  string `json:"ticket"`
		MFAType string `json:"mfa_type"`
		Data    string `json:"data"`
	}{proof.Ticket, proof.MFAType, proof.Data}
	resp, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.FinishMFACheck(), body: body, retries: 2})
	if err != nil {
		return "", err
	}
	return decodeField(resp.Body, "token")
}

type MFAVerification struct {
	Ticket  string   `json:"ticket"`
	MFAType string   `json:"mfa_type"`
	Data    string   `json:"data"`
	Captcha *Captcha `json:"captcha,omitempty"`
}

func (c *Client) Logout(ctx context.Context, device PushDevice) error {
	body := struct {
		Provider     *string `json:"provider"`
		Token        string  `json:"token,omitempty"`
		VoIPProvider *string `json:"voip_provider"`
	}{Token: device.Token}
	if device.Provider != "" {
		body.Provider = &device.Provider
	}
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.Logout(), body: body})
	return err
}

func (c *Client) LocationMetadata(ctx context.Context) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.AuthLocationMetadata(), retries: 2})
}

func (c *Client) HandoffExchange(ctx context.Context, key, token string) (json.RawMessage, error) {
	body := struct {
		Key   string `json:"key"`
		Token string `json:"handoff_token"`
	}{key, token}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.HandoffExchange(), body: body, noAuth: true})
}

func (c *Client) OneTimeLogin(ctx context.Context, ticket string) (json.RawMessage, error) {
	body := struct {
		Ticket string `json:"ticket"`
	}{ticket}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.OneTimeLogin(), body: body, noAuth: true})
}

func (c *Client) RemoteAuthLogin(ctx context.Context, ticket string) (json.RawMessage, error) {
	body := struct {
		Ticket string `json:"ticket"`
	}{ticket}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.RemoteAuthLogin(), body: body, noAuth: true})
}
