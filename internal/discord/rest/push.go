package rest

import (
	"context"
	"encoding/json"
	"net/http"
)

type PushDevice struct {
	Provider string
	Token    string
}

const pushBundle = "com.discord"

func (c *Client) RegisterDevice(ctx context.Context, d PushDevice) error {
	body := struct {
		Provider string `json:"provider"`
		Token    string `json:"token"`
		Bypass   bool   `json:"bypass_server_throttling_supported"`
		Bundle   string `json:"bundle_id"`
	}{d.Provider, d.Token, true, pushBundle}
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.Devices(), body: body})
	return err
}

func (c *Client) DeviceSyncToken(ctx context.Context) (string, error) {
	resp, err := c.send(ctx, call{method: http.MethodGet, path: Endpoints.DevicesSyncToken()})
	if err != nil {
		return "", err
	}
	return decodeField(resp.Body, "token")
}

func (c *Client) SyncDevices(ctx context.Context, d PushDevice, tokens []string) (invalid []string, err error) {
	body := struct {
		Provider string   `json:"provider"`
		Token    string   `json:"token"`
		Tokens   []string `json:"push_sync_tokens"`
		Bypass   bool     `json:"bypass_server_throttling_supported"`
		Bundle   string   `json:"bundle_id"`
	}{d.Provider, d.Token, tokens, true, pushBundle}
	resp, err := c.send(ctx, call{method: http.MethodPut, path: Endpoints.DevicesSync(), body: body})
	if err != nil || len(resp.Body) == 0 {
		return nil, err
	}
	var out struct {
		Invalid []string `json:"invalid_push_sync_tokens"`
	}
	return out.Invalid, json.Unmarshal(resp.Body, &out)
}

func (c *Client) StopRinging(ctx context.Context, channel string) error {
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.CallStopRinging(channel), body: struct{}{}})
	return err
}
