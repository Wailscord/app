package httpx

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"sync/atomic"
	"unicode"
)

var errSignedUpload = errors.New("attachment upload failed")

func (c *Client) PutBoardClip(ctx context.Context, raw string, data []byte) error {
	return c.putSignedUpload(ctx, raw, "video/mp4", bytes.NewReader(data))
}

func (c *Client) PutActivityMoment(ctx context.Context, raw string, data []byte) error {
	return c.putSignedUpload(ctx, raw, "application/octet-stream", bytes.NewReader(data))
}

func (c *Client) PutSignedFile(ctx context.Context, raw string, data io.Reader, size int64) error {
	if size <= 0 || size > 1<<30 {
		return errSignedUpload
	}
	stream := &signedBody{reader: data}
	if err := c.putSignedUpload(ctx, raw, "application/octet-stream", io.LimitReader(stream, size)); err != nil {
		return err
	}
	if stream.sent.Load() != size {
		return errSignedUpload
	}
	return nil
}

type signedBody struct {
	reader io.Reader
	sent   atomic.Int64
}

func (b *signedBody) Read(p []byte) (int, error) {
	n, err := b.reader.Read(p)
	b.sent.Add(int64(n))
	return n, err
}

func (c *Client) putSignedUpload(ctx context.Context, raw, contentType string, data io.Reader) error {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || strings.Contains(raw, "#") || u.String() != raw ||
		(u.Host != "uploads.discordapp.net" && u.Host != "discord-attachments-uploads-prd.storage.googleapis.com") ||
		u.Path == "" || u.Path == "/" || path.Clean(u.Path) != u.Path || strings.ContainsAny(u.Path, "\\%?#") ||
		strings.Count(u.EscapedPath(), "/") != strings.Count(u.Path, "/") || strings.IndexFunc(u.Path, unicode.IsControl) >= 0 {
		return errSignedUpload
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	fields := c.transport.headers(headerSpec{kind: kindXHR, method: http.MethodPut, url: u, author: []field{{"Content-Type", contentType}}})
	resp, err := c.transport.roundTrip(ctx, http.MethodPut, u, fields, data)
	if err != nil {
		return errSignedUpload
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return errSignedUpload
	}
	return ctx.Err()
}
