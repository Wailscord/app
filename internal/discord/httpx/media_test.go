package httpx

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestMediaSoundboardPreview(t *testing.T) {
	c := startAPI(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "audio/ogg")
		http.ServeContent(w, r, "sound.ogg", time.Time{}, strings.NewReader("OggS"))
	})
	h := c.MediaHandler(t.TempDir())
	r := httptest.NewRequest("GET", "/dmedia/cdn.discordapp.com/soundboard-sounds/12345", nil)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusPartialContent || w.Header().Get("Content-Range") != "bytes 0-3/4" || w.Body.String() != "OggS" {
		t.Errorf("sound preview: %d %q %q", w.Code, w.Header().Get("Content-Range"), w.Body)
	}
}

func TestMediaStickerFollowsCDNRedirect(t *testing.T) {
	const sticker = `{"v":"5.6.2"}`
	location := "https://cdn.discordapp.com/stickers/12345.json"
	c := startAPI(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Host == "discord.com" {
			http.Redirect(w, r, location, http.StatusFound)
			return
		}
		if r.Host != "cdn.discordapp.com" || r.Header.Get("Cookie") != "" || r.Header.Get("Sec-Fetch-Dest") != "empty" {
			t.Errorf("sticker request: %s %v", r.Host, r.Header)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, sticker)
	})
	h := c.MediaHandler(t.TempDir())
	get := func(id string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", "/dmedia/discord.com/stickers/"+id+".json", nil))
		return w
	}
	if w := get("12345"); w.Code != 200 || w.Body.String() != sticker || w.Header().Get("Content-Type") != "application/json" {
		t.Errorf("sticker: %d %v %q", w.Code, w.Header(), w.Body)
	}
	location = "https://example.org/stickers/678.json"
	if w := get("678"); w.Code != http.StatusBadGateway {
		t.Errorf("redirect to another host: %d", w.Code)
	}
}

func TestMediaPreviewAndDownload(t *testing.T) {
	const text = "text for preview and download"
	var requests atomic.Int32
	c := startAPI(t, func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		w.Header().Set("Content-Type", "text/plain")
		http.ServeContent(w, r, "notes.txt", time.Time{}, strings.NewReader(text))
	})
	h := c.MediaHandler(t.TempDir())
	for _, tc := range []struct {
		method, span string
		status       int
		body, bounds string
		requests     int32
	}{
		{"GET", "bytes=0-3", 206, "text", "bytes 0-3/29", 1},
		{"GET", "", 200, text, "", 2},
		{"GET", "bytes=9-15", 206, "preview", "bytes 9-15/29", 2},
		{"HEAD", "", 200, "", "", 2},
	} {
		r := httptest.NewRequest(tc.method, "/dmedia/cdn.discordapp.com/attachments/1/2/notes.txt", nil)
		if tc.span != "" {
			r.Header.Set("Range", tc.span)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != tc.status || w.Body.String() != tc.body || w.Header().Get("Content-Range") != tc.bounds || requests.Load() != tc.requests {
			t.Errorf("%s %q: %d %q %q after %d requests", tc.method, tc.span, w.Code, w.Body, w.Header().Get("Content-Range"), requests.Load())
		}
	}
}

type byteCounter struct {
	*httptest.ResponseRecorder
	n int64
}

func (w *byteCounter) Write(p []byte) (int, error) {
	w.n += int64(len(p))
	return len(p), nil
}

func TestMediaCacheLimitDoesNotTruncateDownloads(t *testing.T) {
	const size = maxCachedBody + 512
	for _, length := range []int64{size, -1} {
		t.Run(strconv.FormatInt(length, 10), func(t *testing.T) {
			h := mediaHandler{dir: t.TempDir()}
			r := httptest.NewRequest("GET", "/dmedia/cdn.discordapp.com/attachments/1/2/files.zip", nil)
			w := &byteCounter{ResponseRecorder: httptest.NewRecorder()}
			file, err := os.CreateTemp(t.TempDir(), "download-*")
			if err != nil {
				t.Fatal(err)
			}
			defer file.Close()
			if err := file.Truncate(size); err != nil {
				t.Fatal(err)
			}
			resp := &http.Response{StatusCode: 200, ContentLength: length, Body: io.NopCloser(io.NewSectionReader(file, 0, size))}
			h.respond(w, r, resp, "download")
			if w.n != size {
				t.Errorf("downloaded %d bytes, want %d", w.n, size)
			}
			if files, err := filepath.Glob(filepath.Join(h.dir, "*", "*")); err != nil || len(files) != 0 {
				t.Errorf("oversize response left cache files: %v, %v", files, err)
			}
		})
	}
}
