package rest

import (
	"context"
	"encoding/json/v2"
	"errors"
	"net/http"
	"net/url"
	"path"
	"strings"
	"unicode"
)

func mediaUploadGuard(method, route string) error {
	write := method != http.MethodGet && method != http.MethodHead
	if !strings.Contains(route, "clips") && !strings.Contains(route, "%") && !(write && strings.Contains(route, "preview")) {
		return nil
	}
	route, _, _ = strings.Cut(route, "?")
	route, _, _ = strings.Cut(route, "#")
	decoded, err := url.PathUnescape(route)
	if err != nil {
		return errors.New("invalid media path")
	}
	clean := path.Clean("/" + strings.ReplaceAll(decoded, `\`, "/"))
	if strings.HasSuffix(clean, "/widgets/clips/upload") {
		return errors.New("clip uploads require a saved recording")
	}
	if write && strings.Contains(clean, "/streams/") && strings.HasSuffix(clean, "/preview") {
		return errors.New("stream previews require a confirmed share")
	}
	return nil
}

var errBoardUpload = errors.New("could not upload Board clip")

func (c *Client) UploadBoardClip(ctx context.Context, data []byte, check func() error) (string, error) {
	uploader, ok := c.d.(interface {
		PutBoardClip(context.Context, string, []byte) error
	})
	if !ok || len(data) == 0 {
		return "", errBoardUpload
	}
	if err := check(); err != nil {
		return "", err
	}
	body := struct {
		Size int `json:"file_size"`
	}{len(data)}
	raw, err := c.raw(ctx, call{method: http.MethodPost, path: Endpoints.UserProfileWidgetClipUpload(), body: body, omitTrace: true})
	if stale := check(); stale != nil {
		return "", stale
	}
	var slot Upload
	if err != nil || json.Unmarshal(raw, &slot) != nil || !validUploadFilename(slot.UploadFilename) {
		return "", errBoardUpload
	}
	err = uploader.PutBoardClip(ctx, slot.UploadURL, data)
	if stale := check(); stale != nil {
		return "", stale
	}
	if err != nil {
		return "", errBoardUpload
	}
	return slot.UploadFilename, nil
}

func validUploadFilename(name string) bool {
	return name != "" && len(name) <= 1024 && name != "." && name != ".." && !strings.HasPrefix(name, "../") &&
		!path.IsAbs(name) && path.Clean(name) == name && !strings.ContainsAny(name, "\\%?#:") && strings.IndexFunc(name, unicode.IsControl) < 0
}
