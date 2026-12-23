package rest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"errors"
	"fmt"
	"maps"
	"math/rand/v2"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/retry"
)

type Doer interface {
	Do(context.Context, *httpx.Request) (*httpx.Response, error)
}

const TraceTopic = "discord.request"

type Trace struct {
	Method   string        `json:"method"`
	Route    string        `json:"route"`
	Status   int           `json:"status"`
	Duration time.Duration `json:"duration"`
	Error    string        `json:"error,omitempty"`
}

type Client struct {
	d      Doer
	header http.Header
	bus    *bus.Bus
	nonces *NonceGenerator
}

func New(d Doer) *Client {
	return &Client{d: d, nonces: &NonceGenerator{}}
}

func (c *Client) SetBus(b *bus.Bus) { c.bus = b }

func (c *Client) Nonce() string { return c.nonces.NextString() }

func (c *Client) WithHeader(key, value string) *Client {
	cp := *c
	cp.header = c.header.Clone()
	if cp.header == nil {
		cp.header = http.Header{}
	}
	cp.header.Set(key, value)
	return &cp
}

type Captcha struct {
	Key       string `json:"key"`
	RqToken   string `json:"rqtoken,omitempty"`
	SessionID string `json:"sessionId,omitempty"`
}

func (c *Client) WithCaptcha(s Captcha) *Client {
	cp := c.WithHeader("X-Captcha-Key", s.Key)
	if s.RqToken != "" {
		cp.header.Set("X-Captcha-Rqtoken", s.RqToken)
	}
	if s.SessionID != "" {
		cp.header.Set("X-Captcha-Session-Id", s.SessionID)
	}
	return cp
}

func (c *Client) WithMFA(token string) *Client {
	return c.WithHeader("X-Discord-MFA-Authorization", token)
}

type ContextProperties json.RawMessage

func Location(name string) ContextProperties {
	b, _ := jsonv2.Marshal(struct {
		Location string `json:"location"`
	}{name})
	return b
}

type IndexingError struct {
	RetryAfter time.Duration
	Body       json.RawMessage
}

func (e *IndexingError) Error() string {
	return fmt.Sprintf("discord is indexing, retry after %s", e.RetryAfter)
}

var ErrNoFetcher = errors.New("rest: doer has no Fetch method")

var retryStatuses = []int{502, 504, 507, 598, 599, 522, 523, 524}

type call struct {
	method      string
	path        string
	query       Query
	body        any
	rawBody     []byte
	contentType string
	noAuth      bool
	omitTrace   bool
	retries     int
	attempts    int
	timeout     time.Duration
	context     ContextProperties
	reason      string
	header      http.Header
}

func (c *Client) Do(ctx context.Context, method, path string, query url.Values, body json.RawMessage) (json.RawMessage, error) {
	raw, _, err := c.DoWithStatus(ctx, method, path, query, body)
	return raw, err
}

func (c *Client) DoWithStatus(ctx context.Context, method, path string, query url.Values, body json.RawMessage) (json.RawMessage, int, error) {
	if err := mediaUploadGuard(method, path); err != nil {
		return nil, 0, err
	}
	cl := call{method: method, path: path}
	if method == http.MethodPost {
		switch {
		case path == "/users/@me/connections/steam/friend-matches":
			cl.timeout = 20 * time.Second
		case strings.HasPrefix(path, "/guilds/") && strings.HasSuffix(path, "/intelligence/search"):
			cl.timeout = 30 * time.Second
		}
	}
	for _, k := range slices.Sorted(maps.Keys(query)) {
		for _, v := range query[k] {
			cl.query.Add(k, v)
		}
	}
	if body != nil {
		cl.body = body
	}
	resp, err := c.send(ctx, cl)
	if err != nil {
		return nil, 0, err
	}
	if resp.Status == http.StatusAccepted && strings.HasSuffix(strings.TrimSuffix(path, "/tabs"), "/messages/search") {
		return nil, resp.Status, indexingError(resp.Header, resp.Body)
	}
	return resp.Body, resp.Status, nil
}

func (c *Client) raw(ctx context.Context, cl call) (json.RawMessage, error) {
	resp, err := c.send(ctx, cl)
	if err != nil {
		return nil, err
	}
	return json.RawMessage(resp.Body), nil
}

func (c *Client) send(ctx context.Context, cl call) (*httpx.Response, error) {
	body, contentType := cl.rawBody, cl.contentType
	if cl.body != nil {
		var err error
		if body, err = marshal(cl.body); err != nil {
			return nil, fmt.Errorf("encode %s %s: %w", cl.method, cl.path, err)
		}
		contentType = "application/json"
	}
	header := c.header.Clone()
	if header == nil {
		header = http.Header{}
	}
	for k, vs := range cl.header {
		header[k] = slices.Clone(vs)
	}
	if cl.reason != "" {
		header.Set("X-Audit-Log-Reason", encodeURIComponent(cl.reason))
	}
	if len(cl.context) > 0 {
		header.Set("X-Context-Properties", base64.StdEncoding.EncodeToString(cl.context))
	}
	path := withQuery(cl.path, cl.query)
	for attempt := 1; ; attempt++ {
		resp, err := c.sendRetrying(ctx, cl, path, header, body, contentType)
		if err == nil || attempt >= cl.attempts || ctx.Err() != nil {
			return resp, err
		}
		if err := sleep(ctx, time.Duration(attempt)*2*time.Second); err != nil {
			return nil, err
		}
	}
}

func (c *Client) sendRetrying(ctx context.Context, cl call, path string, header http.Header, body []byte, contentType string) (*httpx.Response, error) {
	bo := retry.NewBackoff(500*time.Millisecond, 5*time.Second, rand.Float64)
	for failed := 0; ; failed++ {
		h := header.Clone()
		if failed > 0 {
			h.Set("X-Failed-Requests", strconv.Itoa(failed))
		}
		req := &httpx.Request{Method: cl.method, Path: path, Header: h, NoAuth: cl.noAuth}
		if body != nil {
			req.Body = bytes.NewReader(body)
			req.ContentType = contentType
		}
		resp, err := c.attempt(ctx, cl, req)
		if err == nil || failed >= cl.retries || !retryable(ctx, err) {
			return resp, err
		}
		if err := sleep(ctx, bo.Fail()); err != nil {
			return nil, err
		}
	}
}

func sleep(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return context.Cause(ctx)
	case <-t.C:
		return nil
	}
}

func IsPrivateUserRoute(route string) bool {
	if !strings.Contains(route, "summaries") && !strings.Contains(route, "conversations") &&
		!strings.Contains(route, "connections") && !strings.Contains(route, "friend-suggestions") &&
		!strings.Contains(route, "intelligence") && !strings.Contains(route, "%") {
		return false
	}
	route, _, _ = strings.Cut(route, "?")
	route, _, _ = strings.Cut(route, "#")
	decoded, err := url.PathUnescape(route)
	if err != nil {
		return true
	}
	clean := path.Clean("/" + strings.ReplaceAll(decoded, `\`, "/"))
	for _, root := range []string{"/friend-suggestions", "/connections", "/users/@me/connections"} {
		if clean == root || strings.HasPrefix(clean, root+"/") {
			return true
		}
	}
	if _, guild, ok := strings.Cut(clean, "/guilds/"); ok {
		_, resource, _ := strings.Cut(guild, "/")
		if resource == "intelligence/search" || strings.HasPrefix(resource, "intelligence/search/") {
			return true
		}
	}
	_, channel, _ := strings.Cut(clean, "/channels/")
	_, resource, _ := strings.Cut(channel, "/")
	name, _, _ := strings.Cut(resource, "/")
	return name == "summaries" || name == "conversations"
}

func privateRequest(cl call) bool {
	switch cl.path {
	case "/auth/verify/view-backup-codes-challenge", "/mfa/finish", "/applications", "/teams",
		"/auth/register", "/auth/forgot", "/auth/reset", "/auth/authorize-ip", "/phone-verifications/verify", "/phone-verifications/resend":
		return true
	case "/users/@me":
		return cl.method != http.MethodGet
	}
	return strings.HasPrefix(cl.path, "/unique-username/") || strings.HasSuffix(cl.path, "/payment-payout-groups") || strings.HasSuffix(cl.path, "/transfer") ||
		strings.HasPrefix(cl.path, "/guilds/") && (strings.HasSuffix(cl.path, "/applications") || strings.Contains(cl.path, "/creator-monetization/") || strings.Contains(cl.path, "/products/")) ||
		cl.method == http.MethodPut && strings.HasPrefix(cl.path, "/users/@me/relationships/") ||
		(strings.HasPrefix(cl.path, "/integrations/") && strings.HasSuffix(cl.path, "/join")) ||
		(strings.HasPrefix(cl.path, "/applications/") && strings.HasSuffix(cl.path, "/proxy-tickets")) || httpx.IsPremiumGroupRoute(cl.path) ||
		httpx.IsReferralRoute(cl.path) || httpx.IsSafetyRoute(cl.path) || IsPrivateUserRoute(cl.path) ||
		cl.method == http.MethodPost && (cl.path == "/users/@me/billing/subscriptions" || cl.path == "/users/@me/billing/subscriptions/preview") ||
		(strings.HasPrefix(cl.path, "/users/") && strings.Contains(cl.path, "/sessions/") && strings.Contains(cl.path, "/activities/")) ||
		strings.HasPrefix(cl.path, "/users/@me/mfa/") || strings.HasPrefix(cl.path, "/auth/mfa/") ||
		strings.HasPrefix(cl.path, "/billing/gift-card/") || strings.HasPrefix(cl.path, "/invites/") ||
		strings.Contains(cl.path, "/entitlements/gift-codes") || strings.Contains(cl.path, "/outbound-promotions/")
}

func (c *Client) attempt(ctx context.Context, cl call, req *httpx.Request) (*httpx.Response, error) {
	if cl.timeout > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, cl.timeout)
		defer cancel()
	}
	start := time.Now()
	resp, err := c.d.Do(ctx, req)
	if c.bus != nil && !cl.omitTrace && !privateRequest(cl) {
		tr := Trace{Method: req.Method, Route: traceRoute(req.Path), Duration: time.Since(start)}
		switch {
		case resp != nil:
			tr.Status = resp.Status
		case err != nil:
			if ae, ok := errors.AsType[*httpx.APIError](err); ok {
				tr.Status = ae.Status
			}
		}
		if err != nil {
			tr.Error = err.Error()
		}
		c.bus.Publish(TraceTopic, tr)
	}
	return resp, err
}

func retryable(ctx context.Context, err error) bool {
	if ctx.Err() != nil || errors.Is(err, context.Canceled) {
		return false
	}
	if ae, ok := errors.AsType[*httpx.APIError](err); ok {
		return slices.Contains(retryStatuses, ae.Status)
	}
	_, indexing := errors.AsType[*IndexingError](err)
	return !indexing
}

var digits = regexp.MustCompile(`\d+`)

func traceRoute(path string) string {
	path, _, _ = strings.Cut(path, "?")
	return digits.ReplaceAllString(path, "xxx")
}

func marshal(v any) ([]byte, error) {
	if raw, ok := v.(json.RawMessage); ok {
		return raw, nil
	}
	return jsonv2.Marshal(v)
}

func decodeField(body []byte, field string) (string, error) {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(body, &m); err != nil {
		return "", err
	}
	var s string
	if raw, ok := m[field]; ok {
		if err := json.Unmarshal(raw, &s); err != nil {
			return "", err
		}
	}
	return s, nil
}

func idStrings[T fmt.Stringer](in []T) []string {
	out := make([]string, len(in))
	for i, v := range in {
		out[i] = v.String()
	}
	return out
}
