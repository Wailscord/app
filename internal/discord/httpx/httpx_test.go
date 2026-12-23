package httpx

import (
	"context"
	"crypto/tls"
	"net"
	stdhttp "net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/discord/identity"
)

var testHost = identity.Host{
	OSVersion: "27.2.1", KernelRelease: "27.2.0", Arch: "arm64", AppArch: "arm64",
	PreferredLanguages: []string{"sk-SK", "en"}, Timezone: "Europe/Bratislava",
}

func testIdentity(t *testing.T) *identity.Identity {
	t.Helper()
	id, err := identity.New(identity.Pinned, identity.Options{Host: &testHost})
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func names(fields []field) []string {
	out := make([]string, len(fields))
	for i, f := range fields {
		out[i] = f.name
	}
	return out
}

func mustURL(s string) *url.URL {
	u, err := url.Parse(s)
	if err != nil {
		panic(err)
	}
	return u
}

func TestHeaderOrderPerKind(t *testing.T) {
	id := testIdentity(t)
	api := []field{
		{"Authorization", "t"}, {"X-Super-Properties", "s"}, {"Accept-Language", "l"},
		{"X-Discord-Locale", "en-US"}, {"X-Discord-Timezone", "z"}, {"X-Debug-Options", "bugReporterEnabled"},
	}
	tests := []struct {
		name string
		spec headerSpec
		want string
	}{
		{"api get", headerSpec{kind: kindXHR, method: "GET", url: mustURL("https://discord.com/api/v9/users/@me"), author: api, cookie: "a=b"},
			"sec-ch-ua-platform,authorization,x-debug-options,accept-language,sec-ch-ua,sec-ch-ua-mobile,x-discord-timezone,x-super-properties,x-discord-locale,user-agent,accept,sec-fetch-site,sec-fetch-mode,sec-fetch-dest,referer,accept-encoding,cookie,priority"},
		{"api post json", headerSpec{kind: kindXHR, method: "POST", url: mustURL("https://discord.com/api/v9/channels/1/messages"), author: append([]field{{"Content-Type", "application/json"}}, api...)},
			"sec-ch-ua-platform,authorization,x-debug-options,accept-language,sec-ch-ua,sec-ch-ua-mobile,x-discord-timezone,x-super-properties,x-discord-locale,user-agent,content-type,accept,origin,sec-fetch-site,sec-fetch-mode,sec-fetch-dest,referer,accept-encoding,priority"},
		{"absolute xhr", headerSpec{kind: kindXHR, method: "GET", url: mustURL("https://discord.com/assets/version.stable.json")},
			"sec-ch-ua-platform,user-agent,sec-ch-ua,sec-ch-ua-mobile,accept,sec-fetch-site,sec-fetch-mode,sec-fetch-dest,referer,accept-encoding,accept-language,priority"},
		{"cross-site image", headerSpec{kind: kindImage, method: "GET", url: mustURL("https://cdn.discordapp.com/avatars/1/a.webp"), cookie: "__cf_bm=x"},
			"sec-ch-ua-platform,user-agent,sec-ch-ua,sec-ch-ua-mobile,accept,sec-fetch-site,sec-fetch-mode,sec-fetch-dest,sec-fetch-storage-access,referer,accept-encoding,accept-language,cookie,priority"},
		{"font", headerSpec{kind: kindFont, method: "GET", url: mustURL("https://discord.com/assets/a.woff2")},
			"origin,sec-ch-ua-platform,user-agent,sec-ch-ua,sec-ch-ua-mobile,accept,sec-fetch-site,sec-fetch-mode,sec-fetch-dest,referer,accept-encoding,accept-language,priority"},
		{"audio", headerSpec{kind: kindAudio, method: "GET", url: mustURL("https://cdn.discordapp.com/attachments/1/2/a.ogg"), cookie: "__cf_bm=x", rangeHeader: "bytes=0-"},
			"sec-ch-ua-platform,accept-encoding,user-agent,sec-ch-ua,sec-ch-ua-mobile,accept,sec-fetch-site,sec-fetch-mode,sec-fetch-dest,sec-fetch-storage-access,referer,accept-language,cookie,range,priority"},
		{"navigation", headerSpec{kind: kindNavigate, method: "GET", url: mustURL("https://discord.com/app")},
			"upgrade-insecure-requests,user-agent,accept,sec-fetch-site,sec-fetch-mode,sec-fetch-user,sec-fetch-dest,accept-encoding,accept-language,priority"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := strings.Join(names(browserHeaders(id, tt.spec)), ",")
			if got != tt.want {
				t.Errorf("order:\n got %s\nwant %s", got, tt.want)
			}
		})
	}
}

func startAPI(t *testing.T, h stdhttp.HandlerFunc) *Client {
	t.Helper()
	ts := httptest.NewUnstartedServer(h)
	ts.EnableHTTP2 = true
	ts.TLS = &tls.Config{NextProtos: []string{"h2", "http/1.1"}}
	ts.StartTLS()
	t.Cleanup(ts.Close)
	addr := ts.Listener.Addr().String()
	d := &net.Dialer{}
	c, err := New(testIdentity(t), Options{
		InsecureSkipVerify: true,
		Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
			return d.DialContext(ctx, network, addr)
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestDoSendsAPIHeadersOverHTTP2(t *testing.T) {
	var got *stdhttp.Request
	c := startAPI(t, func(w stdhttp.ResponseWriter, r *stdhttp.Request) {
		got = r
		w.Header().Set("Set-Cookie", "__dcfduid=abc; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=3600")
		_, _ = w.Write([]byte(`{"id":"1"}`))
	})
	c.SetToken("tok")
	c.id.SetLocale("ja")
	ctx := t.Context()
	resp, err := c.Do(ctx, &Request{Method: "GET", Path: "/users/@me?b=2&a=1"})
	if err != nil {
		t.Fatal(err)
	}
	if got.ProtoMajor != 2 || got.URL.RawQuery != "b=2&a=1" || got.URL.Path != "/api/v9/users/@me" {
		t.Fatalf("request = %s %s %s", got.Proto, got.URL.Path, got.URL.RawQuery)
	}
	for k, v := range map[string]string{
		"Authorization": "tok", "X-Discord-Locale": "ja", "X-Discord-Timezone": "Europe/Bratislava",
		"X-Debug-Options": "bugReporterEnabled", "Sec-Fetch-Site": "same-origin", "Referer": "https://discord.com/channels/@me",
		"Accept-Language": "sk,sk-SK;q=0.9,en;q=0.8",
	} {
		if g := got.Header.Get(k); g != v {
			t.Errorf("%s = %q, want %q", k, g, v)
		}
	}
	if got.Header.Get("Origin") != "" {
		t.Error("GET carries Origin")
	}
	var v struct{ ID string }
	if err := resp.Decode(&v); err != nil || v.ID != "1" {
		t.Fatalf("Decode = %v, %v", v, err)
	}
	if _, err := c.Do(ctx, &Request{Method: "POST", Path: "/channels/1/typing"}); err != nil {
		t.Fatal(err)
	}
	if got.Header.Get("Cookie") != "__dcfduid=abc" || got.ContentLength != 0 || got.Header.Get("Origin") != identity.Origin {
		t.Errorf("second request: cookie %q, length %d, origin %q", got.Header.Get("Cookie"), got.ContentLength, got.Header.Get("Origin"))
	}
	c.SetToken("")
	if _, err := c.Do(ctx, &Request{Method: "GET", Path: "/experiments"}); err != nil {
		t.Fatal(err)
	}
	if _, ok := got.Header["Authorization"]; ok {
		t.Error("Authorization sent without a token")
	}
	if err := c.id.SetInstallationID("", "current"); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Do(ctx, &Request{Method: "GET", Path: "/apex/experiments", Header: stdhttp.Header{"X-Installation-Id": {"captured"}}}); err != nil {
		t.Fatal(err)
	}
	if ids := got.Header.Values("X-Installation-ID"); len(ids) != 1 || ids[0] != "captured" {
		t.Errorf("installation headers = %q", ids)
	}
}

func TestRateLimitBuckets(t *testing.T) {
	var calls atomic.Int32
	c := startAPI(t, func(w stdhttp.ResponseWriter, r *stdhttp.Request) {
		n := calls.Add(1)
		w.Header().Set("X-RateLimit-Bucket", "abcd")
		w.Header().Set("X-RateLimit-Limit", "1")
		if n == 1 {
			w.Header().Set("X-RateLimit-Remaining", "0")
			w.Header().Set("X-RateLimit-Reset-After", "0.3")
			_, _ = w.Write([]byte(`{}`))
			return
		}
		w.Header().Set("X-RateLimit-Remaining", "0")
		w.Header().Set("X-RateLimit-Reset-After", "0.2")
		_, _ = w.Write([]byte(`{}`))
	})
	ctx := t.Context()
	if _, err := c.Do(ctx, &Request{Method: "GET", Path: "/channels/111111111111111111/messages"}); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	if _, err := c.Do(ctx, &Request{Method: "GET", Path: "/channels/111111111111111111/messages"}); err != nil {
		t.Fatal(err)
	}
	if waited := time.Since(start); waited < 250*time.Millisecond {
		t.Errorf("exhausted bucket did not hold the request back (waited %v)", waited)
	}
	start = time.Now()
	if _, err := c.Do(ctx, &Request{Method: "GET", Path: "/channels/222222222222222222/messages"}); err != nil {
		t.Fatal(err)
	}
	if waited := time.Since(start); waited > 150*time.Millisecond {
		t.Errorf("a different channel shared the bucket state (waited %v)", waited)
	}
	short, cancel := context.WithTimeout(ctx, 50*time.Millisecond)
	defer cancel()
	if _, err := c.Do(short, &Request{Method: "GET", Path: "/channels/222222222222222222/messages"}); err == nil {
		t.Error("request on an exhausted bucket ignored the context deadline")
	}
}

func TestGlobal429(t *testing.T) {
	var calls atomic.Int32
	c := startAPI(t, func(w stdhttp.ResponseWriter, r *stdhttp.Request) {
		if calls.Add(1) == 1 {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("X-RateLimit-Global", "true")
			w.WriteHeader(stdhttp.StatusTooManyRequests)
			_, _ = w.Write([]byte(`{"message":"You are being rate limited.","retry_after":0.25,"global":true,"code":0}`))
			return
		}
		_, _ = w.Write([]byte(`{}`))
	})
	ctx := t.Context()
	resp, err := c.Do(ctx, &Request{Method: "GET", Path: "/users/@me"})
	apiErr, ok := err.(*APIError)
	if !ok || resp == nil || apiErr.Status != 429 || !apiErr.Global || apiErr.RetryAfter != 250*time.Millisecond {
		t.Fatalf("Do = %v, %#v", resp, err)
	}
	if calls.Load() != 1 {
		t.Fatalf("429 was retried: %d calls", calls.Load())
	}
	start := time.Now()
	if _, err := c.Do(ctx, &Request{Method: "GET", Path: "/gateway"}); err != nil {
		t.Fatal(err)
	}
	if waited := time.Since(start); waited < 200*time.Millisecond {
		t.Errorf("global limit not honoured (waited %v)", waited)
	}
}

func TestAPIErrorDecoding(t *testing.T) {
	hdr := func(kv ...string) stdhttp.Header {
		h := stdhttp.Header{}
		for i := 0; i < len(kv); i += 2 {
			h.Set(kv[i], kv[i+1])
		}
		return h
	}
	e := newAPIError(400, hdr("Content-Type", "application/json"), []byte(`{"message":"Invalid Form Body","code":50035,"errors":{"content":{"_errors":[{"code":"BASE_TYPE_REQUIRED"}]}}}`))
	if e.Code != 50035 || e.Message != "Invalid Form Body" || !strings.Contains(string(e.Errors), "BASE_TYPE_REQUIRED") {
		t.Errorf("form error = %+v", e)
	}
	e = newAPIError(400, hdr("Content-Type", "application/json"), []byte(`{"captcha_key":["captcha-required"],"captcha_sitekey":"site","captcha_service":"hcaptcha","captcha_rqdata":"rq","captcha_rqtoken":"tok","captcha_session_id":"sess","should_serve_invisible":true,"user_flow":"login"}`))
	if !e.IsCaptcha() || e.CaptchaSitekey != "site" || e.CaptchaRqtoken != "tok" || e.CaptchaSessionID != "sess" || !e.ShouldServeInvisible || e.UserFlow != "login" {
		t.Errorf("captcha error = %+v", e)
	}
	e = newAPIError(429, hdr("Content-Type", "application/json", "Retry-After", "3", "X-RateLimit-Scope", "shared"), []byte(`{"message":"You are being rate limited.","retry_after":2.5,"global":false}`))
	if e.RetryAfter != 3*time.Second || e.Global || e.Scope != "shared" {
		t.Errorf("rate limit error = %+v", e)
	}
	e = newAPIError(429, hdr("Retry-After", "4"), nil)
	if e.RetryAfter != 4*time.Second {
		t.Errorf("header-only delay = %v, want 4s", e.RetryAfter)
	}
	e = newAPIError(429, hdr("Retry-After", "0"), []byte(`{"retry_after":0.25}`))
	if e.RetryAfter != 250*time.Millisecond {
		t.Errorf("body fallback delay = %v, want 250ms", e.RetryAfter)
	}
	e = newAPIError(403, hdr("Content-Type", "text/html; charset=UTF-8", "Server", "cloudflare", "Cf-Ray", "a1b2-FRA"), []byte(`<!DOCTYPE html><html><head><title>Attention Required! | Cloudflare</title></head></html>`))
	if !e.Cloudflare || e.Message != "Attention Required! | Cloudflare" || e.CloudflareRay != "a1b2-FRA" {
		t.Errorf("cloudflare error = %+v", e)
	}
	e = newAPIError(429, hdr("Content-Type", "text/html", "Server", "cloudflare"), []byte(`<html><title>Error 1015</title></html>`))
	if !e.Cloudflare || !e.Global {
		t.Errorf("cloudflare 429 = %+v", e)
	}
}

func TestMediaHandlerAllowlist(t *testing.T) {
	c, err := New(testIdentity(t), Options{Dial: func(context.Context, string, string) (net.Conn, error) {
		return nil, net.ErrClosed
	}})
	if err != nil {
		t.Fatal(err)
	}
	h := c.MediaHandler(t.TempDir())
	tests := []struct {
		path string
		want int
	}{
		{"/dmedia/evil.example/a.png", stdhttp.StatusForbidden},
		{"/dmedia/static.klipy.com.evil.example/a.webm", stdhttp.StatusForbidden},
		{"/dmedia/static.klipy.com/api/search?q=test", stdhttp.StatusForbidden},
		{"/dmedia/static.klipy.com/media/main.html?x=.gif", stdhttp.StatusForbidden},
		{"/dmedia/media.giphy.com/media/../x.webp", stdhttp.StatusForbidden},
		{"/dmedia/media.tenor.com/gifs/a.svg", stdhttp.StatusForbidden},
		{"/dmedia/media.tenor.com/gifs/a.gif", stdhttp.StatusBadGateway},
		{"/dmedia/media.giphy.com/media/a/giphy.webp", stdhttp.StatusBadGateway},
		{"/dmedia/discord.com/api/v9/users/@me", stdhttp.StatusForbidden},
		{"/dmedia/cdn.discordapp.com.evil.example/a.png", stdhttp.StatusForbidden},
		{"/dmedia/cdn.discordapp.com/../x", stdhttp.StatusForbidden},
		{"/dmedia/cdn.discordapp.com/avatars/1/a.webp", stdhttp.StatusBadGateway},
		{"/dmedia/media.discordapp.net/attachments/1/2/a.png", stdhttp.StatusBadGateway},
		{"/dmedia/images-ext-2.discordapp.net/external/x/a.png", stdhttp.StatusBadGateway},
		{"/dmedia/discord.com/assets/a.svg", stdhttp.StatusBadGateway},
		{"/dmedia/discord.com/stickers/123456789012345678.json", stdhttp.StatusBadGateway},
		{"/dmedia/discord.com/stickers/abc.json", stdhttp.StatusForbidden},
		{"/dmedia/discord.com/stickers/123.json/extra", stdhttp.StatusForbidden},
		{"/dmedia/discord.com/stickers/123.html", stdhttp.StatusForbidden},
	}
	for _, tt := range tests {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", tt.path, nil))
		if rec.Code != tt.want {
			t.Errorf("GET %s = %d, want %d", tt.path, rec.Code, tt.want)
		}
	}
}

func TestCookieSameSite(t *testing.T) {
	j, err := newCookieJar("", time.Now)
	if err != nil {
		t.Fatal(err)
	}
	d := mustURL("https://discord.com/api/v9/x")
	cdn := mustURL("https://cdn.discordapp.com/a.png")
	_ = j.setCookies(d, []string{"lax=1; Path=/; Secure; SameSite=Lax", "none=2; Domain=.discord.com; Path=/; Secure; SameSite=None"}, contextSameSite)
	_ = j.setCookies(cdn, []string{"__cf_bm=3; Domain=.discordapp.com; Path=/; Secure; SameSite=None", "laxcdn=4; Path=/; Secure; SameSite=Lax"}, contextCrossSite)
	if got := j.header(d, contextSameSite); got != "lax=1; none=2" {
		t.Errorf("discord.com cookies = %q", got)
	}
	if got := j.header(cdn, contextCrossSite); got != "__cf_bm=3" {
		t.Errorf("cdn cookies = %q", got)
	}
	if slices.ContainsFunc(j.all(), func(c storedCookie) bool { return c.Name == "laxcdn" }) {
		t.Error("stored a Lax cookie set from a cross-site response")
	}
}

func TestGiftCodePaths(t *testing.T) {
	for _, path := range []string{
		"/entitlements/gift-codes/private",
		"/entitlements/gift-codes/private/redeem",
		"/users/@me/entitlements/gift-codes/private",
	} {
		key, major := routeKey("POST", path)
		other, _ := routeKey("POST", strings.Replace(path, "private", "different", 1))
		if key != other || major != "" || strings.Contains(key, "private") {
			t.Errorf("per-code rate bucket %q, major %q", key, major)
		}
		u := &url.URL{Scheme: "https", Host: "discord.com", Path: "/api/v9" + path}
		if strings.Contains(redactURL(u), "private") || strings.Contains(diagnosticPath(path+"?code=private"), "private") {
			t.Error("transport diagnostic exposed a gift code")
		}
	}
}

func TestSafetyPaths(t *testing.T) {
	for _, path := range []string{
		"/family-center/private/settings-and-consents", "/family-center/private/restricted-schedule/rules/bedtime",
		"/age-verification/incode/session", "/safety-hub/request-review/private", "/users/@me/linked-users",
		"/users/@me/parental-consent/warning", "/%66amily-center/private/activity",
	} {
		u := &url.URL{Scheme: "https", Host: "discord.com", Path: "/api/v9" + path}
		if redactURL(u) != "https://discord.com/[redacted]" || diagnosticPath(path+"?id=private") != "/[redacted]" {
			t.Error("transport diagnostic exposed a private route")
		}
	}
	c := Client{apiBase: &url.URL{Scheme: "https", Host: "discord.com"}}
	if _, err := c.apiURL(&Request{Path: "/family-center/private/%zz"}); err == nil || strings.Contains(err.Error(), "family-center") {
		t.Fatal("invalid URL exposed a private path")
	}
}

func TestPremiumGroupPaths(t *testing.T) {
	for _, path := range []string{
		"/referrals/private", "/users/@me/referrals/private",
		"/users/@me/premium-group/invites/private",
		"/users/@me/billing/subscriptions/private/eligible-users",
		"/users/@me/billing/subscriptions/private/members/other/invite",
	} {
		u := &url.URL{Scheme: "https", Host: "discord.com", Path: "/api/v9" + path}
		if strings.Contains(redactURL(u), "private") || strings.Contains(diagnosticPath(path+"?search_query=private"), "private") {
			t.Error("transport diagnostic exposed a private membership")
		}
	}
}

func TestRouteKey(t *testing.T) {
	r1, m1 := routeKey("GET", "/channels/111111111111111111/messages/333333333333333333")
	r2, m2 := routeKey("GET", "/channels/222222222222222222/messages/444444444444444444?x=1")
	if r1 != r2 || m1 == m2 || r1 != "GET /channels/:major/messages/:id" {
		t.Errorf("routeKey: %q %q / %q %q", r1, m1, r2, m2)
	}
	r3, _ := routeKey("PUT", "/channels/111111111111111111/messages/333333333333333333/reactions/%F0%9F%91%8D/@me")
	if r3 != "PUT /channels/:major/messages/:id/reactions/*" {
		t.Errorf("reaction route = %q", r3)
	}
}
