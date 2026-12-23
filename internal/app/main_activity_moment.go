package app

import (
	"context"
	"encoding/base64"
	"encoding/json/v2"
	"errors"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"unicode"

	"github.com/Wailscord/app/internal/discord/rest"
	_ "golang.org/x/image/webp"
)

func activityMomentURL(cmd mainActivityCommand) *url.URL {
	var args map[string]string
	if cmd.Event != "" || json.Unmarshal(cmd.Args, &args) != nil || len(args) != 1 {
		return nil
	}
	return activityMediaURL(args["mediaUrl"])
}

func activityMediaURL(raw string) *url.URL {
	if !validDialogText(raw, 1024, false) {
		return nil
	}
	u := activityImageURL(raw)
	if u == nil || path.Clean(u.Path) != u.Path || strings.ContainsAny(u.Path, "\\%?#") ||
		strings.Count(u.EscapedPath(), "/") != strings.Count(u.Path, "/") || strings.IndexFunc(u.Path, unicode.IsControl) >= 0 {
		return nil
	}
	if _, err := url.ParseQuery(u.RawQuery); err != nil {
		return nil
	}
	return u
}

var momentEscape = strings.NewReplacer("*", `\*`, "_", `\_`, "|", `\|`, "~", `\~`)

func activityMomentCaption(name string) string {
	return "Shared from **" + momentEscape.Replace(activityShareEscape.Replace(name)) + "**"
}

func (s *AppService) PreviewMainActivityMoment(ctx context.Context, id, requestID, document string) (string, error) {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return "", err
	}
	return h.previewMoment(ctx, requestID, h.session.HTTP().FetchPublic)
}

func (h *mainActivityHost) previewMoment(ctx context.Context, requestID string, fetch func(context.Context, *url.URL) (*http.Response, error)) (string, error) {
	share, call, finish, err := h.startShare(ctx, requestID, true)
	if err != nil {
		return "", err
	}
	defer finish()
	file, err := downloadActivityMoment(call, share.moment, fetch)
	if err != nil {
		return "", err
	}
	if call.Err() != nil || ctx.Err() != nil || !h.lease.valid() {
		return "", context.Canceled
	}
	preview := activityMomentPreview(file)
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	if call.Err() != nil || ctx.Err() != nil || !h.lease.valid() {
		return "", context.Canceled
	}
	share.files = []rest.MultipartFile{file}
	return preview, nil
}

func downloadActivityMoment(ctx context.Context, u *url.URL, fetch func(context.Context, *url.URL) (*http.Response, error)) (rest.MultipartFile, error) {
	resp, err := fetch(ctx, u)
	if err != nil {
		return rest.MultipartFile{}, errors.New("could not download activity moment")
	}
	return readActivityMoment(resp)
}

func activityMomentPreview(file rest.MultipartFile) string {
	var preview strings.Builder
	preview.Grow(len("data:;base64,") + len(file.ContentType) + base64.StdEncoding.EncodedLen(len(file.Data)))
	preview.WriteString("data:")
	preview.WriteString(file.ContentType)
	preview.WriteString(";base64,")
	enc := base64.NewEncoder(base64.StdEncoding, &preview)
	_, _ = enc.Write(file.Data)
	_ = enc.Close()
	return preview.String()
}

func readActivityMoment(resp *http.Response) (rest.MultipartFile, error) {
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK || resp.ContentLength > activityImageLimit || resp.Header.Get("Content-Range") != "" {
		return rest.MultipartFile{}, errors.New("activity moment unavailable")
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, activityImageLimit+1))
	if err != nil || len(data) > activityImageLimit || resp.ContentLength >= 0 && resp.ContentLength != int64(len(data)) {
		return rest.MultipartFile{}, errors.New("could not read activity moment")
	}
	return validateActivityImage(rest.MultipartFile{ContentType: http.DetectContentType(data), Data: data})
}
