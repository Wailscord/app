package rest

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (c *Client) Checkpoint(ctx context.Context) (json.RawMessage, error) {
	return c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Checkpoint(), omitTrace: true})
}

type CheckpointCharacter struct {
	Base     uint8 `json:"base"`
	Shoes    uint8 `json:"shoes"`
	Outfit   uint8 `json:"outfit"`
	Face     uint8 `json:"face"`
	Hat      uint8 `json:"hat"`
	Wearable uint8 `json:"wearable"`
	Aura     uint8 `json:"aura"`
}

func (c *Client) CompleteCheckpoint(ctx context.Context, v CheckpointCharacter) error {
	if v.Base == 0 || v.Base > 15 || v.Face == 0 || v.Face > 15 || v.Outfit > 70 ||
		v.Hat > 14 || v.Shoes > 14 || v.Wearable > 14 || v.Aura > 14 {
		return errors.New("invalid Checkpoint character")
	}
	_, err := c.raw(ctx, call{method: http.MethodPost, path: Endpoints.CheckpointComplete(), body: v, omitTrace: true})
	return err
}

func (c *Client) SendCheckpoint(ctx context.Context, channel snowflake.ID, text, nonce string, flags int, card *uint8) (json.RawMessage, error) {
	if channel == 0 || nonce == "" || card != nil && *card > 2 || card == nil && strings.TrimSpace(text) == "" {
		return nil, errors.New("invalid Checkpoint message")
	}
	location := "checkpoint"
	if card == nil {
		location = "checkpoint-sidekick"
	}
	body := struct {
		sendBody
		Type *uint8 `json:"checkpoint_card_type,omitempty"`
	}{c.sendBody(&SendMessageParams{Content: text, Nonce: nonce, Flags: flags}), card}
	return c.raw(ctx, call{method: http.MethodPost, path: Endpoints.Messages(channel.String()), body: body,
		context: Location(location), timeout: time.Minute, omitTrace: true})
}
