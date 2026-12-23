package session

import (
	"context"
	"errors"
	"io"
	"math/rand/v2"
	"net/http"
	"path/filepath"
	"strconv"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/games"
	"github.com/Wailscord/app/internal/storage"
)

type detectableFetcher func(context.Context, string, string, http.Header, io.Reader) (*http.Response, error)

const (
	detectableGames    = "https://cdn.discordapp.com/detectables/games-v1.json"
	detectableNonGames = "https://cdn.discordapp.com/detectables/non-games-v1.json"
	detectableBlocks   = "/games/detectable/exclusions"
)

func (c *startupCandidates) runDetectables() {
	c.goRun(func() { c.fetchDetectable(detectableGames) })
	c.goRun(func() { c.fetchDetectable(detectableBlocks) })
	c.goRun(func() {
		interval := 24*time.Hour + time.Duration(rand.Float64()*float64(time.Hour))
		tick := time.NewTicker(interval)
		defer tick.Stop()
		c.goRun(func() { c.fetchDetectable(detectableNonGames) })
		for {
			select {
			case <-c.ctx.Done():
				return
			case <-tick.C:
				c.goRun(func() { c.fetchDetectable(detectableNonGames) })
			}
		}
	})
	interval := 24*time.Hour + time.Duration(rand.Float64()*float64(time.Hour))
	for sleepCtx(c.ctx, interval) {
		c.goRun(func() { c.fetchDetectable(detectableGames) })
		c.goRun(func() { c.fetchDetectable(detectableBlocks) })
	}
}

func (c *startupCandidates) fetchDetectable(path string) {
	if !c.begin(path, 24*time.Hour-time.Nanosecond) {
		return
	}
	var p startupState
	if err := c.file.Load(&p); err != nil {
		c.s.log.Warn("load detectable etag", "err", err)
	}
	etag := p.DetectableETags[path]
	read := discardBody
	var catalog games.Catalog
	var unreadable error
	catalogFile := storage.NewFile(filepath.Join(c.s.opts.DataDir, "games", "detectable.json"))
	if path == detectableGames {
		if err := catalogFile.Load(&catalog); err != nil || catalog == nil {
			etag = ""
		}
		read = func(r io.Reader) error {
			if catalog, unreadable = games.ReadCatalog(r); unreadable != nil {
				return discardBody(r)
			}
			return nil
		}
	}
	header := http.Header{"If-None-Match": {etag}}
	var received string
	var err error
	if path == detectableBlocks {
		var response *httpx.Response
		response, err = c.do(c.ctx, &httpx.Request{Method: http.MethodGet, Path: path, Header: header})
		if response != nil {
			received = response.Header.Get("Etag")
		}
	} else {
		received, err = c.fetchExternal(path, header, 1, read)
	}
	if apiErr, ok := errors.AsType[*httpx.APIError](err); ok && apiErr.Status == http.StatusNotModified {
		err = nil
		received = etag
	}
	if path == detectableGames {
		c.useCatalog(catalog)
	}
	c.end(path, err == nil)
	if err != nil {
		if c.ctx.Err() == nil {
			c.s.log.Debug("detectable database", "path", path, "err", err)
		}
		return
	}
	if received == "" {
		return
	}
	if path == detectableGames && received != etag {
		err := unreadable
		if err == nil {
			err = catalogFile.Save(catalog)
		}
		if err != nil {
			c.s.log.Warn("save game list", "err", err)
			return
		}
	}
	c.s.updateStartupState(c.file, func(p *startupState) {
		if p.DetectableETags == nil {
			p.DetectableETags = make(map[string]string)
		}
		p.DetectableETags[path] = received
	})
}

func (c *startupCandidates) useCatalog(catalog games.Catalog) {
	c.s.mu.Lock()
	library := c.s.games
	c.s.mu.Unlock()
	if library != nil && catalog != nil && c.ctx.Err() == nil {
		library.SetCatalog(catalog)
	}
}

func discardBody(r io.Reader) error {
	_, err := io.Copy(io.Discard, r)
	return err
}

func (c *startupCandidates) fetchExternal(path string, header http.Header, retries int, read func(io.Reader) error) (string, error) {
	for failed := 0; ; failed++ {
		h := header.Clone()
		if failed > 0 {
			h.Set("X-Failed-Requests", strconv.Itoa(failed))
		}
		etag, err := readExternal(c.ctx, c.fetch, path, h, read)
		if err == nil {
			return etag, nil
		}
		if failed >= retries || !startupRetryable(c.ctx, err) {
			return "", err
		}
		delay := time.Duration(float64(500*time.Millisecond) * (1 + 2*rand.Float64()))
		if !sleepCtx(c.ctx, delay) {
			return "", context.Cause(c.ctx)
		}
	}
}

func readExternal(ctx context.Context, fetch detectableFetcher, path string, header http.Header, read func(io.Reader) error) (string, error) {
	response, err := fetch(ctx, http.MethodGet, path, header, nil)
	if response == nil {
		return "", err
	}
	ok := response.StatusCode >= 200 && response.StatusCode < 300
	if !ok || err != nil {
		read = discardBody
	}
	readErr := read(response.Body)
	closeErr := response.Body.Close()
	if err != nil {
		return "", err
	}
	if err := errors.Join(readErr, closeErr); err != nil {
		return "", err
	}
	if !ok {
		return "", &httpx.APIError{Status: response.StatusCode}
	}
	return response.Header.Get("Etag"), nil
}

func startupRetryable(ctx context.Context, err error) bool {
	if ctx.Err() != nil || errors.Is(err, context.Canceled) {
		return false
	}
	if apiErr, ok := errors.AsType[*httpx.APIError](err); ok {
		switch apiErr.Status {
		case 502, 504, 507, 598, 599, 522, 523, 524:
			return true
		default:
			return false
		}
	}
	return true
}
