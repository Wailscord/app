package main

import (
	"bytes"
	"compress/gzip"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestPackedAssets(t *testing.T) {
	var packed bytes.Buffer
	z := gzip.NewWriter(&packed)
	if _, err := z.Write([]byte("0123456789")); err != nil {
		t.Fatal(err)
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	server := application.AssetFileServerFS(packedFS{fstest.MapFS{
		"dist/index.html":       {Data: []byte("<p>")},
		"dist/assets/a.wasm.gz": {Data: packed.Bytes()},
	}})
	get := func(path, byteRange string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodGet, path, nil)
		r.Header.Set("Range", byteRange)
		w := httptest.NewRecorder()
		server.ServeHTTP(w, r)
		return w
	}
	if w := get("/assets/a.wasm", ""); w.Code != 200 || w.Body.String() != "0123456789" || w.Header().Get("Content-Type") != "application/wasm" {
		t.Errorf("unpacked %d %q %v", w.Code, w.Body, w.Header())
	}
	if w := get("/assets/a.wasm", "bytes=2-4"); w.Code != http.StatusPartialContent || w.Body.String() != "234" {
		t.Errorf("range %d %q", w.Code, w.Body)
	}
	if w := get("/", ""); w.Code != 200 || w.Body.String() != "<p>" {
		t.Errorf("index %d %q", w.Code, w.Body)
	}
	if w := get("/assets/b.wasm", ""); w.Code != http.StatusNotFound {
		t.Errorf("missing file %d", w.Code)
	}
}
