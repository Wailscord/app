package spotify

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"
)

const (
	apiRoot    = "https://api.spotify.com/v1"
	dealerRoot = "wss://dealer.spotify.com/"
	maxBody    = 4 << 20
)

type statusError int

func (e statusError) Error() string { return fmt.Sprintf("spotify: status %d", int(e)) }

type call struct {
	method, path string
	query        url.Values
	body         any
	authOnly     bool
}

func (p *Player) do(ctx context.Context, c call, out any) error {
	p.mu.Lock()
	token := p.token
	p.mu.Unlock()
	err := p.send(ctx, token, c, out)
	var status statusError
	if !errors.As(err, &status) || status != http.StatusUnauthorized && (status != http.StatusAccepted || c.authOnly) {
		return err
	}
	if status == http.StatusAccepted && !sleep(ctx, p.retry) {
		return ctx.Err()
	}
	if token, err = p.refresh(ctx); err != nil {
		return err
	}
	return p.send(ctx, token, c, out)
}

func (p *Player) refresh(ctx context.Context) (string, error) {
	token, err := p.cfg.Token(ctx)
	if err != nil {
		return "", err
	}
	p.mu.Lock()
	p.token = token
	p.mu.Unlock()
	return token, nil
}

func (p *Player) send(ctx context.Context, token string, c call, out any) error {
	var body io.Reader
	if c.body != nil {
		raw, err := json.Marshal(c.body)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	address := p.api + c.path
	if len(c.query) > 0 {
		address += "?" + c.query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, c.method, address, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := p.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusAccepted || res.StatusCode < 200 || res.StatusCode >= 300 {
		return statusError(res.StatusCode)
	}
	if out == nil || res.StatusCode == http.StatusNoContent {
		return nil
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxBody))
	if err != nil || len(bytes.TrimSpace(raw)) == 0 {
		return err
	}
	return json.Unmarshal(raw, out)
}

func sleep(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}
