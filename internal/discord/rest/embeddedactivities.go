package rest

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"strconv"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (c *Client) EmbeddedActivityAuthorization(ctx context.Context, token string) (json.RawMessage, error) {
	client := c.WithHeader("Authorization", "Bearer "+token)
	client.bus = nil
	return client.raw(ctx, call{method: http.MethodGet, path: "/oauth2/@me"})
}

func (c *Client) MainActivityTicket(ctx context.Context, id, channelID snowflake.ID) (string, error) {
	if id == 0 {
		return "", errors.New("activity application required")
	}
	body := json.RawMessage(`{"use_stateless_ticket":true,"surface":0}`)
	if channelID != 0 {
		body = json.RawMessage(`{"use_stateless_ticket":true,"channel_id":"` + channelID.String() + `"}`)
	}
	return c.activityTicket(ctx, id, body)
}

func (c *Client) ChannelFrameTicket(ctx context.Context, id, channelID snowflake.ID, surface int) (string, error) {
	if id == 0 || channelID == 0 || surface < 0 || surface > 2 {
		return "", errors.New("invalid channel app target")
	}
	body := json.RawMessage(`{"use_stateless_ticket":true,"channel_id":"` + channelID.String() + `","surface":` + strconv.Itoa(surface) + `}`)
	return c.activityTicket(ctx, id, body)
}

func (c *Client) activityTicket(ctx context.Context, id snowflake.ID, body json.RawMessage) (string, error) {
	raw, err := c.Do(ctx, http.MethodPost, Endpoints.ApplicationProxyTicket(id.String()), nil, body)
	var result struct {
		Ticket string `json:"ticket"`
	}
	if err != nil || json.Unmarshal(raw, &result) != nil || result.Ticket == "" || len(result.Ticket) > 8192 {
		return "", errors.New("could not obtain a Discord activity ticket")
	}
	return result.Ticket, nil
}

func (c *Client) UploadEmbeddedActivityImage(ctx context.Context, applicationID, channelID snowflake.ID, file MultipartFile) (json.RawMessage, error) {
	if applicationID == 0 {
		return nil, errors.New("activity application required")
	}
	var buf bytes.Buffer
	buf.Grow(len(file.Data) + 512)
	writer := multipart.NewWriter(&buf)
	header := textproto.MIMEHeader{}
	header.Set("Content-Disposition", multipart.FileContentDisposition("file", file.Filename))
	header.Set("Content-Type", file.ContentType)
	part, err := writer.CreatePart(header)
	if err != nil {
		return nil, err
	}
	if _, err := part.Write(file.Data); err != nil {
		return nil, err
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	var query Query
	query.id("channel_id", channelID)
	return c.raw(ctx, call{
		method: http.MethodPost, path: "/applications/" + applicationID.String() + "/attachment",
		query: query, rawBody: buf.Bytes(), contentType: writer.FormDataContentType(), omitTrace: true,
	})
}
