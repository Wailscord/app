package app

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPageRequest(t *testing.T) {
	for path, want := range map[string]string{
		"/":                     "/",
		"/channels/@me":         "/",
		"/channels/1/2":         "/",
		"/@vite/client":         "/@vite/client",
		"/assets/index.js":      "/assets/index.js",
		"/wails/runtime":        "/wails/runtime",
		"/wails/eventpayload/1": "/wails/eventpayload/1",
	} {
		if got := pageRequest(httptest.NewRequest(http.MethodGet, "http://localhost"+path+"?a=1", nil)); got.URL.Path != want || got.URL.RawQuery != "a=1" {
			t.Errorf("%s is served as %s, want %s", path, got.URL, want)
		}
	}
}
