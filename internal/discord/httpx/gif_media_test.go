package httpx

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type gifTransport struct{ t *testing.T }

func (tr gifTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if req.URL.String() != "https://static.klipy.com/media/cat.webm?size=small" || req.Header.Get("Range") != "bytes=2-4" {
		tr.t.Fatalf("unexpected public preview request: %s, range %q", req.URL, req.Header.Get("Range"))
	}
	for _, key := range []string{"Cookie", "Authorization", "X-Super-Properties", "Referer", "Origin"} {
		if req.Header.Get(key) != "" {
			tr.t.Errorf("forwarded %s", key)
		}
	}
	return &http.Response{StatusCode: 206, ContentLength: 3, Body: io.NopCloser(strings.NewReader("gif")), Header: http.Header{
		"Content-Range": {"bytes 2-4/10"}, "Content-Type": {"video/webm"}, "Set-Cookie": {"provider=1"},
	}}, nil
}

func TestMediaProviderIsolation(t *testing.T) {
	c := &Client{plain: &http.Client{Transport: gifTransport{t}}}
	r := httptest.NewRequest("GET", "/dmedia/static.klipy.com/media/cat.webm?size=small", nil)
	r.Header.Set("Cookie", "site=1")
	r.Header.Set("Authorization", "not-for-the-provider")
	r.Header.Set("Range", "bytes=2-4")
	w := httptest.NewRecorder()
	c.MediaHandler(t.TempDir()).ServeHTTP(w, r)
	if w.Code != 206 || w.Header().Get("Content-Range") != "bytes 2-4/10" || w.Body.String() != "gif" {
		t.Fatalf("preview range: %d %v %q", w.Code, w.Header(), w.Body.String())
	}
	if w.Header().Get("Set-Cookie") != "" || !strings.Contains(w.Header().Get("Content-Security-Policy"), "sandbox") {
		t.Fatalf("provider isolation: %v", w.Header())
	}
}
