package app

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

const handoffPayload = `{"cmd":"BROWSER_HANDOFF","nonce":"n","args":{"handoffToken":"one-time","fingerprint":"f"}}`

func waitingServer() (*gameRPCServer, *browserLogin) {
	login := &browserLogin{key: "key", tokens: make(chan string, 1), cancel: func() {}}
	server := &gameRPCServer{core: &Core{log: slog.New(slog.NewTextHandler(io.Discard, nil))}}
	server.login.Store(login)
	return server, login
}

func handoffRequest(method, target, origin, body string) *http.Request {
	r := httptest.NewRequest(method, "http://127.0.0.1:6463"+target, strings.NewReader(body))
	if origin != "" {
		r.Header.Set("Origin", origin)
	}
	return r
}

func TestBrowserLoginPost(t *testing.T) {
	for _, tc := range []struct {
		name, origin, body string
		waiting            bool
		status             int
		token              bool
	}{
		{"answer", "https://discord.com", handoffPayload, true, http.StatusOK, true},
		{"other site", "https://example.org", handoffPayload, true, http.StatusForbidden, false},
		{"no origin", "", handoffPayload, true, http.StatusForbidden, false},
		{"not asked for", "https://discord.com", handoffPayload, false, http.StatusOK, false},
		{"other command", "https://discord.com", `{"cmd":"AUTHORIZE","nonce":"n","args":{}}`, true, http.StatusOK, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server, login := waitingServer()
			if !tc.waiting {
				server.login.Store(nil)
			}
			w := httptest.NewRecorder()
			server.ServeHTTP(w, handoffRequest(http.MethodPost, "/rpc?v=1", tc.origin, tc.body))
			if w.Code != tc.status {
				t.Fatalf("status = %d, want %d", w.Code, tc.status)
			}
			if got := len(login.tokens) == 1; got != tc.token {
				t.Fatalf("token received = %t, want %t", got, tc.token)
			}
			if refused := strings.Contains(w.Body.String(), `"ERROR"`); tc.status == http.StatusOK && refused == tc.token {
				t.Errorf("reply = %s", w.Body)
			}
		})
	}
}

func TestBrowserLoginRedirect(t *testing.T) {
	for callback, want := range map[string]string{
		"https://discord.com/handoff?done=true": "https://discord.com/handoff?done=true",
		"https://example.org/handoff":           "https://discord.com",
		"https://discord.com@example.org/":      "https://discord.com",
	} {
		server, login := waitingServer()
		w := httptest.NewRecorder()
		query := url.Values{"v": {"1"}, "payload": {handoffPayload}, "callback": {callback}}
		server.ServeHTTP(w, handoffRequest(http.MethodGet, "/rpc?"+query.Encode(), "", ""))
		if got := w.Header().Get("Location"); got != want {
			t.Errorf("callback %q redirects to %q, want %q", callback, got, want)
		}
		if token := <-login.tokens; token != "one-time" {
			t.Errorf("token = %q", token)
		}
	}
}

func TestBrowserLoginRefusesOtherHosts(t *testing.T) {
	server, login := waitingServer()
	r := handoffRequest(http.MethodPost, "/rpc?v=1", "https://discord.com", handoffPayload)
	r.Host = "rebound.example.org:6463"
	w := httptest.NewRecorder()
	server.ServeHTTP(w, r)
	if w.Code != http.StatusForbidden || len(login.tokens) != 0 {
		t.Fatalf("status = %d, tokens = %d", w.Code, len(login.tokens))
	}
}
