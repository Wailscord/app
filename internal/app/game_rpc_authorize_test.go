package app

import (
	"encoding/json"
	"net/url"
	"testing"
)

func TestPrivateRPCOrigin(t *testing.T) {
	for origin, want := range map[string]bool{
		"https://discord.com": true, "https://ptb.discord.com": true, "https://discordapp.com": true,
		"http://discord.com": false, "https://staging.discord.com": false, "https://discord.com.example.org": false,
		"https://evildiscord.com": false, "https://discord.com:8443": false, "https://a.b.discord.com": false, "null": false,
	} {
		if got := isPrivateRPCOrigin(origin); got != want {
			t.Errorf("isPrivateRPCOrigin(%q) = %t, want %t", origin, got, want)
		}
	}
}

func TestRPCAuthorizeArguments(t *testing.T) {
	program := &gameRPCClient{applicationID: 42}
	browser := &gameRPCClient{private: true}
	for _, tc := range []struct {
		name, raw string
		client    *gameRPCClient
		code      int
	}{
		{"own application", `{"client_id":"42","scopes":["identify","rpc"],"integration_type":1}`, program, 0},
		{"another application", `{"client_id":"43","scopes":["identify"]}`, program, 4007},
		{"program redirect", `{"client_id":"42","scopes":["identify"],"redirect_uri":"https://example.org"}`, program, 5000},
		{"implicit grant", `{"client_id":"43","scope":"identify","response_type":"token"}`, browser, 4002},
		{"browser redirect", `{"client_id":"43","scope":"identify email","response_type":"code","redirect_uri":"https://example.org/cb","state":"a&b","guild_id":null}`, browser, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			search, code, _ := tc.client.authorizeSearch(json.RawMessage(tc.raw))
			if code != tc.code {
				t.Fatalf("authorizeSearch() code = %d, want %d", code, tc.code)
			}
			if code != 0 {
				return
			}
			query, err := url.ParseQuery(search[1:])
			if err != nil {
				t.Fatal(err)
			}
			if tc.client.private && (query.Get("state") != "a&b" || query.Get("scope") != "identify email" || query.Has("guild_id")) {
				t.Errorf("browser search = %q", search)
			}
			if !tc.client.private && (query.Get("scope") != "identify rpc" || query.Get("integration_type") != "1") {
				t.Errorf("program search = %q", search)
			}
		})
	}
}

func TestRPCAuthorizationReply(t *testing.T) {
	program, browser := &gameRPCClient{applicationID: 42}, &gameRPCClient{private: true}
	const denied = "https://example.org/cb?error=access_denied&error_description=no"
	if data, message := browser.authorizationReply(denied); message != "" || data["location"] != denied {
		t.Errorf("browser refusal = %v, %q, want the redirect", data, message)
	}
	if data, message := program.authorizationReply(denied); data != nil || message != "OAuth2 Error: access_denied: no" {
		t.Errorf("program refusal = %v, %q", data, message)
	}
	data, message := program.authorizationReply("https://discord.com/oauth2/authorized?code=abc")
	if message != "" || data["code"] != "abc" || data["location"] != nil {
		t.Errorf("program grant = %v, %q, want only the code", data, message)
	}
	if _, message := browser.authorizationReply(""); message == "" {
		t.Error("a closed review reported a grant")
	}
}
