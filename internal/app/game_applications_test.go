package app

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestGameInviteResponseRedactsActivity(t *testing.T) {
	result, err := gameInviteResponse(nil, &httpx.APIError{
		Status: 403, Code: 50013, Message: "private", Body: []byte(`{"activity":{"session_id":"private"}}`),
	})
	if err != nil || result.Status != 403 || string(result.Body) != `{"code":50013}` {
		t.Fatal("activity denial lost its code or disclosed the server response")
	}
	if _, err := gameInviteResponse(nil, errors.New("private")); err == nil || strings.Contains(err.Error(), "private") {
		t.Fatal("activity transport failure exposed private details")
	}
}

func TestGameCommandsRejectCallsWithoutTheMainApplication(t *testing.T) {
	service := &AppService{c: &Core{}}
	if _, err := service.LaunchableGame(t.Context(), 10, "session", []snowflake.ID{100, 200}, "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("game availability caller error = %v; want errNoApp", err)
	}
	if _, err := service.RunningGame(t.Context(), 10, "session", 42, "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("running game caller error = %v, want errNoApp", err)
	}
	if _, err := service.GameJoinDestination(t.Context(), 10, "session", 42, "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("game destination caller error = %v, want errNoApp", err)
	}
	if _, err := service.JoinGame(t.Context(), 10, "session", GameJoinRequest{}, "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("game join caller error = %v, want errNoApp", err)
	}
	if _, err := service.AskToJoinGame(t.Context(), 10, "session", state.GameJoinTarget{}, "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("game request caller error = %v, want errNoApp", err)
	}
	if _, err := service.AskToStream(t.Context(), 10, "session", "call", state.StreamRequest{}, "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("stream request caller error = %v, want errNoApp", err)
	}
	if _, err := service.SendGameInvite(t.Context(), 10, "session", state.GameInviteRequest{}, "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("game invitation caller error = %v, want errNoApp", err)
	}
	if _, err := service.SendWatchInvite(t.Context(), 10, "session", state.WatchInviteRequest{}, "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("watch invitation caller error = %v; want errNoApp", err)
	}
	if _, err := service.SendSpotifyInvite(t.Context(), 10, "session", state.SpotifyInviteRequest{}, "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("listening invitation caller error = %v, want errNoApp", err)
	}
	if _, err := service.LibraryLaunchers(t.Context(), 10, "session", "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("library launchers caller error = %v; want errNoApp", err)
	}
	if _, err := service.GameApplication(t.Context(), 10, "session", 100, "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("game state caller error = %v; want errNoApp", err)
	}
	if err := service.StartProviderConnection(t.Context(), 10, "session", "device", "twitch", "", "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("provider caller error = %v; want errNoApp", err)
	}
	if _, err := service.StartGameAuthorization(t.Context(), 10, "session", 100, "web", "https://game.example/link", "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("authorization caller error = %v; want errNoApp", err)
	}
	if err := service.LaunchGame(t.Context(), 10, "session", 100, "stale-document", nil); !errors.Is(err, errNoApp) {
		t.Fatalf("launch caller error = %v; want errNoApp", err)
	}
	if _, err := service.GameRPCConsents(t.Context(), 10, "session", "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("consent caller error = %v; want errNoApp", err)
	}
	if err := service.CompleteGameRPCConsent(t.Context(), 10, "session", "request", true, "stale-document"); !errors.Is(err, errNoApp) {
		t.Fatalf("consent completion caller error = %v; want errNoApp", err)
	}
}

func TestGameAvailabilityRejectsInvalidOrBulkLookups(t *testing.T) {
	service := &AppService{c: &Core{}}
	for _, ids := range [][]snowflake.ID{nil, {0}, {10, 0}, {10, 20, 30}} {
		if id, err := service.LaunchableGame(t.Context(), 10, "session", ids, ""); id != 0 || err == nil || errors.Is(err, errNoApp) {
			t.Fatalf("invalid availability query %v reached the native lookup", ids)
		}
	}
}

func TestGameAuthorizationUsesOfficialIdentityEntrypoint(t *testing.T) {
	const riot = "https://aes.sgp.pvp.net/providers/discord/link/v1?origin=Discord"
	const metadata = "https://game.example/link"
	for id, want := range map[snowflake.ID]string{
		1443033465766281327: riot, 1443349464290168976: riot, 1443350165678198935: riot,
		1384671873593512078: "https://account.battle.net/connections/discord",
		1356665549089800303: metadata, 100: metadata,
	} {
		got, err := gameAuthorizationURL(&gameApplicationMetadata{ID: id, ParentID: 1443033465766281327, Name: "Riot Games", ConnectionEntrypointURL: metadata})
		if err != nil || got != want {
			t.Errorf("entrypoint for %v = %q, %v; want %q", id, got, err, want)
		}
	}
	for _, raw := range []string{"", "http://game.example/link", "https://game.example@other.example/", "discord://connect", "https:///connect"} {
		if got, err := gameAuthorizationURL(&gameApplicationMetadata{ID: 100, ConnectionEntrypointURL: raw}); err == nil || got != "" {
			t.Errorf("accepted unsafe game authorization URL %q", raw)
		}
	}
}

func TestRegisteredGameLaunchUsesIDAndValidatedLocalRegistration(t *testing.T) {
	directory := t.TempDir()
	if err := os.WriteFile(filepath.Join(directory, "100.json"), []byte(`{"command":"steam://run/42"}`), 0600); err != nil {
		t.Fatal(err)
	}
	registered := func(target string) bool { return target == "steam://run/42" }
	target, err := resolveRegisteredGame(100, directory, registered)
	if err != nil || target != "steam://run/42" {
		t.Fatalf("registered target = %q, %v; want steam://run/42", target, err)
	}
	target, err = resolveRegisteredGame(200, directory, registered)
	if err != nil || target != "" {
		t.Fatalf("unregistered application target = %q, %v", target, err)
	}
	target, err = resolveRegisteredGame(100, directory, func(target string) bool { return target == "discord-100://" })
	if err != nil || target != "discord-100://" {
		t.Fatalf("native protocol target = %q, %v", target, err)
	}
}

func TestRegisteredGameLaunchRejectsUnsafeOrOversizedRegistration(t *testing.T) {
	for _, command := range []string{"javascript:alert(1)", "data:text/html,test", "wails://localhost", "wailscord://-/shop", "/Applications/Another.app", "https://user:password@example.com/"} {
		t.Run(command, func(t *testing.T) {
			directory := t.TempDir()
			raw, err := json.Marshal(map[string]string{"command": command})
			if err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(directory, "100.json"), raw, 0600); err != nil {
				t.Fatal(err)
			}
			if target, err := resolveRegisteredGame(100, directory, func(string) bool { return false }); err == nil || target != "" {
				t.Fatalf("unsafe target = %q, %v", target, err)
			}
		})
	}
	directory := t.TempDir()
	if err := os.WriteFile(filepath.Join(directory, "100.json"), []byte(strings.Repeat(" ", 8193)), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := resolveRegisteredGame(100, directory, func(string) bool { return false }); err == nil {
		t.Fatal("oversized registration was accepted")
	}
}

func TestGameRPCAuthRejectsOtherApplicationAccountAndExpiredCredentials(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	for _, example := range []struct {
		name                 string
		application, account snowflake.ID
		expires              string
		valid                bool
	}{
		{"matching credential", 100, 10, "2026-12-18T13:00:00Z", true},
		{"another application", 200, 10, "2026-12-18T13:00:00Z", false},
		{"another account", 100, 20, "2026-12-18T13:00:00Z", false},
		{"expired", 100, 10, "2026-12-18T11:00:00Z", false},
	} {
		t.Run(example.name, func(t *testing.T) {
			raw, err := json.Marshal(map[string]any{"application": map[string]any{"id": example.application, "name": "Game", "description": ""}, "user": map[string]any{"id": example.account, "username": "player", "discriminator": "0", "public_flags": 0}, "scopes": []string{"identify"}, "expires": example.expires, "access_token": "must-not-be-copied", "email": "must-not-be-copied"})
			if err != nil {
				t.Fatal(err)
			}
			authorization, _, err := validateGameRPCAuth(raw, 100, 10, now)
			if (err == nil) != example.valid {
				t.Fatalf("credential validation error = %v; valid = %v", err, example.valid)
			}
			if example.valid {
				encoded, err := json.Marshal(authorization)
				if err != nil {
					t.Fatal(err)
				}
				if strings.Contains(string(encoded), "must-not-be-copied") {
					t.Fatal("unapproved credential fields were retained")
				}
			}
		})
	}
}

func TestGameRPCWebSocketOriginRequiresCanonicalExactApplicationOrigin(t *testing.T) {
	for _, origin := range []string{"", "null", "https://game.example.evil", "https://game.example/path", "https://game.example#fragment", "https://user@game.example", "http://game.example"} {
		if validGameRPCOrigin(origin, []string{"https://game.example"}) {
			t.Fatalf("accepted unregistered origin %q", origin)
		}
	}
	if !validGameRPCOrigin("https://game.example", []string{"https://game.example"}) {
		t.Fatal("rejected the exact canonical RPC origin")
	}
	if validGameRPCOrigin("https://game.example", nil) {
		t.Fatal("a missing RPC origin declaration authorized a browser")
	}
}

func TestGameRPCConsentCallbackMatchesNativeStateAndIdentifyScope(t *testing.T) {
	valid := "https://discord.com/oauth2/authorized#access_token=credential&token_type=Bearer&scope=identify&state=native-state"
	if token, err := gameRPCConsentToken(valid, "native-state"); err != nil || token != "credential" {
		t.Fatalf("callback token = %q, %v", token, err)
	}
	for _, location := range []string{
		strings.Replace(valid, "native-state", "other-state", 1),
		strings.Replace(valid, "discord.com", "discord.com.evil", 1),
		strings.Replace(valid, "scope=identify", "scope=identify+email", 1),
		strings.Replace(valid, "token_type=Bearer", "token_type=Other", 1),
		valid + "&error=access_denied",
	} {
		if _, err := gameRPCConsentToken(location, "native-state"); err == nil {
			t.Fatal("accepted a mismatched native OAuth callback")
		}
	}
}
