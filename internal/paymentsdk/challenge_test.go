package paymentsdk

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestChallengeProviderIsolation(t *testing.T) {
	const parent = "wails://wails.localhost"
	for _, tc := range []struct{ provider, source, other string }{
		{"turnstile", "https://challenges.cloudflare.com", "hcaptcha.com"},
		{"hcaptcha", "https://*.hcaptcha.com", "challenges.cloudflare.com"},
		{"recaptcha", "https://recaptcha.net/recaptcha/", "hcaptcha.com"},
		{"recaptcha_enterprise", "https://www.google.com/recaptcha/", "recaptcha.net"},
	} {
		t.Run(tc.provider, func(t *testing.T) {
			if ValidSDK(tc.provider) {
				t.Fatal("challenge provider accepted as a payment SDK")
			}
			host, err := StartChallenge(tc.provider, "null", parent, func() bool { return true })
			if err != nil {
				t.Fatal(err)
			}
			defer host.Close()
			if _, err := IsolationRuleList(parent, host.URL); err != nil {
				t.Fatal(err)
			}
			get := func(name string) *httptest.ResponseRecorder {
				w := httptest.NewRecorder()
				host.ServeHTTP(w, resourceRequest(host, "GET", "/"+host.ID+"/"+name))
				return w
			}
			doc := get("index.html")
			policy := doc.Header().Get("Content-Security-Policy")
			if doc.Code != http.StatusOK || !strings.Contains(policy, "frame-ancestors "+parent+";") ||
				!strings.Contains(policy, "form-action 'none'") || !strings.Contains(policy, tc.source) {
				t.Fatalf("challenge policy missing required directives: %s", policy)
			}
			for _, denied := range []string{tc.other, "stripe.com", "braintree", "discord.com", "unsafe-eval", "script-src https:", "connect-src https:;"} {
				if strings.Contains(policy, denied) {
					t.Fatalf("unexpected authority %q in %s", denied, policy)
				}
			}
			if get("host.js").Code != http.StatusOK || get("wails/runtime.js").Code != http.StatusNotFound {
				t.Fatal("challenge module did not use the isolated host")
			}
			host.Revoke()
			if get("host.js").Code != http.StatusGone {
				t.Fatal("retired challenge still serves scripts")
			}
		})
	}
	for _, provider := range []string{"", "stripe", "braintree", "https://example.com", "turnstile; script-src *"} {
		if host, err := StartChallenge(provider, parent, parent, func() bool { return true }); err == nil {
			host.Close()
			t.Fatalf("unexpected provider accepted: %s", provider)
		}
	}
}
