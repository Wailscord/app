package paymentprivacy

import (
	"net/url"
	"strings"
)

func AllowsVenmoPopupURL(raw string, initial bool) bool {
	u, err := url.Parse(raw)
	if err != nil || !strings.EqualFold(u.Scheme, "https") || u.User != nil || u.Opaque != "" {
		return false
	}
	if port := u.Port(); port != "" && port != "443" {
		return false
	}
	switch strings.ToLower(u.Hostname()) {
	case "assets.braintreegateway.com":
		return u.RawPath == "" && (u.Path == "/web/3.112.1/html/venmo-landing-frame.min.html" || u.Path == "/web/3.112.1/html/venmo-landing-frame.html")
	case "account.venmo.com":
		return !initial
	default:
		return false
	}
}
