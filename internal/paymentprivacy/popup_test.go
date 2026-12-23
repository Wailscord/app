package paymentprivacy

import "testing"

func TestVenmoPopupNavigation(t *testing.T) {
	for _, tc := range []struct {
		url     string
		initial bool
		allowed bool
	}{
		{"https://assets.braintreegateway.com/web/3.112.1/html/venmo-landing-frame.min.html", true, true},
		{"https://assets.braintreegateway.com/web/3.112.1/html/venmo-landing-frame.html#channel=random", true, true},
		{"https://ASSETS.BRAINTREEGATEWAY.COM:443/web/3.112.1/html/venmo-landing-frame.min.html?channel=random", true, true},
		{"https://account.venmo.com/go/web?braintree_sdk_version=3.112.1#approval", false, true},
		{"https://account.venmo.com:443/go/web", false, true},
		{"https://assets.braintreegateway.com/web/3.112.1/html/venmo-landing-frame.min.html", false, true},
		{"https://account.venmo.com/go/web", true, false},
		{"http://assets.braintreegateway.com/web/3.112.1/html/venmo-landing-frame.min.html", true, false},
		{"https://assets.braintreegateway.com:8443/web/3.112.1/html/venmo-landing-frame.min.html", true, false},
		{"https://user:password@assets.braintreegateway.com/web/3.112.1/html/venmo-landing-frame.min.html", true, false},
		{"https://assets.braintreegateway.com.example/web/3.112.1/html/venmo-landing-frame.min.html", true, false},
		{"https://assets.braintreegateway.com./web/3.112.1/html/venmo-landing-frame.min.html", true, false},
		{"https://assets.braintreegateway.com/web/3.112.2/html/venmo-landing-frame.min.html", true, false},
		{"https://assets.braintreegateway.com/web/3.112.1/html/dispatch-frame.min.html", true, false},
		{"https://assets.braintreegateway.com/web/3.112.1/html/paypal-landing-frame.min.html", true, false},
		{"https://assets.braintreegateway.com/web/3.112.1/html/venmo-landing-frame.min.html/other", true, false},
		{"https://assets.braintreegateway.com/web/3.112.1/html/%76enmo-landing-frame.min.html", true, false},
		{"https://account.venmo.com.example/go/web", false, false},
		{"https://account.venmo.com/go/web/other", false, true},
		{"https://account.venmo.com/login", false, true},
		{"https://account.venmo.com/login/phone%20code", false, true},
		{"https://account.venmo.com:8443/go/web", false, false},
		{"https://account.venmo.com/go%2fweb", false, true},
		{"https://venmo.com/go/checkout", false, false},
		{"wails://localhost/wails/runtime", false, false},
		{"file:///etc/hosts", false, false},
		{"javascript:window.opener", false, false},
		{"about:blank", false, false},
		{"/go/web", false, false},
	} {
		t.Run(tc.url, func(t *testing.T) {
			if got := AllowsVenmoPopupURL(tc.url, tc.initial); got != tc.allowed {
				t.Fatalf("AllowsVenmoPopupURL(%q, %t) = %t; want %t", tc.url, tc.initial, got, tc.allowed)
			}
		})
	}
}
