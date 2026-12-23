//go:build !android

package httpx

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	stdhttp "net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	http "github.com/bogdanfinn/fhttp"
	"github.com/bogdanfinn/fhttp/http2"
	tls "github.com/bogdanfinn/utls"

	"github.com/Wailscord/app/internal/discord/identity"
)

type platform = chrome

type chrome struct {
	id     *identity.Identity
	dialer *tlsDialer
	h2     *http2.Transport
	h1     *http.Transport

	mu      sync.RWMutex
	h1Hosts map[string]bool
}

var errHTTP11 = errors.New("httpx: server negotiated http/1.1")

func newPlatform(id *identity.Identity, o Options) *platform {
	t := &chrome{
		id:      id,
		dialer:  newTLSDialer(o.Dial, &tls.Config{InsecureSkipVerify: o.InsecureSkipVerify}),
		h1Hosts: make(map[string]bool),
	}
	t.h2 = &http2.Transport{
		DialTLS: t.dialH2,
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
	t.h1 = &http.Transport{
		DialTLSContext: func(ctx context.Context, _, addr string) (net.Conn, error) {
			return t.dialer.dialTLS(ctx, addr, false)
		},
		DisableCompression: true,
		IdleConnTimeout:    90 * time.Second,
	}
	return t
}

func (t *chrome) plain(o Options) stdhttp.RoundTripper {
	plain := stdhttp.DefaultTransport.(*stdhttp.Transport).Clone()
	if o.Dial != nil {
		plain.DialContext = o.Dial
	}
	if o.InsecureSkipVerify {
		plain.TLSClientConfig.InsecureSkipVerify = true //nolint:gosec // test-only option
	}
	return plain
}

func (t *chrome) headers(s headerSpec) []field {
	fields := browserHeaders(t.id, s)
	for _, f := range override(fields, s.overrides) {
		if v := strings.ToLower(f.name); v != "range" && v != "cookie" {
			fields = slices.Insert(fields, len(fields)-1, field{v, f.value})
		}
	}
	return fields
}

func (t *chrome) dialH2(_, addr string, _ *tls.Config) (net.Conn, error) {
	uc, err := t.dialer.dialTLS(context.Background(), addr, false)
	if err != nil {
		return nil, err
	}
	if uc.ConnectionState().NegotiatedProtocol != http2.NextProtoTLS {
		uc.Close()
		host, _, _ := net.SplitHostPort(addr)
		t.mu.Lock()
		t.h1Hosts[host] = true
		t.mu.Unlock()
		return nil, errHTTP11
	}
	return newPriorityConn(uc), nil
}

func (t *chrome) roundTrip(ctx context.Context, method string, u *url.URL, fields []field, body io.Reader) (*stdhttp.Response, error) {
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
	resp, err := t.exchange(req)
	if err != nil {
		return nil, err
	}
	return toStdResponse(ctx, method, u, resp), nil
}

func (t *chrome) exchange(req *http.Request) (*http.Response, error) {
	t.mu.RLock()
	h1 := t.h1Hosts[req.URL.Hostname()]
	t.mu.RUnlock()
	if !h1 {
		resp, err := t.h2.RoundTrip(req)
		if err == nil || !errors.Is(err, errHTTP11) {
			return resp, err
		}
	}
	return t.h1.RoundTrip(req)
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
