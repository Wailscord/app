package rest

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/sdk/snowflake"
)

var gameSessionID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

func (c *Client) GameJoinSecret(ctx context.Context, host, app snowflake.ID, session string, channel, message snowflake.ID) (string, error) {
	unavailable := errors.New("could not join the game")
	if host == 0 || app == 0 || !gameSessionID.MatchString(session) || message != 0 && channel == 0 {
		return "", unavailable
	}
	cl := call{method: http.MethodGet, path: Endpoints.UserActivityJoin(host.String(), session, app.String()), omitTrace: true}
	cl.query.id("channel_id", channel)
	cl.query.id("message_id", message)
	raw, err := c.raw(ctx, cl)
	if err != nil {
		if api, ok := errors.AsType[*httpx.APIError](err); ok {
			return "", &httpx.APIError{Status: api.Status, Code: api.Code}
		}
		return "", unavailable
	}
	var result struct {
		Secret  string  `json:"secret"`
		JoinURL *string `json:"join_url"`
	}
	if json.Unmarshal(raw, &result) != nil || result.JoinURL != nil || result.Secret == "" || len(result.Secret) > 4096 {
		return "", unavailable
	}
	return result.Secret, nil
}

func (c *Client) GameRPCOAuth(ctx context.Context, method string, query url.Values, body json.RawMessage) (json.RawMessage, error) {
	if method != http.MethodGet && method != http.MethodPost {
		return nil, errors.New("unsupported native OAuth method")
	}
	client := *c
	client.bus = nil
	return client.Do(ctx, method, "/oauth2/authorize", query, body)
}
