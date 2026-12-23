package httpx

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"strings"
	"testing"

	http "github.com/bogdanfinn/fhttp"
)

type clipTransport func(*http.Request) (*http.Response, error)

func (f clipTransport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestBoardClipSignedPUT(t *testing.T) {
	c, err := New(testIdentity(t), Options{Dial: func(context.Context, string, string) (net.Conn, error) {
		t.Error("unexpected network access")
		return nil, errors.New("network disabled")
	}})
	if err != nil {
		t.Fatal(err)
	}
	const raw = "https://uploads.discordapp.net/clips/key%20frame.mp4?X-Goog-Signature=private%2f+%3D&part=z&part=a"
	u := mustURL(raw)
	c.token = "account"
	if err := c.jar.setCookies(u, []string{"private=account; SameSite=None; Secure; Path=/"}, contextCrossSite); err != nil {
		t.Fatal(err)
	}
	data := []byte{1, 2, 3, 4}
	calls, status := 0, 200
	contentType := "video/mp4"
	c.h1Hosts[u.Host] = true
	c.h1.RegisterProtocol("https", clipTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		if req.Method != "PUT" || req.URL.String() != raw || req.ContentLength != int64(len(data)) {
			t.Error("signed PUT URL, method or length changed")
		}
		if values := req.Header["content-type"]; len(values) != 1 || values[0] != contentType {
			t.Error("wrong upload content type")
		}
		for key := range req.Header {
			switch strings.ToLower(key) {
			case "authorization", "cookie", "x-super-properties", "x-fingerprint":
				t.Errorf("sent %q to upload host", key)
			}
		}
		if status == 204 {
			return &http.Response{StatusCode: status, Body: http.NoBody}, nil
		}
		body, err := io.ReadAll(req.Body)
		if err != nil || !bytes.Equal(body, data) {
			t.Error("wrong movie bytes")
		}
		if status == 0 {
			return nil, errors.New(raw)
		}
		return &http.Response{StatusCode: status, Header: http.Header{
			"Location":   {"https://example.invalid/"},
			"Set-Cookie": {"upload=untrusted; SameSite=None; Secure; Path=/"},
		}, Body: io.NopCloser(strings.NewReader(""))}, nil
	}))
	if err := c.PutBoardClip(t.Context(), raw, data); err != nil {
		t.Fatal(err)
	}
	contentType = "application/octet-stream"
	if err := c.PutActivityMoment(t.Context(), raw, data); err != nil {
		t.Fatal(err)
	}
	if err := c.PutSignedFile(t.Context(), raw, bytes.NewReader(append(data, 5)), int64(len(data))); err != nil {
		t.Fatal(err)
	}
	status = 204
	if err := c.PutSignedFile(t.Context(), raw, bytes.NewReader(data), int64(len(data))); err == nil {
		t.Fatal("accepted storage success without uploading the body")
	}
	contentType = "video/mp4"
	for _, code := range []int{307, 400, 0} {
		status = code
		if err := c.PutBoardClip(t.Context(), raw, data); err == nil || strings.Contains(err.Error(), "private") || strings.Contains(err.Error(), "frame") {
			t.Errorf("status %d accepted or leaked the upload URL", status)
		}
	}
	if strings.Contains(c.jar.header(u, contextCrossSite), "untrusted") {
		t.Error("upload response modified the login cookie jar")
	}
	if calls != 7 {
		t.Fatalf("got %d requests, expected one per attempt", calls)
	}
}

func TestBoardClipRejectsUploadDestinations(t *testing.T) {
	c := &Client{}
	for _, raw := range []string{
		"http://uploads.discordapp.net/a", "https://uploads.discordapp.net.evil.invalid/a", "https://uploads.discordapp.net:443/a",
		"https://user@uploads.discordapp.net/a", "https://uploads.discordapp.net/a#fragment", "https://uploads.discordapp.net/",
		"https://uploads.discordapp.net/%2e%2e/a", "https://uploads.discordapp.net/dir%2Ffile", "https://uploads.discordapp.net/b%5cfile",
		"https://uploads.discordapp.net/a//b", "https://uploads.discordapp.net/b%00file", "https://storage.googleapis.com/untrusted/file",
		"https://discord.com/api/v9/users/@me", "file:///private.mov", "../private.mp4",
	} {
		if err := c.PutSignedFile(t.Context(), raw, strings.NewReader("x"), 1); err == nil {
			t.Errorf("accepted product destination %q", raw)
		}
		if err := c.PutBoardClip(t.Context(), raw, []byte{1}); err == nil {
			t.Errorf("accepted destination %q", raw)
		}
	}
}
