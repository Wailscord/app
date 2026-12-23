package rest

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

type CommandIndexTarget struct {
	ChannelID     snowflake.ID
	GuildID       snowflake.ID
	ApplicationID snowflake.ID
}

func (c *Client) ApplicationCommandIndex(ctx context.Context, t CommandIndexTarget) (json.RawMessage, error) {
	var path string
	switch {
	case !t.ChannelID.IsZero():
		path = Endpoints.ApplicationCommandIndexChannel(t.ChannelID.String())
	case !t.GuildID.IsZero():
		path = Endpoints.ApplicationCommandIndexGuild(t.GuildID.String())
	case !t.ApplicationID.IsZero():
		path = Endpoints.ApplicationCommandIndexApplication(t.ApplicationID.String())
	default:
		path = Endpoints.ApplicationCommandIndexUser()
	}
	resp, err := c.send(ctx, call{method: http.MethodGet, path: path, retries: 2})
	if err != nil {
		return nil, err
	}
	if resp.Status == http.StatusAccepted {
		return nil, &IndexingError{RetryAfter: 5 * time.Second, Body: resp.Body}
	}
	return resp.Body, nil
}

const (
	InteractionApplicationCommand = 2
	InteractionMessageComponent   = 3
	InteractionAutocomplete       = 4
	InteractionModalSubmit        = 5
)

type ApplicationCommandParams struct {
	ApplicationID     snowflake.ID
	GuildID           snowflake.ID
	ChannelID         snowflake.ID
	SessionID         string
	Data              json.RawMessage
	Nonce             string
	AnalyticsLocation string
	SectionName       string
	Source            string
}

func (c *Client) RunApplicationCommand(ctx context.Context, p ApplicationCommandParams) (string, error) {
	if p.Nonce == "" {
		p.Nonce = c.Nonce()
	}
	body := struct {
		Type              int             `json:"type"`
		ApplicationID     snowflake.ID    `json:"application_id"`
		GuildID           snowflake.ID    `json:"guild_id,omitzero"`
		ChannelID         snowflake.ID    `json:"channel_id"`
		SessionID         string          `json:"session_id"`
		Data              json.RawMessage `json:"data"`
		Nonce             string          `json:"nonce"`
		AnalyticsLocation string          `json:"analytics_location,omitempty"`
		SectionName       string          `json:"section_name,omitempty"`
		Source            string          `json:"source,omitempty"`
	}{InteractionApplicationCommand, p.ApplicationID, p.GuildID, p.ChannelID, p.SessionID, p.Data, p.Nonce, p.AnalyticsLocation, p.SectionName, p.Source}
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.Interactions(), body: body})
	return p.Nonce, err
}

type AutocompleteParams struct {
	ApplicationID snowflake.ID
	GuildID       snowflake.ID
	ChannelID     snowflake.ID
	SessionID     string
	Data          json.RawMessage
}

func (c *Client) Autocomplete(ctx context.Context, p AutocompleteParams) (string, error) {
	nonce := InteractionNonce(time.Now())
	body := struct {
		Type          int             `json:"type"`
		ApplicationID snowflake.ID    `json:"application_id"`
		GuildID       snowflake.ID    `json:"guild_id,omitzero"`
		ChannelID     snowflake.ID    `json:"channel_id"`
		SessionID     string          `json:"session_id"`
		Data          json.RawMessage `json:"data"`
		Nonce         string          `json:"nonce"`
	}{InteractionAutocomplete, p.ApplicationID, p.GuildID, p.ChannelID, p.SessionID, p.Data, nonce}
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.Interactions(), body: body, timeout: 3 * time.Second})
	return nonce, err
}

type ComponentParams struct {
	GuildID       snowflake.ID
	ChannelID     snowflake.ID
	MessageFlags  int
	MessageID     snowflake.ID
	ApplicationID snowflake.ID
	SessionID     string
	Data          json.RawMessage
}

func (c *Client) ClickComponent(ctx context.Context, p ComponentParams) (string, error) {
	nonce := InteractionNonce(time.Now())
	body := struct {
		Type          int             `json:"type"`
		Nonce         string          `json:"nonce"`
		GuildID       *snowflake.ID   `json:"guild_id"`
		ChannelID     snowflake.ID    `json:"channel_id"`
		MessageFlags  int             `json:"message_flags"`
		MessageID     snowflake.ID    `json:"message_id"`
		ApplicationID snowflake.ID    `json:"application_id"`
		SessionID     string          `json:"session_id"`
		Data          json.RawMessage `json:"data"`
	}{InteractionMessageComponent, nonce, nullableID(p.GuildID), p.ChannelID, p.MessageFlags, p.MessageID, p.ApplicationID, p.SessionID, p.Data}
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.Interactions(), body: body, timeout: 3 * time.Second})
	return nonce, err
}

type ModalSubmitParams struct {
	ApplicationID snowflake.ID
	ChannelID     snowflake.ID
	GuildID       snowflake.ID
	Data          json.RawMessage
	SessionID     string
}

func (c *Client) SubmitModal(ctx context.Context, p ModalSubmitParams) (string, error) {
	nonce := InteractionNonce(time.Now())
	body := struct {
		Type          int             `json:"type"`
		ApplicationID snowflake.ID    `json:"application_id"`
		ChannelID     snowflake.ID    `json:"channel_id"`
		GuildID       *snowflake.ID   `json:"guild_id"`
		Data          json.RawMessage `json:"data"`
		SessionID     string          `json:"session_id"`
		Nonce         string          `json:"nonce"`
	}{InteractionModalSubmit, p.ApplicationID, p.ChannelID, nullableID(p.GuildID), p.Data, p.SessionID, nonce}
	_, err := c.send(ctx, call{method: http.MethodPost, path: Endpoints.Interactions(), body: body})
	return nonce, err
}

func nullableID(id snowflake.ID) *snowflake.ID {
	if id.IsZero() {
		return nil
	}
	return &id
}
