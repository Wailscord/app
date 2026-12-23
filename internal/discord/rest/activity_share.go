package rest

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (c *Client) TrustedActivityLink(ctx context.Context, app snowflake.ID, link string) bool {
	raw, err := c.raw(ctx, call{
		method: http.MethodGet, path: Endpoints.ActivitiesTrustedLinks(app.String()),
		query: Query{{"url", link}}, omitTrace: true, timeout: 500 * time.Millisecond,
	})
	var result struct{ Trusted bool }
	return err == nil && json.Unmarshal(raw, &result) == nil && result.Trusted
}

func (c *Client) SendActivityShare(ctx context.Context, account, channel snowflake.ID, message string, files []MultipartFile, check func() error) error {
	return c.sendActivityShare(ctx, account, channel, message, files, LocationActivityShare, check)
}

func (c *Client) sendActivityShare(ctx context.Context, account, channel snowflake.ID, message string, files []MultipartFile, location string, check func() error) error {
	params := SendMessageParams{Content: message, AllowedMentions: &AllowedMentions{Parse: []string{}}}
	if len(files) > 0 {
		params.Attachments = make([]Attachment, len(files))
		for i := range files {
			attachment, err := c.uploadActivityFile(ctx, channel, &files[i], check)
			if err != nil {
				return err
			}
			attachment.ID = strconv.Itoa(i)
			params.Attachments[i] = attachment
		}
	}
	if err := check(); err != nil {
		return err
	}
	body := c.sendBody(&params)
	raw, err := c.raw(ctx, call{
		method: http.MethodPost, path: Endpoints.Messages(channel.String()), body: body,
		context: Location(location), omitTrace: true,
	})
	var created shareReceipt
	if err != nil || !created.matches(raw, account, channel, body.Nonce, len(files)) {
		return errors.New("could not confirm activity share")
	}
	for i, attachment := range created.Attachments {
		if attachment.ID == 0 || attachment.Filename != files[i].Filename {
			return errors.New("could not confirm activity attachment")
		}
	}
	return nil
}

func (c *Client) uploadActivityFile(ctx context.Context, channel snowflake.ID, media *MultipartFile, check func() error) (Attachment, error) {
	uploader, ok := c.d.(interface {
		PutActivityMoment(context.Context, string, []byte) error
	})
	failed := errors.New("could not upload activity attachment")
	if !ok || len(media.Data) == 0 {
		return Attachment{}, failed
	}
	if err := check(); err != nil {
		return Attachment{}, err
	}
	file := UploadFile{Filename: media.Filename, FileSize: int64(len(media.Data)), OriginalContentType: media.ContentType}
	slot, err := c.createUpload(ctx, channel, file, call{omitTrace: true})
	if err != nil || !validUploadFilename(slot.UploadFilename) {
		return Attachment{}, failed
	}
	if err := check(); err != nil {
		return Attachment{}, err
	}
	if uploader.PutActivityMoment(ctx, slot.UploadURL, media.Data) != nil {
		return Attachment{}, failed
	}
	return Attachment{Filename: media.Filename, UploadedFilename: slot.UploadFilename, OriginalContentType: media.ContentType}, nil
}
