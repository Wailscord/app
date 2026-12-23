package httpx

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	stdhttp "net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/androidhost"
	"github.com/Wailscord/app/internal/discord/identity"
)

type phoneHost struct {
	network *androidhost.Network
	request androidhost.NetworkRequest
	upload  strings.Builder
	head    string
	body    string
	shut    int
	cancels int
}

func (h *phoneHost) Open(r androidhost.NetworkRequest) error {
	h.request = r
	h.upload.Reset()
	p := make([]byte, 8)
	for n := h.network.Upload(r.ID, p, true); n >= 0; n = h.network.Upload(r.ID, p, false) {
		h.upload.Write(p[:n])
	}
	h.network.Event(r.ID, []byte(h.head))
	return nil
}

func (h *phoneHost) Read(_ int64, p []byte) int {
	if h.body == "" {
		return -1
	}
	n := copy(p, h.body)
	h.body = h.body[n:]
	return n
}

func (h *phoneHost) Send(int64, []byte, bool) bool { return h.shut == 0 }

func (h *phoneHost) Shut(_ int64, code int, _ string) error {
	h.shut = code
	return nil
}

func (h *phoneHost) Cancel(int64) { h.cancels++ }

func startPhone(t *testing.T) (*Client, *phoneHost) {
	t.Helper()
	build := identity.Pinned
	build.HostVersion = "359.24"
	id, err := identity.New(build, identity.Options{Host: &identity.Host{
		OSVersion: "16", PreferredLanguages: []string{"en-US"}, Timezone: "Europe/Bratislava",
		Phone: &identity.Phone{Device: "malachite", Model: "24095PCADG", SDK: "36", Installer: "com.android.vending"},
	}})
	if err != nil {
		t.Fatal(err)
	}
	c, err := New(id, Options{})
	if err != nil {
		t.Fatal(err)
	}
	h := &phoneHost{head: `{"status":200,"headers":[]}`}
	h.network = androidhost.NewNetwork(h)
	m := &mobile{h.network}
	c.transport, c.plain.Transport = m, m.plain(Options{})
	if err := c.jar.setCookies(mustURL("https://discord.com/"), []string{"a=1; Domain=discord.com; Path=/", "b=2; Domain=discord.com; Path=/"}, contextSameSite); err != nil {
		t.Fatal(err)
	}
	return c, h
}

func headerNames(r androidhost.NetworkRequest) string {
	out := make([]string, len(r.Headers))
	for i, f := range r.Headers {
		out[i] = f[0]
	}
	return strings.Join(out, ",")
}

func TestMobileAPIHeaders(t *testing.T) {
	c, h := startPhone(t)
	c.SetToken("tok")
	if err := errors.Join(c.id.SetFingerprint("print"), c.id.SetInstallationID("", "install")); err != nil {
		t.Fatal(err)
	}
	c.SetDiscordTC("tc")
	const common = "Authorization,X-Super-Properties,X-Fingerprint,X-Installation-ID,X-Discord-Locale,X-Discord-Timezone,X-Debug-Options,X-Discord-TC"
	for _, tt := range []struct {
		name, want, body string
		request          Request
		length           int64
		upload           bool
	}{
		{name: "without a body", want: common + ",Cookie", request: Request{Method: "GET", Path: "/users/@me", Header: stdhttp.Header{"Referer": {"x"}}}},
		{name: "with a body", want: "Content-Type," + common + ",Cookie", request: Request{Method: "POST", Path: "/channels/1/messages", JSON: map[string]int{"a": 1}},
			body: `{"a":1}`, length: 7, upload: true},
		{name: "empty post", want: common + ",Cookie", request: Request{Method: "POST", Path: "/channels/1/typing"}, upload: true},
		{name: "multipart", want: common + ",Content-Type,Cookie",
			request: Request{Method: "POST", Path: "/channels/1/messages", Body: strings.NewReader("--x--"), ContentType: "multipart/form-data; boundary=x"},
			body:    "--x--", length: 5, upload: true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := c.Do(t.Context(), &tt.request); err != nil {
				t.Fatal(err)
			}
			r := h.request
			if got := headerNames(r); got != tt.want {
				t.Errorf("headers = %s\nwant %s", got, tt.want)
			}
			if h.upload.String() != tt.body || r.Length != tt.length || r.Upload != tt.upload || !r.Cache {
				t.Errorf("body %q, length %d, upload %t, cache %t", h.upload.String(), r.Length, r.Upload, r.Cache)
			}
			if got := r.Headers[slices.IndexFunc(r.Headers, func(f [2]string) bool { return f[0] == "Cookie" })][1]; got != "a=1; b=2" {
				t.Errorf("Cookie = %q", got)
			}
		})
	}
}

func TestMobileMediaHeaders(t *testing.T) {
	c, h := startPhone(t)
	media := c.MediaHandler(t.TempDir())
	for _, tt := range []struct{ path, span, want string }{
		{"cdn.discordapp.com/avatars/1/a.webp", "", ""},
		{"cdn.discordapp.com/attachments/1/2/a.mp4", "", ""},
		{"cdn.discordapp.com/attachments/1/2/a.mp4", "bytes=4-", "Range"},
		{"media.tenor.com/a/b.mp4", "bytes=0-", "Range"},
		{"media.tenor.com/a/b.gif", "", ""},
		{"discord.com/assets/a.svg", "", "Cookie"},
	} {
		h.head, h.body = `{"status":200,"headers":[["content-length","5"],["content-type","image/webp"]]}`, "bytes"
		r := httptest.NewRequest("GET", MediaPrefix+tt.path, nil)
		if tt.span != "" {
			r.Header.Set("Range", tt.span)
		}
		w := httptest.NewRecorder()
		media.ServeHTTP(w, r)
		if got := headerNames(h.request); got != tt.want || w.Body.String() != "bytes" || w.Header().Get("Content-Length") != "5" {
			t.Errorf("%s %q: headers %q, body %q, %v; want headers %q", tt.path, tt.span, got, w.Body, w.Header(), tt.want)
		}
		if tt.span != "" && (h.request.Headers[0][1] != tt.span || h.request.Cache) {
			t.Errorf("%s: range %q, cache %t", tt.path, h.request.Headers[0][1], h.request.Cache)
		}
	}
}

func TestMobileFetch(t *testing.T) {
	c, h := startPhone(t)
	h.head = `{"status":302,"headers":[["location","/next"],["set-cookie","c=3; Domain=discord.com; Path=/; Secure"]]}`
	header := stdhttp.Header{"Sec-Fetch-Mode": {"navigate"}, "Accept": {"text/html"}, "User-Agent": {"Mozilla/5.0"}}
	resp, err := c.Fetch(t.Context(), "GET", "https://discord.com/app", header, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if next, err := resp.Location(); err != nil || next.String() != "https://discord.com/next" || resp.StatusCode != 302 {
		t.Errorf("redirect = %d to %v, %v", resp.StatusCode, next, err)
	}
	if got := headerNames(h.request); got != "Cookie" {
		t.Errorf("headers = %q", got)
	}
	if got := c.jar.header(mustURL("https://discord.com/"), contextSameSite); got != "a=1; b=2; c=3" {
		t.Errorf("cookies = %q", got)
	}

	h.head = `{"status":200,"headers":[]}`
	const slot = "https://uploads.discordapp.net/file?key=1"
	if err := c.PutSignedFile(t.Context(), slot, io.MultiReader(strings.NewReader("0123456789 and more")), 10); err != nil {
		t.Fatal(err)
	}
	if got := headerNames(h.request); got != "Content-Type" || h.upload.String() != "0123456789" || h.request.Length != 10 || h.request.Cache {
		t.Errorf("signed upload: headers %q, body %q, length %d, cache %t", got, h.upload.String(), h.request.Length, h.request.Cache)
	}
}

func TestMobileWebSocket(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, h := startPhone(t)
		h.head = `{"status":101,"headers":[["Set-Cookie","c=3; Domain=discord.com; Path=/; Secure"]]}`
		ws, err := c.DialWebSocket(t.Context(), "wss://gateway.discord.gg:8443/?v=9")
		if err != nil {
			t.Fatal(err)
		}
		if r := h.request; !r.Socket || r.URL != "https://gateway.discord.gg:8443/?v=9" || headerNames(r) != "Origin" || r.Headers[0][1] != "https://discord.com" {
			t.Errorf("request = %+v", r)
		}
		if err := ws.WriteMessage([]byte("hi"), false); err != nil {
			t.Error(err)
		}
		if err := ws.Close(0, ""); err != nil || h.shut != closeNormal {
			t.Errorf("Close = %v with code %d", err, h.shut)
		}
		if err := ws.WriteMessage([]byte("late"), false); !errors.Is(err, net.ErrClosed) {
			t.Errorf("WriteMessage after Close = %v", err)
		}
		event, err := json.Marshal(map[string]any{"code": 4009, "reason": "expired"})
		if err != nil {
			t.Fatal(err)
		}
		h.network.Event(h.request.ID, event)
		_, _, err = ws.ReadMessage()
		if closed, ok := errors.AsType[*CloseError](err); !ok || closed.Code != 4009 || closed.Reason != "expired" {
			t.Errorf("ReadMessage = %v", err)
		}

		if ws, err = c.DialWebSocket(t.Context(), "wss://remote.discord.com/?v=2"); err != nil {
			t.Fatal(err)
		}
		if got := headerNames(h.request); got != "Cookie,origin" || h.request.Headers[1][1] != "https://remote.discord.com" {
			t.Errorf("headers = %q", h.request.Headers)
		}
		_ = ws.Close(1000, "")
		time.Sleep(closeTimeout)
		synctest.Wait()
		if _, _, err := ws.ReadMessage(); !errors.Is(err, net.ErrClosed) || h.cancels != 1 {
			t.Errorf("ReadMessage without an answer to Close = %v after %d cancels", err, h.cancels)
		}

		h.head = `{"status":403,"headers":[]}`
		if _, err := c.DialWebSocket(t.Context(), "wss://gateway.discord.gg/"); err == nil || !strings.Contains(err.Error(), "403") {
			t.Errorf("refused handshake = %v", err)
		}
	})
}
