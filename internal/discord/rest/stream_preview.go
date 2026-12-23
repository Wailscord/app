package rest

import (
	"context"
	"encoding/base64"
	"errors"
	"image/jpeg"
	"net/http"
	"strings"
	"time"
)

var errStreamPreview = errors.New("could not publish stream preview")

func (c *Client) PublishStreamPreview(ctx context.Context, key, thumbnail string) error {
	const prefix = "data:image/jpeg;base64,"
	data, ok := strings.CutPrefix(thumbnail, prefix)
	if !ok || len(data) > 512<<10 || len(data)%4 != 0 {
		return errStreamPreview
	}
	image, err := jpeg.DecodeConfig(base64.NewDecoder(base64.StdEncoding, strings.NewReader(data)))
	if err != nil || image.Width <= 0 || image.Height <= 0 || image.Width > 512 || image.Height > 288 {
		return errStreamPreview
	}
	body := struct {
		Thumbnail string `json:"thumbnail"`
	}{thumbnail}
	_, err = c.send(ctx, call{method: http.MethodPost, path: Endpoints.StreamPreview(key), body: body, omitTrace: true, timeout: 10 * time.Second})
	if err != nil {
		return errStreamPreview
	}
	return nil
}
