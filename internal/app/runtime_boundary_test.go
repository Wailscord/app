package app

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCanonicalRuntimeRequests(t *testing.T) {
	for _, tc := range []struct {
		name   string
		url    string
		host   string
		path   string
		raw    string
		status int
	}{
		{"canonical runtime", "wails://localhost/wails/runtime?object=2&method=1", "localhost", "/wails/runtime", "/wails/runtime?object=2&method=1", http.StatusNoContent},
		{"canonical app", "wails://localhost/", "localhost", "/", "/", http.StatusNoContent},
		{"runtime module", "wails://localhost/wails/runtime.js", "localhost", "/wails/runtime.js", "/wails/runtime.js", http.StatusNoContent},
		{"stream", "wails://localhost/wails/stream/send", "localhost", "/wails/stream/send", "/wails/stream/send", http.StatusNoContent},
		{"event payload", "wails://localhost/wails/eventpayload/abc", "localhost", "/wails/eventpayload/abc", "/wails/eventpayload/abc", http.StatusNoContent},
		{"single slash", "wails:/runtime", "", "/runtime", "/runtime", http.StatusForbidden},
		{"triple slash", "wails:///runtime", "", "/runtime", "/runtime", http.StatusForbidden},
		{"hostless runtime", "wails:/wails/runtime", "", "/wails/runtime", "/wails/runtime", http.StatusForbidden},
		{"empty authority runtime", "wails:///wails/runtime", "", "/wails/runtime", "/wails/runtime", http.StatusForbidden},
		{"mixed case hostless scheme", "WaIlS:/wails/runtime", "", "/wails/runtime", "/wails/runtime", http.StatusForbidden},
		{"mixed case canonical scheme", "WaIlS://localhost/wails/runtime", "localhost", "/wails/runtime", "/wails/runtime", http.StatusNoContent},
		{"foreign host", "wails://other.example/wails/runtime", "other.example", "/wails/runtime", "/wails/runtime", http.StatusForbidden},
		{"port", "wails://localhost:34115/wails/runtime", "localhost:34115", "/wails/runtime", "/wails/runtime", http.StatusForbidden},
		{"userinfo", "wails://user@localhost/wails/runtime", "localhost", "/wails/runtime", "/wails/runtime", http.StatusForbidden},
		{"encoded route", "wails://localhost/%77ails/runtime", "localhost", "/wails/runtime", "/%77ails/runtime", http.StatusForbidden},
		{"encoded slash", "wails://localhost/wails%2Fruntime", "localhost", "/wails/runtime", "/wails%2Fruntime", http.StatusForbidden},
		{"encoded method", "wails://localhost/wails/runtim%65", "localhost", "/wails/runtime", "/wails/runtim%65", http.StatusForbidden},
		{"encoded event payload", "wails://localhost/wails/eventpayload/%61bc", "localhost", "/wails/eventpayload/abc", "/wails/eventpayload/%61bc", http.StatusForbidden},
		{"stripped fragment", "wails://localhost/wails/runtime#discarded", "localhost", "/wails/runtime", "/wails/runtime", http.StatusNoContent},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r, err := http.NewRequest(http.MethodPost, tc.url, nil)
			if err != nil {
				t.Fatal(err)
			}
			r.URL.Scheme = ""
			r.URL.Host = ""
			r.URL.Fragment = ""
			r.URL.RawFragment = ""
			r.RequestURI = r.URL.RequestURI()
			r.Header.Set(clientHeader, "page-1")
			if r.Host != tc.host || r.URL.Path != tc.path || r.RequestURI != tc.raw {
				t.Fatalf("normalized request = host %q, path %q, URI %q; want %q, %q, %q", r.Host, r.URL.Path, r.RequestURI, tc.host, tc.path, tc.raw)
			}
			w := httptest.NewRecorder()
			canonicalRuntimeRequests(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusNoContent)
			})).ServeHTTP(w, r)
			want := tc.status
			if !nativeWailsScheme && (r.Host != "localhost" || r.URL.User != nil) {
				want = http.StatusNoContent
			}
			if w.Code != want {
				t.Fatalf("status = %d; want %d", w.Code, want)
			}
		})
	}
}

func TestDocumentRequest(t *testing.T) {
	r := httptest.NewRequest(http.MethodPost, "http://wails.localhost/wails/runtime", nil)
	if documentRequest(r) != nil {
		t.Fatal("accepted a request that any embedded page can send")
	}
	r.Header.Set("X-Wails-Client-Id", "page-1")
	marked := documentRequest(r)
	if marked == nil || callingDocument(marked.Context()) != "page-1" || callingDocument(r.Context()) != "" {
		t.Fatal("the document's ID did not reach the context")
	}
}
