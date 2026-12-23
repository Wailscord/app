package session

import (
	"context"
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"errors"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

type providerLink struct {
	scope     requestScope
	sessionID string
	state     string
	expires   time.Time
}

var errProviderLink = errors.New("could not start account authorization")

var providerEndpoints = map[string][]string{
	"github":  {"github.com/login/oauth/authorize"},
	"reddit":  {"www.reddit.com/api/v1/authorize", "www.reddit.com/api/v1/authorize.compact"},
	"roblox":  {"apis.roblox.com/oauth/v1/authorize"},
	"spotify": {"accounts.spotify.com/authorize"},
	"twitch":  {"id.twitch.tv/oauth2/authorize"},
	"youtube": {"accounts.google.com/o/oauth2/auth", "accounts.google.com/o/oauth2/v2/auth"},
}

var providerSites = map[string][]string{
	"amazon-music": {"amazon.com"},
	"battlenet":    {"battle.net"},
	"bluesky":      nil,
	"bungie":       {"bungie.net"},
	"ebay":         {"ebay.com"},
	"epicgames":    {"epicgames.com"},
	"facebook":     {"facebook.com"},
	"letterboxd":   {"letterboxd.com"},
	"paypal":       {"paypal.com"},
	"riotgames":    {"riotgames.com"},
	"steam":        {"steamcommunity.com"},
	"twitter":      {"twitter.com", "x.com"},
}

func knownProvider(provider string) bool {
	_, site := providerSites[provider]
	return site || len(providerEndpoints[provider]) != 0
}

func onSite(host string, sites []string) bool {
	return slices.ContainsFunc(sites, func(site string) bool { return host == site || strings.HasSuffix(host, "."+site) })
}

func publicHost(host string) bool {
	dot := strings.LastIndexByte(host, '.')
	if dot <= 0 || net.ParseIP(host) != nil {
		return false
	}
	switch top := host[dot+1:]; top {
	case "", "local", "localhost", "internal", "lan", "home", "arpa", "onion":
		return false
	default:
		return top[0] < '0' || top[0] > '9'
	}
}

func siteDestination(provider string, u *url.URL) (string, bool) {
	host := strings.ToLower(u.Hostname())
	if u.Port() != "" || provider == "bluesky" && !publicHost(host) || provider != "bluesky" && !onSite(host, providerSites[provider]) {
		return "", false
	}
	q, err := url.ParseQuery(u.RawQuery)
	if err != nil || len(q["state"]) > 1 {
		return "", false
	}
	if redirect := q.Get("redirect_uri"); redirect != "" && !strings.HasPrefix(redirect, "https://discord.com/") {
		return "", false
	}
	state := q.Get("state")
	if provider == "steam" && state == "" {
		if back, err := url.Parse(q.Get("openid.return_to")); err == nil {
			state = back.Query().Get("state")
		}
	}
	return state, true
}

func providerDestination(provider, raw string) (string, bool) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || strings.ContainsAny(raw, "#\\\r\n\t ") {
		return "", false
	}
	if _, site := providerSites[provider]; site {
		return siteDestination(provider, u)
	}
	if u.RawPath != "" || !slices.Contains(providerEndpoints[provider], u.Host+u.Path) {
		return "", false
	}
	q, err := url.ParseQuery(u.RawQuery)
	if err != nil || len(q["state"]) != 1 || strings.TrimSpace(q.Get("state")) == "" || len(q["redirect_uri"]) != 1 ||
		len(q["client_id"]) != 1 || strings.TrimSpace(q.Get("client_id")) == "" {
		return "", false
	}
	if (provider != "github" || q.Has("response_type")) && (len(q["response_type"]) != 1 || q.Get("response_type") != "code") {
		return "", false
	}
	redirect := q.Get("redirect_uri")
	for _, prefix := range []string{"", "/api", "/api/v9", "/api/v10"} {
		base := "https://discord.com" + prefix + "/connections/" + provider
		if redirect == base || redirect == base+"/callback" {
			return q.Get("state"), true
		}
	}
	return "", false
}

func (s *Session) providerCurrentLocked(link *providerLink) bool {
	if !s.ready.Load() || !s.requestCurrentLocked(link.scope) {
		return false
	}
	var current string
	id, _ := s.st.ReadyField("session_id")
	return json.Unmarshal(id, &current) == nil && current == link.sessionID
}

func (s *Session) OpenProviderConnection(ctx context.Context, account snowflake.ID, sessionID, authHash, provider, handle string, launch func(string) error) error {
	if !knownProvider(provider) || (provider == "bluesky") != (handle != "") || len(handle) > 256 || account == 0 || sessionID == "" || authHash == "" {
		return errProviderLink
	}
	scope, err := s.captureRequestScope()
	var current string
	if err != nil || scope.userID != account.String() || json.Unmarshal(scope.authSession, &current) != nil || authHash != current {
		return ErrNotLoggedIn
	}
	link := &providerLink{scope: scope, sessionID: sessionID}
	s.mu.Lock()
	if !s.providerCurrentLocked(link) {
		s.mu.Unlock()
		return ErrNotLoggedIn
	}
	if s.providerLinks == nil {
		s.providerLinks = make(map[string]*providerLink)
	}
	s.providerLinks[provider] = link
	s.mu.Unlock()

	state, destination := s.providerAuthorization(ctx, scope, provider, handle)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.providerLinks[provider] != link {
		return context.Canceled
	}
	if destination == "" || ctx.Err() != nil || !s.providerCurrentLocked(link) || launch(destination) != nil {
		delete(s.providerLinks, provider)
		return errProviderLink
	}
	link.state, link.expires = state, time.Now().Add(10*time.Minute)
	return nil
}

func (s *Session) providerAuthorization(ctx context.Context, scope requestScope, provider, handle string) (string, string) {
	var query url.Values
	if handle != "" {
		query = url.Values{"handle": {handle}}
	}
	raw, _, err := s.requestForScope(ctx, scope, http.MethodGet, rest.Endpoints.ConnectionsAuthorize(provider), query, nil, RequestOptions{})
	var result struct {
		URL string `json:"url"`
	}
	if err != nil || jsonv2.Unmarshal(raw, &result) != nil {
		return "", ""
	}
	state, ok := providerDestination(provider, result.URL)
	if !ok {
		return "", ""
	}
	return state, result.URL
}

func (s *Session) providerCallback(raw json.RawMessage) {
	var cb struct {
		Provider string            `json:"provider"`
		State    string            `json:"state"`
		Code     string            `json:"code"`
		OpenID   map[string]string `json:"openid_params"`
	}
	if jsonv2.Unmarshal(raw, &cb) != nil || strings.TrimSpace(cb.Code) == "" && (cb.Provider != "steam" || len(cb.OpenID) == 0) || cb.State == "" {
		return
	}
	s.mu.Lock()
	link := s.providerLinks[cb.Provider]
	if link == nil || link.expires.IsZero() || link.state != "" && link.state != cb.State {
		s.mu.Unlock()
		return
	}
	delete(s.providerLinks, cb.Provider)
	active := time.Now().Before(link.expires) && s.providerCurrentLocked(link)
	s.mu.Unlock()
	if !active {
		return
	}
	callback := map[string]any{"code": cb.Code, "state": cb.State, "friend_sync": cb.Provider == "facebook", "insecure": false}
	if cb.Provider == "steam" {
		callback["openid_params"] = cb.OpenID
	}
	body, err := json.Marshal(callback)
	if err != nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(link.scope.login, 10*time.Second)
		defer cancel()
		_, _, err := s.requestForScope(ctx, link.scope, http.MethodPost, rest.Endpoints.ConnectionsCallback(cb.Provider), nil, body, RequestOptions{})
		if err != nil && ctx.Err() == nil {
			s.log.Warn("provider callback failed", "provider", cb.Provider)
		}
	}()
}
