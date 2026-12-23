package rest

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (c *Client) ProductUpload(ctx context.Context, guild snowflake.ID, file UploadFile) (Upload, error) {
	file.ID = strconv.FormatUint(uploadCounter.Add(1), 10)
	body := struct {
		Files []UploadFile `json:"files"`
	}{[]UploadFile{file}}
	raw, err := c.raw(ctx, call{method: http.MethodPost, path: Endpoints.GuildProductCreateAttachmentUpload(guild.String()), body: body, omitTrace: true})
	var slots struct {
		Attachments []Upload `json:"attachments"`
	}
	if err != nil || json.Unmarshal(raw, &slots) != nil || len(slots.Attachments) != 1 || !validUploadFilename(slots.Attachments[0].UploadFilename) {
		return Upload{}, errors.New("invalid product upload slot")
	}
	return slots.Attachments[0], nil
}
