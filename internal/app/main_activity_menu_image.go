package app

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"time"
)

type activityMenuImage struct {
	url    *url.URL
	cancel context.CancelFunc
}

func (s *AppService) SaveMainActivityMenuImage(ctx context.Context, id, requestID, document string) (bool, error) {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return false, err
	}
	app := s.c.app.Load()
	if app == nil {
		return false, errNoApp
	}
	return h.saveMenuImage(ctx, requestID, h.session.HTTP().FetchPublic, func(name string) (string, error) {
		return saveDialog(app, name, "Save image")
	})
}

func (h *mainActivityHost) saveMenuImage(ctx context.Context, id string, fetch func(context.Context, *url.URL) (*http.Response, error), prompt func(string) (string, error)) (bool, error) {
	h.layoutMu.Lock()
	d := h.pending
	if d == nil || d.id != id || d.answered || d.mounted.IsZero() || d.asset == nil || d.asset.cancel != nil ||
		ctx.Err() != nil || !h.lease.valid() {
		h.layoutMu.Unlock()
		return false, errors.New("activity image menu expired")
	}
	call, cancel := context.WithCancel(ctx)
	d.asset.cancel = cancel
	h.layoutMu.Unlock()
	defer cancel()
	stop := context.AfterFunc(h.ctx, cancel)
	defer stop()
	check := func() error {
		h.layoutMu.Lock()
		defer h.layoutMu.Unlock()
		if call.Err() != nil || h.pending != d || d.answered || !h.lease.valid() {
			return context.Canceled
		}
		return nil
	}
	request, done := context.WithTimeout(call, 30*time.Second)
	file, err := downloadActivityMoment(request, d.asset.url, fetch)
	done()
	if err != nil {
		return false, err
	}
	if err := check(); err != nil {
		return false, err
	}
	dst, err := prompt(file.Filename)
	if err != nil || dst == "" {
		return false, err
	}
	ext := strings.ToLower(filepath.Ext(dst))
	if ext != filepath.Ext(file.Filename) && !(ext == ".jpg" && file.ContentType == "image/jpeg") {
		return false, errors.New("image file extension does not match the image format")
	}
	if err := writeDownload(call, dst, int64(len(file.Data)), io.NopCloser(bytes.NewReader(file.Data)), check); err != nil {
		return false, err
	}
	return true, nil
}
