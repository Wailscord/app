package paymentprivacy

import (
	"encoding/json"
	"regexp"
	"testing"
)

func paymentRequestBlocked(t *testing.T, policy string) func(string) bool {
	t.Helper()
	var rules []struct {
		Trigger struct {
			URLFilter     string `json:"url-filter"`
			CaseSensitive bool   `json:"url-filter-is-case-sensitive"`
		} `json:"trigger"`
		Action struct {
			Type string `json:"type"`
		} `json:"action"`
	}
	if err := json.Unmarshal([]byte(policy), &rules); err != nil {
		t.Fatal(err)
	}
	filters := make([]*regexp.Regexp, 0, len(rules))
	for _, rule := range rules {
		if rule.Action.Type != "block" {
			t.Fatalf("unsupported network action %q", rule.Action.Type)
		}
		pattern := rule.Trigger.URLFilter
		if !rule.Trigger.CaseSensitive {
			pattern = "(?i)" + pattern
		}
		filter, err := regexp.Compile(pattern)
		if err != nil {
			t.Fatal(err)
		}
		filters = append(filters, filter)
	}
	return func(url string) bool {
		for _, filter := range filters {
			if filter.MatchString(url) {
				return true
			}
		}
		return false
	}
}

func TestPaymentSDKTrackingDestinations(t *testing.T) {
	blocked := paymentRequestBlocked(t, RuleList)
	for _, url := range []string{
		"https://www.paypal.com/xoplatform/logger/api/logger",
		"https://www.paypal.com/xoplatform/logger/api/logger?event=client.load",
		"https://www.paypal.com:443/xoplatform/logger/api/logger#batch",
		"https://www.paypal.com./xoplatform/logger/api/logger/",
		"https://user:password@www.paypal.com/xoplatform/logger/api/logger",
		"HTTP://WWW.PAYPAL.COM:8080/XOPLATFORM/LOGGER/API/LOGGER?event=load",
		"https://c.paypal.com/da/r/fb.js",
		"https://c.paypal.com:443/da/r/fb.js?session=discarded",
		"https://c.paypal.com./da/r/fb.js#collector",
		"https://b.stats.paypal.com/counter.cgi?i=127.0.0.1&p=discarded&t=1&a=14",
		"https://b.stats.paypal.com.:443/counter.cgi",
		"https://assets.braintreegateway.com/data",
		"https://assets.braintreegateway.com/data?m=merchant&s=discarded",
		"https://assets.braintreegateway.com:443/data/collector.html",
		"https://assets.braintreegateway.com/sandbox/data",
		"https://assets.braintreegateway.com./sandbox/data?m=merchant",
		"https://assets.qa.braintreepayments.com/data",
		"https://assets.qa.braintreepayments.com:443/data?m=merchant",
		"https://checkoutshopper-live.adyen.com/checkoutshopper/images/analytics.png?event=mount",
		"https://checkoutshopper-test.adyen.com/checkoutshopper/v2/analytics/id?clientKey=client",
		"https://checkoutshopper-live-us.adyen.com/checkoutshopper/v2/analytics/log?clientKey=client",
		"https://checkoutshopper-live-au.adyen.com/checkoutshopper/assets/html/client/dfp.1.0.0.html",
		"HTTP://CHECKOUTSHOPPER-LIVE-IN.ADYEN.COM:8080/CHECKOUTSHOPPER/IMAGES/ANALYTICS.PNG",
		"https://r.stripe.com/0?event=field.focus",
		"https://r.stripe.com/b",
		"https://r.stripe.com.:443/b?event=payment_methods.selected",
		"https://q.stripe.com/?event=unsupported_browser",
		"HTTP://Q.STRIPE.COM:8080/?event=frame.load",
		"https://errors.stripe.com/api/977/store/",
		"https://errors.stripe.com/api/978/envelope/?sentry_version=7",
		"https://m.stripe.com/6",
		"https://m.stripe.com.:443/4?event=track",
		"https://m.stripe.network/inner.html",
		"https://m.stripe.network/out-4.5.45.js",
		"https://api.stripe.com/v1/radar/session/rse_session/advanced_fraud_signals_upload",
		"https://api.stripe.com/v1/radar/session",
		"https://api.stripe.com/v1/radar/session?key=publishable",
		"https://api.stripe.com/v1/radar/saved_payment_method_session",
	} {
		t.Run(url, func(t *testing.T) {
			if !blocked(url) {
				t.Fatalf("tracking request %q was permitted", url)
			}
		})
	}
}

func TestPaymentSDKFunctionalDestinations(t *testing.T) {
	blocked := paymentRequestBlocked(t, RuleList)
	for _, url := range []string{
		"https://js.braintreegateway.com/web/3.112.1/js/client.min.js",
		"https://js.braintreegateway.com/web/3.112.1/js/paypal.min.js",
		"https://js.braintreegateway.com/web/3.112.1/js/venmo.min.js",
		"https://assets.braintreegateway.com/web/3.112.1/html/dispatch-frame.html",
		"https://assets.braintreegateway.com/web/3.112.1/html/paypal-landing-frame.html",
		"https://api.braintreegateway.com:443/merchants/merchant/client_api/v1/configuration",
		"https://api.sandbox.braintreegateway.com:443/merchants/merchant/client_api/v1/payment_methods/credit_cards",
		"https://payments.braintree-api.com/graphql",
		"https://payments.sandbox.braintree-api.com/graphql",
		"https://www.paypal.com/agreements/approve?nolegacy=1&ba_token=approval",
		"https://www.paypal.com:443/checkoutnow?token=approval",
		"https://venmo.com/go/checkout",
		"https://venmo.com/braintree/checkout",
		"https://account.venmo.com/go/web",
		"https://checkoutshopper-live.adyen.com/checkoutshopper/sdk/5.51.0/adyen.js",
		"https://checkoutshopper-live.adyen.com/checkoutshopper/v1/paymentMethods",
		"https://checkoutshopper-live-us.adyen.com/checkoutshopper/v1/payments",
		"https://checkoutshopper-test.adyen.com/checkoutshopper/v1/payments/details",
		"https://checkoutshopper-live.adyen.com/checkoutshopper/assets/html/client/securedFields.5.51.0.html",
		"https://checkoutshopper-live.adyen.com/checkoutshopper/v2/analytics/log-status",
		"https://checkoutshopper-live.adyen.com/checkoutshopper/assets/html/client/dfp.1.0.0.html.map",
		"https://checkoutshopper-live.adyen.com/checkoutshopper/v1/submitThreeDS2FingerprintStatus",
		"https://checkoutshopper-live.adyen.com/checkoutshopper/v1/submitThreeDS2Fingerprint?token=client",
		"https://checkoutshopper-live-apse.adyen.com.:443/checkoutshopper/v1/submitThreeDS2Fingerprint",
		"https://js.stripe.com/v3/?advancedFraudSignals=false",
		"https://js.stripe.com/v3/controller-f467c30f995380893ea7cb87f4ae8598.html",
		"https://js.stripe.com/v3/three-ds-2-fingerprint-791b5f72c9dc3b7d85c54918e92237cd.html",
		"https://js.stripe.com/v3/three-ds-2-challenge-ebd1abacec9cb3750aa600834e086c7c.html",
		"https://api.stripe.com/v1/payment_methods",
		"https://api.stripe.com/v1/setup_intents/seti_setup/confirm",
		"https://api.stripe.com/v1/payment_intents/pi_payment/confirm",
		"https://api.stripe.com/v1/3ds2/authenticate",
		"https://api.stripe.com/edge-internal/radar/session/rse_session/attach_hcaptcha_token",
		"https://api.stripe.com/v1/radar/session/rse_session/attach_hcaptcha_token",
		"https://hooks.stripe.com/three_d_secure_2_hosted/challenge",
		"https://issuer.example/3ds/method",
		"https://r.stripe.com/billing",
		"https://q.stripe.com/payment",
		"https://m.stripe.com.example/6",
		"https://m.stripe.network.example/inner.html",
		"https://checkoutshopper-live.adyen.com.example/checkoutshopper/images/analytics.png",
		"https://discord.com/billing/popup-bridge/callback?token=approval",
		"https://www.paypal.com/xoplatform/logger/api/logger-settings",
		"https://www.paypal.com/xoplatform/logger/api/logger2",
		"https://c.paypal.com/da/r/fb.js.map",
		"https://b.stats.paypal.com/counterXcgi",
		"https://assets.braintreegateway.com/database",
		"https://assets.braintreegateway.com/sandbox/database",
		"https://assets.qa.braintreepayments.com/data-export",
		"https://www.paypal.com.example/xoplatform/logger/api/logger",
		"https://another.paypal.com/xoplatform/logger/api/logger",
		"https://example.com/?next=https://www.paypal.com/xoplatform/logger/api/logger",
		"https://example.com/www.paypal.com/xoplatform/logger/api/logger",
	} {
		t.Run(url, func(t *testing.T) {
			if blocked(url) {
				t.Fatalf("functional request %q was blocked", url)
			}
		})
	}
}
