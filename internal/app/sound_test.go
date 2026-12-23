package app

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSaveSound(t *testing.T) {
	for _, tc := range []struct {
		name, mediaType, filename string
	}{
		{"mpeg", "audio/mpeg", "42.mp3"},
		{"mpeg3", "audio/mpeg3", "42.mp3"},
		{"ogg", "Audio/Ogg; codecs=opus", "42.ogg"},
		{"cancel", "audio/ogg", "42.ogg"},
		{"access revoked", "audio/ogg", "42.ogg"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dst := filepath.Join(t.TempDir(), "chosen")
			if err := os.WriteFile(dst, []byte("old"), 0o600); err != nil {
				t.Fatal(err)
			}
			access, revoke := context.WithCancel(t.Context())
			defer revoke()
			prompt := func(name string) (string, error) {
				if name != tc.filename {
					t.Fatalf("filename = %q, want %q", name, tc.filename)
				}
				switch tc.name {
				case "cancel":
					return "", nil
				case "access revoked":
					revoke()
				}
				return dst, nil
			}
			fetch := func(_ context.Context, u *url.URL) (*http.Response, error) {
				if u.String() != "https://cdn.discordapp.com/soundboard-sounds/42" {
					t.Fatalf("unexpected sound URL %s", u)
				}
				return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {tc.mediaType}}, ContentLength: -1, Body: io.NopCloser(strings.NewReader("clip"))}, nil
			}
			saved, err := saveSound(t.Context(), 42, access.Err, prompt, fetch)
			want := "clip"
			if tc.name == "cancel" || tc.name == "access revoked" {
				want = "old"
			}
			if saved != (want == "clip") || (err != nil) != (tc.name == "access revoked") {
				t.Fatalf("saved = %v, err = %v", saved, err)
			}
			if got, err := os.ReadFile(dst); err != nil || string(got) != want {
				t.Fatalf("file = %q, %v, want %q", got, err, want)
			}
		})
	}
}

func TestSaveSoundInvalidResponse(t *testing.T) {
	for _, name := range []string{"transport", "redirect", "partial", "wrong type", "empty", "truncated", "oversized", "oversized stream"} {
		t.Run(name, func(t *testing.T) {
			fetch := func(context.Context, *url.URL) (*http.Response, error) {
				resp := &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"audio/ogg"}}, ContentLength: -1}
				body := "clip"
				switch name {
				case "transport":
					return nil, errors.New("unavailable")
				case "redirect":
					resp.StatusCode = 302
				case "partial":
					resp.Header.Set("Content-Range", "bytes 0-3/10")
				case "wrong type":
					resp.Header.Set("Content-Type", "text/html")
				case "empty":
					body = ""
				case "truncated":
					resp.ContentLength = 5
				case "oversized":
					resp.ContentLength = maxSoundBytes + 1
				case "oversized stream":
					body = strings.Repeat("x", maxSoundBytes+1)
				}
				resp.Body = io.NopCloser(strings.NewReader(body))
				return resp, nil
			}
			saved, err := saveSound(t.Context(), 42, t.Context().Err, func(string) (string, error) {
				t.Fatal("prompted for invalid download")
				return "", nil
			}, fetch)
			if saved || err == nil {
				t.Fatalf("saved = %v, err = %v", saved, err)
			}
		})
	}
}
