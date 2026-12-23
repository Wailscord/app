package paymentsdk

import (
	"crypto/rand"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

//go:embed host.js
var hostScript []byte

type Host struct {
	ID     string `json:"id"`
	URL    string `json:"url"`
	Origin string `json:"origin"`

	server       *http.Server
	index        []byte
	script       []byte
	csp          string
	parentOrigin string
	allowed      func() bool
	closed       atomic.Bool
	closeOnce    sync.Once
	closeErr     error
}

func ValidSDK(sdk string) bool {
	return sdk == "stripe" || sdk == "braintree" || sdk == "adyen"
}

func DocumentOrigin(raw string) (string, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Opaque != "" || u.User != nil || u.Hostname() == "" || u.Scheme == "" {
		return "", errors.New("payment SDK requires a real parent document origin")
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" && scheme != "wails" {
		return "", errors.New("unsupported parent document scheme")
	}
	host := strings.ToLower(u.Hostname())
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	port := u.Port()
	if port != "" && !(scheme == "http" && port == "80") && !(scheme == "https" && port == "443") {
		host += ":" + port
	}
	return scheme + "://" + host, nil
}

func Start(sdk, parentOrigin, parentDocumentOrigin string, allowed func() bool) (*Host, error) {
	if !ValidSDK(sdk) {
		return nil, errors.New("unsupported payment SDK")
	}
	return start(sdk, parentOrigin, parentDocumentOrigin, allowed, hostScript, contentSecurityPolicy(sdk, parentDocumentOrigin))
}

func start(sdk, parentOrigin, parentDocumentOrigin string, allowed func() bool, script []byte, policy string) (*Host, error) {
	origin, err := DocumentOrigin(parentDocumentOrigin)
	if err != nil || origin != parentDocumentOrigin {
		return nil, errors.New("payment SDK requires the real parent document URL origin")
	}
	if parentOrigin != "null" && parentOrigin != parentDocumentOrigin {
		return nil, errors.New("payment SDK parent message origin does not match its document")
	}
	if allowed == nil || !allowed() {
		return nil, errors.New("payment SDK lease is revoked")
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("listen for payment SDK: %w", err)
	}
	h := &Host{ID: rand.Text(), Origin: "http://" + listener.Addr().String(), parentOrigin: parentOrigin, allowed: allowed}
	h.URL = h.Origin + "/" + h.ID + "/index.html"
	h.script, h.csp = script, policy
	bootstrap, err := json.Marshal(struct {
		ID           string `json:"id"`
		SDK          string `json:"sdk"`
		ParentOrigin string `json:"parentOrigin"`
	}{h.ID, sdk, parentOrigin})
	if err != nil {
		listener.Close()
		return nil, err
	}
	h.index = []byte(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Verification</title></head><body><script type="application/json" id="payment-sdk-bootstrap">` + string(bootstrap) + `</script><script type="module" src="./host.js"></script></body></html>`)
	h.server = &http.Server{Handler: h, ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 5 * time.Second, MaxHeaderBytes: 8 << 10}
	go func() { _ = h.server.Serve(listener) }()
	if !allowed() {
		h.Close()
		return nil, errors.New("payment SDK lease is revoked")
	}
	return h, nil
}

func (h *Host) Revoke() { h.closed.Store(true) }

func (h *Host) Close() error {
	h.closeOnce.Do(func() { h.closed.Store(true); h.closeErr = h.server.Close() })
	return h.closeErr
}

func (h *Host) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Security-Policy", h.csp)
	w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=()")
	w.Header().Set("Cross-Origin-Resource-Policy", "cross-origin")
	if h.closed.Load() || !h.allowed() {
		h.Revoke()
		http.Error(w, "payment SDK lease is revoked", http.StatusGone)
		return
	}
	if r.Host != strings.TrimPrefix(h.Origin, "http://") || r.URL.IsAbs() || r.URL.RawPath != "" || r.URL.RawQuery != "" || r.URL.ForceQuery || r.URL.Fragment != "" {
		http.Error(w, "invalid payment resource", http.StatusBadRequest)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if origin := r.Header.Get("Origin"); origin != "" && origin != h.parentOrigin && origin != h.Origin {
		http.Error(w, "origin not allowed", http.StatusForbidden)
		return
	}
	var body []byte
	switch r.URL.Path {
	case "/" + h.ID + "/index.html":
		if destination := r.Header.Get("Sec-Fetch-Dest"); destination != "" && destination != "iframe" {
			http.Error(w, "document requires a payment frame", http.StatusForbidden)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		body = h.index
	case "/" + h.ID + "/host.js":
		if destination := r.Header.Get("Sec-Fetch-Dest"); destination != "" && destination != "script" {
			http.Error(w, "invalid script destination", http.StatusForbidden)
			return
		}
		if r.Header.Get("Service-Worker") != "" {
			http.Error(w, "workers are forbidden", http.StatusForbidden)
			return
		}
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		body = h.script
	default:
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Length", fmt.Sprint(len(body)))
	if r.Method == http.MethodGet {
		_, _ = w.Write(body)
	}
}

func contentSecurityPolicy(sdk, parentOrigin string) string {
	script, connect, style, frames, assets := "", "", "", "", ""
	switch sdk {
	case "stripe":
		script = "https://js.stripe.com/v3/"
		connect = "https://api.stripe.com https://js.stripe.com https://hooks.stripe.com"
		frames = "https://js.stripe.com https://hooks.stripe.com"
		assets = "https://js.stripe.com https://hooks.stripe.com https://b.stripecdn.com"
	case "braintree":
		script = "https://js.braintreegateway.com/web/3.112.1/js/client.min.js https://js.braintreegateway.com/web/3.112.1/js/paypal.min.js https://js.braintreegateway.com/web/3.112.1/js/venmo.min.js"
		connect = "https://api.braintreegateway.com https://payments.braintree-api.com https://assets.braintreegateway.com https://www.paypal.com"
		frames = "https://assets.braintreegateway.com https://www.paypal.com https://account.venmo.com"
		assets = "https://assets.braintreegateway.com https://www.paypalobjects.com"
	case "adyen":
		script = "https://checkoutshopper-live.adyen.com/checkoutshopper/sdk/5.51.0/adyen.js"
		style = " https://checkoutshopper-live.adyen.com/checkoutshopper/sdk/5.51.0/adyen.css"
		connect = "https://checkoutshopper-live.adyen.com https://checkoutshopper-live-us.adyen.com https://checkoutshopper-live-au.adyen.com"
		frames = connect
		assets = connect
	}
	return "default-src 'none'; script-src 'self' " + script + "; connect-src " + connect + "; frame-src " + frames + "; child-src " + frames + "; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action " + frames + "; frame-ancestors " + parentOrigin + "; style-src 'self' 'unsafe-inline'" + style + "; img-src data: " + assets + "; font-src " + assets + "; media-src 'none'; manifest-src 'none'"
}
