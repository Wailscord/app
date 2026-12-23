package paymentsdk

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
)

func testHost(t *testing.T, sdk string) *Host {
	t.Helper()
	host, err := Start(sdk, "wails://wails.localhost", "wails://wails.localhost", func() bool { return true })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = host.Close() })
	return host
}

func resourceRequest(host *Host, method, path string) *http.Request {
	return &http.Request{Method: method, Host: strings.TrimPrefix(host.Origin, "http://"), URL: &url.URL{Path: path}, Header: make(http.Header)}
}

func TestResourceHostExposesOnlyLeaseResources(t *testing.T) {
	host := testHost(t, "braintree")
	base := "/" + host.ID + "/"
	for _, tc := range []struct {
		name   string
		method string
		path   string
		mutate func(*http.Request)
		status int
	}{
		{"document", "GET", base + "index.html", nil, 200},
		{"module", "GET", base + "host.js", nil, 200},
		{"head", "HEAD", base + "index.html", nil, 200},
		{"no-directory-index", "GET", base, nil, 404},
		{"root", "GET", "/", nil, 404},
		{"another-lease", "GET", "/other/index.html", nil, 404},
		{"no-rest", "GET", base + "api/users/@me", nil, 404},
		{"no-bindings", "GET", base + "wails/runtime.js", nil, 404},
		{"no-file-api", "GET", base + "file/etc/passwd", nil, 404},
		{"no-proxy", "GET", base + "proxy/https://example.com", nil, 404},
		{"no-traversal", "GET", base + "../host.js", nil, 404},
		{"no-post", "POST", base + "host.js", nil, 405},
		{"no-options", "OPTIONS", base + "host.js", nil, 405},
		{"no-worker", "GET", base + "host.js", func(r *http.Request) { r.Header.Set("Sec-Fetch-Dest", "worker") }, 403},
		{"no-service-worker", "GET", base + "host.js", func(r *http.Request) { r.Header.Set("Service-Worker", "script") }, 403},
		{"no-top-level-document", "GET", base + "index.html", func(r *http.Request) { r.Header.Set("Sec-Fetch-Dest", "document") }, 403},
		{"foreign-origin", "GET", base + "host.js", func(r *http.Request) { r.Header.Set("Origin", "https://attacker.example") }, 403},
		{"parent-origin", "GET", base + "index.html", func(r *http.Request) { r.Header.Set("Origin", "wails://wails.localhost") }, 200},
		{"own-origin", "GET", base + "host.js", func(r *http.Request) { r.Header.Set("Origin", host.Origin) }, 200},
		{"dns-rebinding", "GET", base + "host.js", func(r *http.Request) { r.Host = "attacker.example" }, 400},
		{"localhost-alias", "GET", base + "host.js", func(r *http.Request) {
			r.Host = "localhost:" + strings.Split(strings.TrimPrefix(host.Origin, "http://"), ":")[1]
		}, 400},
		{"absolute-form", "GET", base + "host.js", func(r *http.Request) { r.URL.Scheme = "http"; r.URL.Host = r.Host }, 400},
		{"encoded-path", "GET", base + "host.js", func(r *http.Request) { r.URL.RawPath = base + "%68ost.js" }, 400},
		{"query", "GET", base + "host.js", func(r *http.Request) { r.URL.RawQuery = "callback=run" }, 400},
		{"empty-query", "GET", base + "host.js", func(r *http.Request) { r.URL.ForceQuery = true }, 400},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := resourceRequest(host, tc.method, tc.path)
			if tc.mutate != nil {
				tc.mutate(r)
			}
			w := httptest.NewRecorder()
			host.ServeHTTP(w, r)
			if w.Code != tc.status {
				t.Fatalf("status = %d, want %d", w.Code, tc.status)
			}
			if w.Header().Get("Access-Control-Allow-Origin") != "" {
				t.Fatal("resource host granted CORS access")
			}
			if w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("X-Content-Type-Options") != "nosniff" {
				t.Fatal("resource security headers missing")
			}
			if tc.method == "HEAD" && w.Body.Len() != 0 {
				t.Fatal("HEAD returned a body")
			}
		})
	}
}

func TestBootstrapAndRealLoopbackOrigin(t *testing.T) {
	first := testHost(t, "stripe")
	second := testHost(t, "adyen")
	if first.Origin == second.Origin || first.ID == second.ID {
		t.Fatal("active attempts share an origin or lease")
	}
	if !strings.HasPrefix(first.Origin, "http://127.0.0.1:") {
		t.Fatalf("origin = %q", first.Origin)
	}
	response, err := http.Get(first.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	text := string(body)
	prefix := `<script type="application/json" id="payment-sdk-bootstrap">`
	_, rest, found := strings.Cut(text, prefix)
	if !found {
		t.Fatal("bootstrap is missing")
	}
	raw, _, found := strings.Cut(rest, "</script>")
	if !found {
		t.Fatal("bootstrap script is unterminated")
	}
	var bootstrap struct {
		ID           string `json:"id"`
		SDK          string `json:"sdk"`
		ParentOrigin string `json:"parentOrigin"`
	}
	if err := json.Unmarshal([]byte(raw), &bootstrap); err != nil {
		t.Fatal(err)
	}
	if bootstrap.ID != first.ID || bootstrap.SDK != "stripe" || bootstrap.ParentOrigin != "wails://wails.localhost" {
		t.Fatalf("bootstrap = %+v", bootstrap)
	}
	if !strings.Contains(text, `<script type="module" src="./host.js"></script>`) {
		t.Fatal("document does not load its own module")
	}
	if strings.Contains(text, "wails/runtime") {
		t.Fatal("privileged runtime leaked into SDK document")
	}
}

func TestOpaqueParentMessageOriginKeepsNativeAncestorBoundary(t *testing.T) {
	host, err := Start("stripe", "null", "wails://wails.localhost", func() bool { return true })
	if err != nil {
		t.Fatal(err)
	}
	defer host.Close()
	w := httptest.NewRecorder()
	request := resourceRequest(host, "GET", "/"+host.ID+"/index.html")
	request.Header.Set("Origin", "null")
	host.ServeHTTP(w, request)
	if w.Code != http.StatusOK {
		t.Fatalf("opaque parent resource status = %d", w.Code)
	}
	if !strings.Contains(w.Body.String(), `"parentOrigin":"null"`) {
		t.Fatal("opaque parent origin was fabricated")
	}
	policy := w.Header().Get("Content-Security-Policy")
	if !strings.Contains(policy, "frame-ancestors wails://wails.localhost;") ||
		strings.Contains(policy, "frame-ancestors *") || strings.Contains(policy, "frame-ancestors null") {
		t.Fatalf("opaque document lost its real native ancestor boundary: %s", policy)
	}
}

func TestFailedHostAccessCannotResurrect(t *testing.T) {
	var allowed atomic.Bool
	allowed.Store(true)
	host, err := Start("stripe", "https://app.example", "https://app.example", allowed.Load)
	if err != nil {
		t.Fatal(err)
	}
	defer host.Close()
	allowed.Store(false)
	first := httptest.NewRecorder()
	host.ServeHTTP(first, resourceRequest(host, "GET", "/"+host.ID+"/host.js"))
	allowed.Store(true)
	second := httptest.NewRecorder()
	host.ServeHTTP(second, resourceRequest(host, "GET", "/"+host.ID+"/host.js"))
	if first.Code != http.StatusGone || second.Code != http.StatusGone {
		t.Fatalf("failed access resurrected resources: first=%d restored=%d", first.Code, second.Code)
	}
}

func TestRevocationCannotReopenAndReservesOrigin(t *testing.T) {
	var allowed atomic.Bool
	allowed.Store(true)
	host, err := Start("stripe", "https://app.example", "https://app.example", allowed.Load)
	if err != nil {
		t.Fatal(err)
	}
	defer host.Close()
	host.Revoke()
	allowed.Store(false)
	allowed.Store(true)
	response, err := http.Get(host.URL)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != http.StatusGone {
		t.Fatalf("revoked status = %d", response.StatusCode)
	}
	if err := host.Close(); err != nil {
		t.Fatal(err)
	}
	if err := host.Close(); err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	host.ServeHTTP(w, resourceRequest(host, "GET", "/"+host.ID+"/host.js"))
	if w.Code != http.StatusGone {
		t.Fatalf("closed status = %d", w.Code)
	}
}

func TestSDKPolicyPinsExecutableSources(t *testing.T) {
	for sdk, executable := range map[string]string{
		"stripe":    "https://js.stripe.com/v3/",
		"braintree": "https://js.braintreegateway.com/web/3.112.1/js/client.min.js",
		"adyen":     "https://checkoutshopper-live.adyen.com/checkoutshopper/sdk/5.51.0/adyen.js",
	} {
		t.Run(sdk, func(t *testing.T) {
			policy := contentSecurityPolicy(sdk, "wails://wails.localhost")
			for _, required := range []string{"default-src 'none'", "worker-src 'none'", "object-src 'none'", "base-uri 'none'", "frame-ancestors wails://wails.localhost", executable} {
				if !strings.Contains(policy, required) {
					t.Fatalf("policy is missing %q", required)
				}
			}
			for _, forbidden := range []string{"unsafe-eval", "script-src https:", "frame-src https:;", "connect-src https:;", "client-analytics", "dataCollector"} {
				if strings.Contains(policy, forbidden) {
					t.Fatalf("policy permits %q", forbidden)
				}
			}
		})
	}
}

func TestParentOriginValidation(t *testing.T) {
	for _, tc := range []struct{ raw, want string }{
		{"http://wails.localhost/page", "http://wails.localhost"},
		{"wails://wails.localhost/page", "wails://wails.localhost"},
		{"https://APP.example:443/a?b=c", "https://app.example"},
		{"http://127.0.0.1:9245/page", "http://127.0.0.1:9245"},
		{"http://[::1]:9245/page", "http://[::1]:9245"},
		{"file:///tmp/index.html", ""}, {"data:text/html,test", ""}, {"https://user:pass@app.example", ""}, {"null", ""}, {"javascript:run()", ""},
	} {
		t.Run(tc.raw, func(t *testing.T) {
			got, err := DocumentOrigin(tc.raw)
			if got != tc.want || (err != nil) != (tc.want == "") {
				t.Fatalf("DocumentOrigin(%q) = %q, %v; want %q", tc.raw, got, err, tc.want)
			}
		})
	}
	for _, sdk := range []string{"", "paypal", "stripe;script-src *", "STRIPE"} {
		if host, err := Start(sdk, "wails://wails.localhost", "wails://wails.localhost", func() bool { return true }); err == nil {
			host.Close()
			t.Fatalf("accepted SDK %q", sdk)
		}
	}
	for _, origin := range []string{"https://app.example/path", "https://app.example:443", "https://app.example/?x=1", "null"} {
		if host, err := Start("stripe", origin, origin, func() bool { return true }); err == nil {
			host.Close()
			t.Fatalf("accepted parent %q", origin)
		}
	}
}
