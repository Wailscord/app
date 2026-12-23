package httpx

import (
	"context"
	"errors"
	"io"
	"net"
	"strings"
	"testing"

	http "github.com/bogdanfinn/fhttp"
)

type attachmentTransport struct{ t *testing.T }

func (tr attachmentTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if req.Method != "GET" || req.URL.Host != "cdn.discordapp.com" || req.URL.RawQuery != "hm=test" {
		tr.t.Fatal("unexpected attachment request")
	}
	for key := range req.Header {
		switch strings.ToLower(key) {
		case "authorization", "cookie", "x-super-properties", "x-fingerprint":
			tr.t.Errorf("sent %q to CDN", key)
		}
	}
	return &http.Response{StatusCode: 302, Header: http.Header{"Location": {"https://example.org/"}}, Body: io.NopCloser(strings.NewReader(""))}, nil
}

func TestAttachmentFetchPublic(t *testing.T) {
	c, err := New(testIdentity(t), Options{Dial: func(context.Context, string, string) (net.Conn, error) {
		return nil, errors.New("network disabled")
	}})
	if err != nil {
		t.Fatal(err)
	}
	c.token = "account"
	u := mustURL("https://cdn.discordapp.com/attachments/12/14/a.txt?hm=test")
	if err := c.jar.setCookies(u, []string{"cdn=private; SameSite=None; Secure; Path=/"}, contextCrossSite); err != nil {
		t.Fatal(err)
	}
	c.h1Hosts[u.Host] = true
	c.h1.RegisterProtocol("https", attachmentTransport{t})
	resp, err := c.FetchPublic(t.Context(), u)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 302 {
		t.Fatalf("redirect status = %d, want 302", resp.StatusCode)
	}
}
