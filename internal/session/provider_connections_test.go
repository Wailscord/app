package session

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

const (
	twitchURL  = "https://id.twitch.tv/oauth2/authorize?client_id=client&response_type=code&state=state1&redirect_uri=https%3A%2F%2Fdiscord.com%2Fconnections%2Ftwitch"
	youtubeURL = "https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=https%3A%2F%2Fdiscord.com%2Fapi%2Fconnections%2Fyoutube%2Fcallback&state=state2&client_id=client&response_type=code"
	githubURL  = "https://github.com/login/oauth/authorize?client_id=client&state=gh&redirect_uri=https%3A%2F%2Fdiscord.com%2Fconnections%2Fgithub"
	spotifyURL = "https://accounts.spotify.com/authorize?client_id=client&response_type=code&state=sp&redirect_uri=https%3A%2F%2Fdiscord.com%2Fconnections%2Fspotify"
)

func TestCreatorDestination(t *testing.T) {
	for _, tc := range []struct{ provider, raw, state string }{
		{"twitch", twitchURL, "state1"},
		{"youtube", youtubeURL, "state2"},
		{"youtube", strings.Replace(youtubeURL, "api%2F", "api%2Fv9%2F", 1), "state2"},
		{"youtube", strings.Replace(youtubeURL, "/v2/", "/", 1), "state2"},
		{"github", githubURL, "gh"},
		{"github", githubURL + "&response_type=code", "gh"},
		{"github", githubURL + "&response_type=", ""},
		{"github", githubURL + "&response_type=token", ""},
		{"github", strings.Replace(githubURL, "github.com", "github.com:443", 1), ""},
		{"github", strings.Replace(githubURL, "github.com", "github.com.example", 1), ""},
		{"github", strings.Replace(githubURL, "login/oauth/authorize", "login", 1), ""},
		{"github", strings.Replace(githubURL, "connections%2Fgithub", "connections%2Fspotify", 1), ""},
		{"spotify", spotifyURL, "sp"},
		{"spotify", strings.Replace(spotifyURL, "&response_type=code", "", 1), ""},
		{"spotify", strings.Replace(spotifyURL, "accounts.spotify.com/authorize", "github.com/login/oauth/authorize", 1), ""},
		{"reddit", "https://www.reddit.com/api/v1/authorize?client_id=client&response_type=code&state=r&redirect_uri=https://discord.com/connections/reddit", "r"},
		{"reddit", "https://www.reddit.com/api/v1/authorize.compact?client_id=client&response_type=code&state=r&redirect_uri=https://discord.com/connections/reddit", "r"},
		{"roblox", "https://apis.roblox.com/oauth/v1/authorize?client_id=client&response_type=code&state=b&redirect_uri=https://discord.com/connections/roblox", "b"},
		{"twitch", twitchURL + "#fragment", ""},
		{"twitch", twitchURL + "&response_type=code", ""},
		{"twitch", strings.Replace(twitchURL, "client_id=client", "client_id=", 1), ""},
		{"twitch", strings.Replace(twitchURL, "authorize", "%61uthorize", 1), ""},
		{"youtube", twitchURL, ""},
		{"twitch", strings.Replace(twitchURL, "https:", "http:", 1), ""},
		{"twitch", strings.Replace(twitchURL, "id.twitch.tv", "user@id.twitch.tv", 1), ""},
		{"twitch", strings.Replace(twitchURL, "id.twitch.tv", "id.twitch.tv.example.org", 1), ""},
		{"twitch", strings.Replace(twitchURL, "state1", "", 1), ""},
		{"twitch", strings.Replace(twitchURL, "code", "token", 1), ""},
		{"twitch", twitchURL + "&state=extra", ""},
		{"twitch", twitchURL + "&redirect_uri=https://example.org", ""},
		{"youtube", strings.Replace(youtubeURL, "discord.com", "discord.com.evil.example", 1), ""},
		{"youtube", strings.Replace(youtubeURL, "youtube", "twitch", 1), ""},
		{"youtube", strings.Replace(youtubeURL, "/auth?", "/elsewhere?", 1), ""},
	} {
		state, ok := providerDestination(tc.provider, tc.raw)
		if state != tc.state || ok != (tc.state != "") {
			t.Errorf("unexpected validation for %s: %t", tc.raw, ok)
		}
	}
}

func providerSession(t *testing.T, doer requestDoerFunc) *Session {
	t.Helper()
	s := requestSession(t, doer)
	s.bus = &bus.Bus{}
	s.rest.SetBus(s.bus)
	s.bus.Subscribe(rest.TraceTopic, func(bus.Event) { t.Error("provider request sent to extension trace") })
	s.bus.Subscribe(TopicDispatchPrefix+"USER_CONNECTIONS_CALLBACK", func(bus.Event) { t.Error("provider secrets sent to extension bus") })
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"10"},"auth_session_id_hash":"device","session_id":"active"}`)); err != nil {
		t.Fatal(err)
	}
	return s
}

func providerEvent(raw string) gateway.Dispatch {
	return gateway.Dispatch{Type: "USER_CONNECTIONS_CALLBACK", Seq: 9, Data: json.RawMessage(raw)}
}

const twitchReply = `{"provider":"twitch","code":"private-code","state":"state1","insecure":true,"friend_sync":true,"unexpected":"private"}`

func TestCreatorRejectsInvalidScope(t *testing.T) {
	s := providerSession(t, func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
		t.Fatal("unauthorized connection requested")
		return nil, nil
	})
	for _, tc := range []struct{ session, device, provider string }{
		{"other", "device", "twitch"}, {"active", "invalid", "youtube"}, {"active", "device", "other"},
		{"active", "device", "xbox"}, {"active", "device", "playstation"}, {"active", "device", "github/../spotify"}, {"active", "device", "skype"}, {"active", "device", "bluesky"},
	} {
		if err := s.OpenProviderConnection(t.Context(), 10, tc.session, tc.device, tc.provider, "", nil); err == nil {
			t.Error("accepted a mismatched session or provider")
		}
	}
	if err := s.OpenProviderConnection(t.Context(), 20, "active", "device", "twitch", "", nil); err == nil {
		t.Error("accepted another account")
	}
}

func TestCreatorSupersededAuthorizationResponse(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		release := make(chan struct{})
		first := true
		s := providerSession(t, func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
			if first {
				first = false
				<-release
				return nativeResponse(`{"url":"` + twitchURL + `"}`)
			}
			return nativeResponse(`{"url":"` + strings.Replace(twitchURL, "state1", "state2", 1) + `"}`)
		})
		go func() {
			err := s.OpenProviderConnection(t.Context(), 10, "active", "device", "twitch", "", func(string) error {
				t.Error("the obsolete authorization URL reached the browser")
				return nil
			})
			if !errors.Is(err, context.Canceled) {
				t.Errorf("superseded request returned %v", err)
			}
		}()
		synctest.Wait()
		if err := s.OpenProviderConnection(t.Context(), 10, "active", "device", "twitch", "", func(string) error { return nil }); err != nil {
			t.Error(err)
		}
		close(release)
		synctest.Wait()
	})
}

func TestCreatorSessionHandoff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var requests []fakeReq
		s := providerSession(t, func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			requests = append(requests, recordNativeRequest(t, req))
			if req.Method == http.MethodGet {
				return nativeResponse(`{"url":"` + twitchURL + `"}`)
			}
			return nativeResponse(`{"id":"7","type":"twitch"}`)
		})
		if err := s.OpenProviderConnection(t.Context(), 10, "active", "device", "twitch", "", func(destination string) error {
			if destination != twitchURL {
				t.Error("opened a different authorization target")
			}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		for _, raw := range []string{strings.Replace(twitchReply, "twitch", "youtube", 1), strings.Replace(twitchReply, "state1", "state2", 1),
			strings.Replace(twitchReply, "private-code", "", 1), `{"provider":"twitch","code":"a","code":"b","state":"state1"}`} {
			s.onDispatch(providerEvent(raw))
		}
		synctest.Wait()
		if len(requests) != 1 || requests[0].path != "/connections/twitch/authorize" {
			t.Fatal("an unrelated or malformed callback reached Discord")
		}
		s.onDispatch(providerEvent(twitchReply))
		s.onDispatch(providerEvent(twitchReply))
		synctest.Wait()
		if len(requests) != 2 || requests[1].method != http.MethodPost || requests[1].path != "/connections/twitch/callback" || requests[1].header.Get("Authorization") != s.token {
			t.Fatal("callback not submitted once under the original login")
		}
		if string(requests[1].body) != `{"code":"private-code","friend_sync":false,"insecure":false,"state":"state1"}` {
			t.Fatal("callback sent unexpected fields")
		}
	})
}

func TestProviderRefusedSpotifyHandoff(t *testing.T) {
	for _, raw := range []string{"", "javascript:alert(1)", "https://example.org/authorize", githubURL} {
		s := providerSession(t, func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			if raw == "" {
				return nil, errors.New("connections unavailable")
			}
			return nativeResponse(`{"url":"` + raw + `"}`)
		})
		err := s.OpenProviderConnection(t.Context(), 10, "active", "device", "spotify", "", func(string) error {
			t.Error("opened an untrusted Spotify destination")
			return nil
		})
		if !errors.Is(err, errProviderLink) {
			t.Errorf("unexpected handoff error: %v", err)
		}
	}
}
func TestProviderConcurrentHandoffs(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var callbacks []fakeReq
		s := providerSession(t, func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			r := recordNativeRequest(t, req)
			switch r.path {
			case "/connections/github/authorize":
				return nativeResponse(`{"url":"` + githubURL + `"}`)
			case "/connections/spotify/authorize":
				return nativeResponse(`{"url":"` + spotifyURL + `"}`)
			default:
				callbacks = append(callbacks, r)
				return nativeResponse(`{}`)
			}
		})
		for provider, want := range map[string]string{"spotify": spotifyURL, "github": githubURL} {
			var opened string
			err := s.OpenProviderConnection(t.Context(), 10, "active", "device", provider, "", func(raw string) error {
				opened = raw
				return nil
			})
			if err != nil || opened != want {
				t.Fatalf("%s authorization did not open the issued URL: %v", provider, err)
			}
		}
		s.onDispatch(providerEvent(`{"provider":"github","code":"wrong","state":"sp"}`))
		synctest.Wait()
		if len(callbacks) != 0 {
			t.Fatal("accepted the other provider's state")
		}
		for i, tc := range []struct{ provider, state string }{{"spotify", "sp"}, {"github", "gh"}} {
			callback := providerEvent(`{"provider":"` + tc.provider + `","code":"private","state":"` + tc.state + `"}`)
			s.onDispatch(callback)
			s.onDispatch(callback)
			synctest.Wait()
			if len(callbacks) != i+1 || callbacks[i].method != http.MethodPost || callbacks[i].path != "/connections/"+tc.provider+"/callback" ||
				string(callbacks[i].body) != `{"code":"private","friend_sync":false,"insecure":false,"state":"`+tc.state+`"}` {
				t.Fatalf("expected one matching %s handoff without friend sync", tc.provider)
			}
		}
	})
}
func TestCreatorStaleHandoff(t *testing.T) {
	for _, reason := range []string{"auth", "timeout", "superseded", "launch-failed", "canceled", "disconnected"} {
		t.Run(reason, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				url := twitchURL
				s := providerSession(t, func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
					if req.Method != http.MethodGet {
						t.Error("submitted stale authorization code")
					}
					if reason == "canceled" {
						cancel()
					}
					return nativeResponse(`{"url":"` + url + `"}`)
				})
				open := func(string) error {
					if reason == "canceled" {
						t.Error("opened browser after panel was closed")
					}
					if reason == "launch-failed" {
						return errors.New("failed to open private URL")
					}
					return nil
				}
				err := s.OpenProviderConnection(ctx, 10, "active", "device", "twitch", "", open)
				if (err != nil) != (reason == "launch-failed" || reason == "canceled") || err != nil && strings.Contains(err.Error(), "private") {
					t.Fatalf("unexpected launch error: %v", err)
				}
				switch reason {
				case "auth":
					s.onDispatch(gateway.Dispatch{Type: "AUTH_SESSION_CHANGE", Data: json.RawMessage(`{"auth_session_id_hash":"new"}`)})
				case "timeout":
					time.Sleep(11 * time.Minute)
				case "superseded":
					url = strings.Replace(url, "state1", "state2", 1)
					if err := s.OpenProviderConnection(ctx, 10, "active", "device", "twitch", "", open); err != nil {
						t.Fatal(err)
					}
				case "disconnected":
					s.ready.Store(false)
				}
				s.onDispatch(providerEvent(twitchReply))
				synctest.Wait()
			})
		})
	}
}

func TestProviderSites(t *testing.T) {
	for _, tc := range []struct {
		provider, raw, state string
		ok                   bool
	}{
		{"twitter", "https://x.com/i/oauth2/authorize?client_id=c&state=tw", "tw", true},
		{"twitter", "https://api.twitter.com/oauth/authenticate?oauth_token=t", "", true},
		{"twitter", "https://x.com.example.org/i/oauth2/authorize?state=tw", "", false},
		{"twitter", "https://notx.com/i/oauth2/authorize?state=tw", "", false},
		{"steam", "https://steamcommunity.com/openid/login?openid.mode=checkid_setup&openid.return_to=https%3A%2F%2Fdiscord.com%2Fconnections%2Fsteam%3Fstate%3Dst", "st", true},
		{"paypal", "https://www.paypal.com/signin/authorize?state=pp&redirect_uri=https%3A%2F%2Fexample.org%2F", "", false},
		{"bluesky", "https://pds.example.org/oauth/authorize?client_id=c&request_uri=urn%3Aietf%3Aparams%3A1", "", true},
		{"bluesky", "https://localhost/oauth/authorize?request_uri=r", "", false},
		{"bluesky", "https://192.168.1.4/oauth/authorize?request_uri=r", "", false},
		{"bluesky", "https://0x7f.1/oauth/authorize?request_uri=r", "", false},
		{"bluesky", "https://router.local/oauth/authorize?request_uri=r", "", false},
		{"bluesky", "https://pds.example.org:8443/oauth/authorize?request_uri=r", "", false},
		{"bluesky", "http://pds.example.org/oauth/authorize?request_uri=r", "", false},
		{"mastodon", "https://mastodon.social/oauth/authorize?state=m", "", false},
	} {
		if state, ok := providerDestination(tc.provider, tc.raw); state != tc.state || ok != tc.ok {
			t.Errorf("providerDestination(%s, %s) = %q, %t; want %q, %t", tc.provider, tc.raw, state, ok, tc.state, tc.ok)
		}
	}
}

func TestBlueskyHandoff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var requests []fakeReq
		s := providerSession(t, func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			requests = append(requests, recordNativeRequest(t, req))
			if req.Method == http.MethodGet {
				return nativeResponse(`{"url":"https://bsky.social/oauth/authorize?client_id=c&request_uri=r"}`)
			}
			return nativeResponse(`{}`)
		})
		if err := s.OpenProviderConnection(t.Context(), 10, "active", "device", "bluesky", "", nil); err == nil {
			t.Error("opened Bluesky without a handle")
		}
		s.onDispatch(providerEvent(`{"provider":"bluesky","code":"early","state":"s"}`))
		if err := s.OpenProviderConnection(t.Context(), 10, "active", "device", "bluesky", "me.bsky.social", func(string) error { return nil }); err != nil {
			t.Fatal(err)
		}
		s.onDispatch(providerEvent(`{"provider":"bluesky","code":"private","state":"pushed"}`))
		synctest.Wait()
		if len(requests) != 2 || requests[0].path != "/connections/bluesky/authorize?handle=me.bsky.social" || requests[1].path != "/connections/bluesky/callback" {
			t.Fatalf("unexpected handoff: %+v", requests)
		}
	})
}

func TestSteamHandoffKeepsOpenID(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var body string
		s := providerSession(t, func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			if req.Method == http.MethodGet {
				return nativeResponse(`{"url":"https://steamcommunity.com/openid/login?openid.return_to=https%3A%2F%2Fdiscord.com%2Fconnections%2Fsteam%3Fstate%3Dst"}`)
			}
			body = string(recordNativeRequest(t, req).body)
			return nativeResponse(`{}`)
		})
		if err := s.OpenProviderConnection(t.Context(), 10, "active", "device", "steam", "", func(string) error { return nil }); err != nil {
			t.Fatal(err)
		}
		s.onDispatch(providerEvent(`{"provider":"steam","code":"","state":"other","openid_params":{"openid.sig":"x"}}`))
		s.onDispatch(providerEvent(`{"provider":"steam","code":"","state":"st","openid_params":{"openid.sig":"x"}}`))
		synctest.Wait()
		if want := `{"code":"","friend_sync":false,"insecure":false,"openid_params":{"openid.sig":"x"},"state":"st"}`; body != want {
			t.Errorf("callback = %s, want %s", body, want)
		}
	})
}
