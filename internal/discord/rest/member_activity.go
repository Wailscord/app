package rest

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (c *Client) SendActivityReply(ctx context.Context, channel snowflake.ID, message SendMessageParams, card json.RawMessage) (json.RawMessage, error) {
	body := struct {
		sendBody
		Entry json.RawMessage `json:"content_inventory_entry"`
	}{c.sendBody(&message), card}
	return c.raw(ctx, call{
		method: http.MethodPost, path: Endpoints.Messages(channel.String()), body: body,
		context: Location("content_inventory_memberlist"), timeout: time.Minute,
		omitTrace: true,
	})
}
