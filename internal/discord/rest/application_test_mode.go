package rest

import (
	"context"
	"net/http"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (c *Client) ApplicationTestMode(ctx context.Context, id snowflake.ID) (bool, error) {
	response, err := c.send(ctx, call{method: http.MethodGet, path: "/activities/" + id.String() + "/test-mode"})
	if err != nil {
		return false, err
	}
	return response.Status >= http.StatusOK && response.Status < http.StatusMultipleChoices, nil
}
