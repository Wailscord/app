package app

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
	"unicode"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *DiscordService) SaveAttachment(ctx context.Context, accountID, channelID, messageID, attachmentID snowflake.ID) (bool, error) {
	if accountID == 0 || channelID == 0 || messageID == 0 || attachmentID == 0 {
		return false, errors.New("invalid attachment identifiers")
	}
	app := s.c.app.Load()
	if app == nil {
		return false, errors.New("save dialog unavailable")
	}
	prompt := func(name string) (string, error) {
		return saveDialog(app, name, "Save attachment")
	}
	return s.c.sess.WithAttachment(ctx, accountID, channelID, messageID, attachmentID, func(ctx context.Context, a types.Attachment, check func() error) (bool, error) {
		return saveAttachment(ctx, a, check, prompt, s.c.sess.HTTP().FetchPublic)
	})
}

func attachmentFilename(name string) string {
	name = path.Base(strings.ReplaceAll(name, `\`, "/"))
	name = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || strings.ContainsRune(`<>:"|?*`, r) {
			return '_'
		}
		return r
	}, name)
	name = strings.TrimFunc(name, func(r rune) bool { return r == '.' || unicode.IsSpace(r) })
	if !filepath.IsLocal(name) || len(name) > 255 {
		return "attachment"
	}
	return name
}

func attachmentURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Fragment != "" ||
		(u.Host != "cdn.discordapp.com" && u.Host != "media.discordapp.net") {
		return nil, errors.New("invalid Discord attachment URL")
	}
	p := u.EscapedPath()
	if !(strings.HasPrefix(p, "/attachments/") || strings.HasPrefix(p, "/ephemeral-attachments/")) ||
		strings.Count(p, "/") != strings.Count(u.Path, "/") || path.Clean(u.Path) != u.Path ||
		strings.ContainsAny(u.Path, "\\\x00\r\n") {
		return nil, errors.New("invalid Discord attachment path")
	}
	return u, nil
}

func saveAttachment(ctx context.Context, a types.Attachment, check func() error, prompt func(string) (string, error), fetch func(context.Context, *url.URL) (*http.Response, error)) (bool, error) {
	u, err := attachmentURL(a.URL)
	if err != nil {
		return false, err
	}
	size := int64(a.Size)
	if size < 0 || size == math.MaxInt64 {
		return false, errors.New("invalid attachment size")
	}
	dst, err := prompt(attachmentFilename(a.Filename))
	if err != nil || dst == "" {
		return false, err
	}
	if err := check(); err != nil {
		return false, err
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Minute)
	defer cancel()
	resp, err := fetch(ctx, u)
	if err != nil {
		return false, errors.New("could not download attachment")
	}
	if err := writeAttachment(ctx, dst, size, resp, check); err != nil {
		return false, err
	}
	return true, nil
}

func writeAttachment(ctx context.Context, dst string, size int64, resp *http.Response, check func() error) error {
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return fmt.Errorf("attachment download returned HTTP %d", resp.StatusCode)
	}
	if resp.ContentLength >= 0 && resp.ContentLength != size || resp.Header.Get("Content-Range") != "" {
		resp.Body.Close()
		return errors.New("attachment size mismatch")
	}
	return writeDownload(ctx, dst, size, resp.Body, check)
}

func saveFile(ctx context.Context, data []byte, extension string, check func() error, prompt func() (string, error)) (bool, error) {
	dst, err := prompt()
	if err != nil || dst == "" {
		return false, err
	}
	if !strings.EqualFold(filepath.Ext(dst), extension) {
		return false, fmt.Errorf("the file name must end in %s", extension)
	}
	if err := writeDownload(ctx, dst, int64(len(data)), io.NopCloser(bytes.NewReader(data)), check); err != nil {
		return false, err
	}
	return true, nil
}

func writeDownload(ctx context.Context, dst string, size int64, body io.ReadCloser, check func() error) (err error) {
	defer func() { err = finishDownload(dst, err) }()
	if err := check(); err != nil {
		body.Close()
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(dst), ".wailscord-*")
	if err != nil {
		body.Close()
		return err
	}
	defer os.Remove(tmp.Name())
	n, copyErr := io.Copy(tmp, io.LimitReader(body, size+1))
	bodyErr := body.Close()
	if copyErr != nil || bodyErr != nil || n != size {
		tmp.Close()
		return errors.New("download incomplete")
	}
	if err := errors.Join(quarantineAttachment(tmp), tmp.Close()); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := check(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), dst)
}
