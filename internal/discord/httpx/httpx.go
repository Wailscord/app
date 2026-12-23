package httpx

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	stdhttp "net/http"
	"net/url"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	http "github.com/bogdanfinn/fhttp"
	"github.com/bogdanfinn/fhttp/http2"
	tls "github.com/bogdanfinn/utls"

	"github.com/Wailscord/app/internal/discord/identity"
)

const DefaultAPIBase = "https://discord.com/api/v9"

type Options struct {
	DataDir            string
	APIBase            string
	Dial               func(ctx context.Context, network, addr string) (net.Conn, error)
	InsecureSkipVerify bool
	Now                func() time.Time
}

type Client struct {
	id      *identity.Identity
	apiBase *url.URL
	dialer  *tlsDialer
	h2      *http2.Transport
	h1      *http.Transport
	plain   *stdhttp.Client
	jar     *cookieJar
	limiter *limiter

	mu      sync.RWMutex
	token   string
	tc      string
	h1Hosts map[string]bool
}

type Request struct {
	Method      string
	Path        string
	Query       url.Values
	JSON        any
	Body        io.Reader
	ContentType string
	Header      stdhttp.Header
	NoAuth      bool
}

type Response struct {
	Status int
	Header stdhttp.Header
	Body   []byte
}

func (r *Response) Decode(v any) error {
	if err := json.Unmarshal(r.Body, v); err != nil {
		return fmt.Errorf("httpx: decode response: %w", err)
	}
	return nil
}

var errHTTP11 = errors.New("httpx: server negotiated http/1.1")

func New(id *identity.Identity, o Options) (*Client, error) {
	if id == nil {
		return nil, errors.New("httpx: nil identity")
	}
	now := o.Now
	if now == nil {
		now = time.Now
	}
	base := o.APIBase
	if base == "" {
		base = DefaultAPIBase
	}
	apiBase, err := url.Parse(strings.TrimSuffix(base, "/"))
	if err != nil {
		return nil, fmt.Errorf("httpx: api base: %w", err)
	}
	jarPath := ""
	if o.DataDir != "" {
		jarPath = filepath.Join(o.DataDir, "cookies.json")
	}
	jar, err := newCookieJar(jarPath, now)
	if err != nil {
		return nil, err
	}
	c := &Client{
		id:      id,
		apiBase: apiBase,
		dialer:  newTLSDialer(o.Dial, &tls.Config{InsecureSkipVerify: o.InsecureSkipVerify}),
		jar:     jar,
		limiter: newLimiter(now),
		h1Hosts: make(map[string]bool),
	}
	c.h2 = &http2.Transport{
		DialTLS: c.dialH2,
		Settings: map[http2.SettingID]uint32{
			http2.SettingHeaderTableSize:   65536,
			http2.SettingEnablePush:        0,
			http2.SettingInitialWindowSize: 6291456,
			http2.SettingMaxHeaderListSize: 262144,
		},
		SettingsOrder: []http2.SettingID{
			http2.SettingHeaderTableSize,
			http2.SettingEnablePush,
			http2.SettingInitialWindowSize,
			http2.SettingMaxHeaderListSize,
		},
		ConnectionFlow:     15663105,
		HeaderTableSize:    65536,
		InitialWindowSize:  6291456,
		PseudoHeaderOrder:  []string{":method", ":authority", ":scheme", ":path"},
		HeaderPriority:     &http2.PriorityParam{Exclusive: true, Weight: 219},
		DisableCompression: true,
		IdleConnTimeout:    5 * time.Minute,
	}
	c.h1 = &http.Transport{
		DialTLSContext: func(ctx context.Context, _, addr string) (net.Conn, error) {
			return c.dialer.dialTLS(ctx, addr, false)
		},
		DisableCompression: true,
		IdleConnTimeout:    90 * time.Second,
	}
	plain := stdhttp.DefaultTransport.(*stdhttp.Transport).Clone()
	if o.Dial != nil {
		plain.DialContext = o.Dial
	}
	if o.InsecureSkipVerify {
		plain.TLSClientConfig.InsecureSkipVerify = true //nolint:gosec // test-only option
	}
	c.plain = &stdhttp.Client{Transport: plain, CheckRedirect: func(*stdhttp.Request, []*stdhttp.Request) error {
		return stdhttp.ErrUseLastResponse
	}}
	return c, nil
}

func (c *Client) Identity() *identity.Identity { return c.id }

func (c *Client) SetToken(token string) {
	c.mu.Lock()
	c.token = token
	c.mu.Unlock()
	c.id.SetAuthToken(token)
}

func (c *Client) SetDiscordTC(v string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.tc = v
}

func (c *Client) dialH2(_, addr string, _ *tls.Config) (net.Conn, error) {
	uc, err := c.dialer.dialTLS(context.Background(), addr, false)
	if err != nil {
		return nil, err
	}
	if uc.ConnectionState().NegotiatedProtocol != http2.NextProtoTLS {
		uc.Close()
		host, _, _ := net.SplitHostPort(addr)
		c.mu.Lock()
		c.h1Hosts[host] = true
		c.mu.Unlock()
		return nil, errHTTP11
	}
	return newPriorityConn(uc), nil
}

func (c *Client) roundTrip(req *http.Request) (*http.Response, error) {
	c.mu.RLock()
	h1 := c.h1Hosts[req.URL.Hostname()]
	c.mu.RUnlock()
	if !h1 {
		resp, err := c.h2.RoundTrip(req)
		if err == nil || !errors.Is(err, errHTTP11) {
			return resp, err
		}
	}
	return c.h1.RoundTrip(req)
}

func (c *Client) sendRaw(ctx context.Context, method string, u *url.URL, fields []field, body io.Reader) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, method, u.String(), body)
	if err != nil {
		return nil, fmt.Errorf("httpx: build request: %w", err)
	}
	if stream, ok := body.(*io.LimitedReader); ok {
		req.ContentLength = stream.N
	}
	order := make([]string, 0, len(fields)+1)
	order = append(order, "content-length")
	for _, f := range fields {
		req.Header[f.name] = append(req.Header[f.name], f.value)
		if !slices.Contains(order, f.name) {
			order = append(order, f.name)
		}
	}
	req.Header[http.HeaderOrderKey] = order
	req.Header[http.PHeaderOrderKey] = []string{":method", ":authority", ":scheme", ":path"}
	return c.roundTrip(req)
}

func (c *Client) send(ctx context.Context, method string, u *url.URL, fields []field, body io.Reader, cctx cookieContext) (*http.Response, error) {
	resp, err := c.sendRaw(ctx, method, u, fields, body)
	if err != nil {
		return nil, fmt.Errorf("httpx: %s %s: %w", method, redactURL(u), err)
	}
	if err := c.jar.setCookies(u, resp.Header.Values("Set-Cookie"), cctx); err != nil {
		resp.Body.Close()
		return nil, err
	}
	if err := decodeBody(resp); err != nil {
		resp.Body.Close()
		return nil, err
	}
	return resp, nil
}

func redactURL(u *url.URL) string {
	return u.Scheme + "://" + u.Host + diagnosticPath(u.Path)
}

func IsPremiumGroupRoute(path string) bool {
	if strings.Contains(path, "/users/@me/premium-group/") {
		return true
	}
	_, rest, found := strings.Cut(path, "/users/@me/billing/subscriptions/")
	if !found {
		return false
	}
	_, action, _ := strings.Cut(rest, "/")
	action, _, _ = strings.Cut(action, "?")
	return action == "eligible-users" || action == "invites" || action == "members" || strings.HasPrefix(action, "members/")
}

func IsReferralRoute(path string) bool { return strings.Contains(path, "/referrals/") }

func IsSafetyRoute(path string) bool {
	path, _, _ = strings.Cut(path, "?")
	path, _, _ = strings.Cut(path, "#")
	if strings.Contains(path, "%") {
		decoded, err := url.PathUnescape(path)
		if err != nil {
			return true
		}
		path = decoded
	}
	return strings.Contains(path, "/family-center/") || strings.Contains(path, "/age-verification/") ||
		strings.Contains(path, "/safety-hub/") || strings.Contains(path, "/reporting/") ||
		strings.Contains(path, "/users/@me/parental-consent/") || strings.HasSuffix(strings.TrimSuffix(path, "/"), "/users/@me/linked-users")
}

func diagnosticPath(path string) string {
	path, _, _ = strings.Cut(path, "?")
	if IsSafetyRoute(path) {
		return "/[redacted]"
	}
	if IsReferralRoute(path) {
		return "/referrals/[redacted]"
	}
	if IsPremiumGroupRoute(path) {
		return "/users/@me/premium-group/[redacted]"
	}
	if prefix, _, found := strings.Cut(path, "/entitlements/gift-codes/"); found {
		return prefix + "/entitlements/gift-codes/[redacted]"
	}
	return path
}

func (c *Client) apiURL(r *Request) (*url.URL, error) {
	raw := c.apiBase.String() + r.Path
	if len(r.Query) > 0 {
		sep := "?"
		if strings.Contains(r.Path, "?") {
			sep = "&"
		}
		raw += sep + r.Query.Encode()
	}
	u, err := url.Parse(raw)
	if err != nil {
		if IsSafetyRoute(r.Path) {
			return nil, errors.New("httpx: invalid private request URL")
		}
		return nil, fmt.Errorf("httpx: request url: %w", err)
	}
	return u, nil
}

func (c *Client) Do(ctx context.Context, r *Request) (*Response, error) {
	method := strings.ToUpper(r.Method)
	if method == "" {
		method = "GET"
	}
	u, err := c.apiURL(r)
	if err != nil {
		return nil, err
	}
	body, contentType, err := requestBody(r)
	if err != nil {
		return nil, err
	}
	if err := c.limiter.wait(ctx, method, r.Path); err != nil {
		return nil, err
	}
	author := c.apiAuthorHeaders(r, contentType)
	fields := browserHeaders(c.id, headerSpec{
		kind: kindXHR, method: method, url: u, author: author,
		cookie: c.jar.header(u, contextFor(u)),
	})
	resp, err := c.send(ctx, method, u, fields, body, contextFor(u))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("httpx: read %s %s: %w", method, diagnosticPath(r.Path), err)
	}
	out := &Response{Status: resp.StatusCode, Header: stdhttp.Header(resp.Header), Body: data}
	var apiErr *APIError
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		apiErr = newAPIError(resp.StatusCode, out.Header, data)
	}
	c.limiter.update(method, r.Path, resp.StatusCode, out.Header, apiErr)
	if apiErr != nil {
		return out, apiErr
	}
	return out, nil
}

func requestBody(r *Request) (io.Reader, string, error) {
	switch {
	case r.JSON != nil:
		data, err := json.Marshal(r.JSON)
		if err != nil {
			return nil, "", fmt.Errorf("httpx: encode request: %w", err)
		}
		return bytes.NewReader(data), "application/json", nil
	case r.Body != nil:
		return r.Body, r.ContentType, nil
	default:
		return nil, "", nil
	}
}

var requestHeaderOrder = []string{
	"X-Captcha-Key", "X-Captcha-Rqtoken", "X-Captcha-Session-Id",
	"X-Audit-Log-Reason", "X-Context-Properties", "X-Failed-Requests",
}

func (c *Client) apiAuthorHeaders(r *Request, contentType string) []field {
	var out []field
	multipart := strings.HasPrefix(contentType, "multipart/form-data")
	if contentType != "" && !multipart {
		out = append(out, field{"Content-Type", contentType})
	}
	var extra []string
	for k := range r.Header {
		if !slices.ContainsFunc(requestHeaderOrder, func(s string) bool { return strings.EqualFold(s, k) }) {
			extra = append(extra, k)
		}
	}
	slices.Sort(extra)
	for _, k := range extra {
		out = append(out, field{k, r.Header.Get(k)})
	}
	for _, k := range requestHeaderOrder {
		if v := r.Header.Get(k); v != "" {
			out = append(out, field{k, v})
		}
	}
	c.mu.RLock()
	token, tc := c.token, c.tc
	c.mu.RUnlock()
	if token != "" && !r.NoAuth && r.Header.Get("Authorization") == "" {
		out = append(out, field{"Authorization", token})
	}
	out = append(out, field{"X-Super-Properties", c.id.SuperPropertiesBase64()})
	if fp := c.id.Fingerprint(); fp != "" {
		out = append(out, field{"X-Fingerprint", fp})
	}
	if inst := c.id.InstallationID(); inst != "" && r.Header.Get("X-Installation-ID") == "" {
		out = append(out, field{"X-Installation-ID", inst})
	}
	out = append(out,
		field{"Accept-Language", c.id.AcceptLanguage()},
		field{"X-Discord-Locale", c.id.Locale()},
		field{"X-Discord-Timezone", c.id.Timezone()},
		field{"X-Debug-Options", "bugReporterEnabled"},
	)
	if tc != "" {
		out = append(out, field{"X-Discord-TC", tc})
	}
	if multipart {
		out = append(out, field{"Content-Type", contentType})
	}
	return out
}
