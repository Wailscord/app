package paymentprivacy

import "testing"

func TestPaymentChildServiceIsolation(t *testing.T) {
	policy, err := ChildRuleList("app.example.test")
	if err != nil {
		t.Fatal(err)
	}
	blocked := paymentRequestBlocked(t, policy)
	for _, tc := range []struct {
		url     string
		blocked bool
	}{
		{"wails://localhost/wails/runtime", true},
		{"wails://another-host/wails/runtime.js", true},
		{"wails:/runtime", true},
		{"wails:///runtime", true},
		{"wails:/wails/runtime", true},
		{"wails:///wails/runtime", true},
		{"WaIlS:/wails/runtime", true},
		{"WAILS://localhost/wails/runtime", true},
		{"wails://localhost/%77ails/runtime", true},
		{"wails://localhost/wails%2Fruntime", true},
		{"wails:runtime", true},
		{"http://localhost:34115/wails/runtime", true},
		{"https://localhost.:443/wails/runtime", true},
		{"https://another.localhost:34115/wails/runtime", true},
		{"https://127.0.0.1:34115/wails/runtime", true},
		{"https://127.2.3.4:34115/dmedia/private", true},
		{"https://192.168.1.5:34115/wails/runtime", true},
		{"https://[::1]:34115/wails/runtime", true},
		{"https://[::ffff:127.0.0.1]:34115/wails/runtime", true},
		{"wss://localhost:34115/wails/runtime", true},
		{"wss://127.0.0.1:34115/wails/runtime", true},
		{"wss://[::1]:34115/wails/runtime", true},
		{"https://workstation.local:34115/wails/runtime", true},
		{"https://workstation:34115/wails/runtime", true},
		{"https://app.example.test/wails/runtime", true},
		{"https://APP.EXAMPLE.TEST.:8443/assets/private.js", true},
		{"wss://app.example.test:8443/wails/runtime", true},
		{"http://account.venmo.com/go/web", true},
		{"https://account.venmo.com/go/web", false},
		{"https://assets.braintreegateway.com/web/3.112.1/html/venmo-landing-frame.min.html", false},
		{"https://payments.braintree-api.com/graphql", false},
		{"https://www.paypal.com/agreements/approve", false},
		{"https://api.stripe.com/v1/3ds2/authenticate", false},
		{"https://issuer.example/3ds/method", false},
		{"https://js.hcaptcha.com/1/api.js", false},
		{"https://app.example.test.example/payment", false},
	} {
		t.Run(tc.url, func(t *testing.T) {
			if got := blocked(tc.url); got != tc.blocked {
				t.Fatalf("child request %q blocked = %t; want %t", tc.url, got, tc.blocked)
			}
		})
	}
}

func TestPaymentChildRejectsInvalidAppHost(t *testing.T) {
	for _, host := range []string{"", "app.example.test/path", "user@app.example.test", "app.example.test?query", "app.example.test#fragment", "app.example.test:34115"} {
		if _, err := ChildRuleList(host); err == nil {
			t.Errorf("ChildRuleList(%q) permitted an invalid app host", host)
		}
	}
}
