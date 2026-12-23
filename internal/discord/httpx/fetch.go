package httpx

import (
	"context"
	"fmt"
	"io"
	stdhttp "net/http"
	"net/url"
	"slices"
	"strings"

	http "github.com/bogdanfinn/fhttp"
)

var browserControlled = []string{
	"accept", "accept-encoding", "cookie", "origin", "priority", "range", "referer",
	"sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform", "sec-fetch-dest", "sec-fetch-mode",
	"sec-fetch-site", "sec-fetch-storage-access", "sec-fetch-user", "upgrade-insecure-requests", "user-agent",
}

func kindFromHeader(h stdhttp.Header) requestKind {
	if strings.EqualFold(h.Get("Sec-Fetch-Mode"), "navigate") {
		return kindNavigate
	}
	switch strings.ToLower(h.Get("Sec-Fetch-Dest")) {
	case "document":
		return kindNavigate
	case "image":
		return kindImage
	case "font":
		return kindFont
	case "style":
		return kindStyle
	case "video":
		return kindVideo
	case "audio":
		return kindAudio
	}
	return kindXHR
}

func (c *Client) Fetch(ctx context.Context, method, rawURL string, header stdhttp.Header, body io.Reader) (*stdhttp.Response, error) {
	if method == "" {
		method = "GET"
	}
	u, err := url.Parse(rawURL)
	if err != nil {
		return nil, fmt.Errorf("httpx: fetch url: %w", err)
	}
	if ua := header.Get("User-Agent"); ua != "" && !strings.HasPrefix(ua, "Mozilla/") {
		return c.fetchPlain(ctx, method, u, header, body)
	}
	kind := kindFromHeader(header)
	var author, overrides []field
	for name, vals := range header {
		if len(vals) == 0 {
			continue
		}
		f := field{name, vals[0]}
		if slices.Contains(browserControlled, strings.ToLower(name)) {
			overrides = append(overrides, f)
		} else {
			author = append(author, f)
		}
	}
	slices.SortFunc(author, func(a, b field) int { return strings.Compare(a.name, b.name) })
	cctx := contextFor(u)
	if kind == kindNavigate {
		cctx = contextTopLevel
	}
	spec := headerSpec{
		kind: kind, method: method, url: u, author: author,
		cookie:      c.jar.header(u, cctx),
		rangeHeader: header.Get("Range"),
	}
	fields := browserHeaders(c.id, spec)
	for _, f := range override(fields, overrides) {
		if v := strings.ToLower(f.name); v != "range" && v != "cookie" {
			fields = slices.Insert(fields, len(fields)-1, field{v, f.value})
		}
	}
	resp, err := c.send(ctx, method, u, fields, body, cctx)
	if err != nil {
		return nil, err
	}
	return toStdResponse(ctx, method, u, resp), nil
}

func (c *Client) FetchPublic(ctx context.Context, u *url.URL) (*stdhttp.Response, error) {
	const method = stdhttp.MethodGet
	fields := browserHeaders(c.id, headerSpec{kind: kindXHR, method: method, url: u})
	resp, err := c.send(ctx, method, u, fields, nil, contextFor(u))
	if err != nil {
		return nil, err
	}
	return toStdResponse(ctx, method, u, resp), nil
}

func (c *Client) fetchPlain(ctx context.Context, method string, u *url.URL, header stdhttp.Header, body io.Reader) (*stdhttp.Response, error) {
	req, err := stdhttp.NewRequestWithContext(ctx, method, u.String(), body)
	if err != nil {
		return nil, fmt.Errorf("httpx: build request: %w", err)
	}
	req.Header = header.Clone()
	resp, err := c.plain.Do(req)
	if err != nil {
		return nil, fmt.Errorf("httpx: %s %s: %w", method, redactURL(u), err)
	}
	return resp, nil
}

func toStdResponse(ctx context.Context, method string, u *url.URL, r *http.Response) *stdhttp.Response {
	req, _ := stdhttp.NewRequestWithContext(ctx, method, u.String(), nil)
	return &stdhttp.Response{
		Status:        r.Status,
		StatusCode:    r.StatusCode,
		Proto:         r.Proto,
		ProtoMajor:    r.ProtoMajor,
		ProtoMinor:    r.ProtoMinor,
		Header:        stdhttp.Header(r.Header),
		Body:          r.Body,
		ContentLength: r.ContentLength,
		Uncompressed:  r.Uncompressed,
		Request:       req,
	}
}
