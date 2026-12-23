package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/settingsproto"
)

func TestSensitiveSettingsInvalidDataReload(t *testing.T) {
	s := statusSession(t.Context())
	s.token = "original"
	canonical, err := state.New().SettingsPatch(settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"textAndImages":{"explicitContentSettings":{"explicitContentFriendDm":"BLOCK"}},"versions":{"dataVersion":8}}`))
	if err != nil {
		t.Fatal(err)
	}
	failure := &httpx.APIError{Status: http.StatusBadRequest, Code: 50105}
	var methods []string
	s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		methods = append(methods, req.Method)
		if req.Header.Get("Authorization") != "original" || req.Path != "/users/@me/settings-proto/1" {
			t.Fatalf("settings request escaped its account or type: %s %s", req.Method, req.Path)
		}
		if req.Method == http.MethodPatch {
			return nil, failure
		}
		return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"settings":%q}`, canonical)}, nil
	}))
	published := 0
	s.bus.Subscribe(TopicDispatchPrefix+"USER_SETTINGS_PROTO_UPDATE", func(bus.Event) {
		published++
		if s.State().SettingsProto().GetVersions().GetDataVersion() != 8 {
			t.Error("published settings before applying the canonical reload")
		}
	})
	accepted, err := s.UpdateSettingsJSON(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"textAndImages":{"explicitContentSettings":{"explicitContentFriendDm":"SHOW"}}}`))
	if !errors.Is(err, failure) || len(accepted) == 0 {
		t.Fatalf("rejected save = %s, %v; want canonical readback and the original invalid-settings failure", accepted, err)
	}
	if !slices.Equal(methods, []string{http.MethodPatch, http.MethodGet}) || published != 1 {
		t.Fatalf("requests = %v, publications = %d; want one PATCH, one GET, one canonical event", methods, published)
	}
	raw, err := s.SettingsJSONOf(settingsproto.TypePreloadedUserSettings)
	if err != nil {
		t.Fatal(err)
	}
	var settings struct {
		TextAndImages struct {
			ExplicitContentSettings struct {
				Friend string `json:"explicitContentFriendDm"`
			} `json:"explicitContentSettings"`
		} `json:"textAndImages"`
	}
	if err := json.Unmarshal(raw, &settings); err != nil || settings.TextAndImages.ExplicitContentSettings.Friend != "BLOCK" {
		t.Fatalf("reloaded settings = %s, %v; want the server's Block choice", raw, err)
	}
}

func TestSensitiveSettingsOtherFailuresDoNotReload(t *testing.T) {
	for _, failure := range []*httpx.APIError{
		{Status: http.StatusBadRequest, Code: 50035},
		{Status: http.StatusForbidden, Code: 50105},
	} {
		t.Run(fmt.Sprintf("%d/%d", failure.Status, failure.Code), func(t *testing.T) {
			s := statusSession(t.Context())
			calls := 0
			s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
				calls++
				return nil, failure
			}))
			err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"textAndImages":{"goreContentSettings":{"goreContentFriendDm":"BLUR"}}}`))
			if !errors.Is(err, failure) || calls != 1 || s.State().SettingsProto() != nil {
				t.Fatalf("failed save = %v after %d requests, settings %v", err, calls, s.State().SettingsProto())
			}
		})
	}
}

func TestSensitiveSettingsFailedReloadKeepsOriginalFailure(t *testing.T) {
	s := statusSession(t.Context())
	failure := &httpx.APIError{Status: http.StatusBadRequest, Code: 50105}
	offline := errors.New("reload offline")
	calls := 0
	s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		calls++
		if req.Method == http.MethodPatch {
			return nil, failure
		}
		return nil, offline
	}))
	err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"textAndImages":{"explicitContentSettings":{"explicitContentFriendDm":"SHOW"}}}`))
	if !errors.Is(err, failure) || !errors.Is(err, offline) || calls != 2 || s.State().SettingsProto() != nil {
		t.Fatalf("failed reload = %v after %d requests, settings %v", err, calls, s.State().SettingsProto())
	}
}

func TestSensitiveSettingsReloadCannotCrossLogin(t *testing.T) {
	for _, duringReload := range []bool{false, true} {
		t.Run(fmt.Sprintf("duringReload=%v", duringReload), func(t *testing.T) {
			login, cancel := context.WithCancel(t.Context())
			defer cancel()
			s := statusSession(login)
			s.token = "original"
			canonical, err := state.New().SettingsPatch(settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"textAndImages":{"goreContentSettings":{"goreContentFriendDm":"BLOCK"}}}`))
			if err != nil {
				t.Fatal(err)
			}
			failure := &httpx.APIError{Status: http.StatusBadRequest, Code: 50105}
			calls := 0
			s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
				calls++
				if req.Header.Get("Authorization") != "original" {
					t.Fatal("reload borrowed the replacement login's token")
				}
				if (req.Method == http.MethodGet) == duringReload {
					cancel()
					s.mu.Lock()
					s.token, s.runCtx = "replacement", t.Context()
					s.mu.Unlock()
				}
				if req.Method == http.MethodPatch {
					return nil, failure
				}
				return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"settings":%q}`, canonical)}, nil
			}))
			published := 0
			s.bus.Subscribe(TopicDispatchPrefix+"USER_SETTINGS_PROTO_UPDATE", func(bus.Event) { published++ })
			err = s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"textAndImages":{"goreContentSettings":{"goreContentFriendDm":"SHOW"}}}`))
			wantCalls := 1
			if duringReload {
				wantCalls = 2
			}
			if !errors.Is(err, ErrNotLoggedIn) || calls != wantCalls || published != 0 || s.State().SettingsProto() != nil {
				t.Fatalf("stale reload = %v after %d requests, %d events, settings %v", err, calls, published, s.State().SettingsProto())
			}
		})
	}
}

func TestSensitiveSettingsReturnsCanonicalSnapshot(t *testing.T) {
	s := statusSession(t.Context())
	canonical, err := state.New().SettingsPatch(settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"status":{"status":"idle"},"versions":{"dataVersion":10}}`))
	if err != nil {
		t.Fatal(err)
	}
	s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"settings":%q}`, canonical)}, nil
	}))
	accepted, err := s.UpdateSettingsJSON(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"status":{"status":"dnd"}}`))
	if err != nil {
		t.Fatal(err)
	}
	var settings struct {
		Status   struct{ Status string }   `json:"status"`
		Versions struct{ DataVersion int } `json:"versions"`
	}
	if err := json.Unmarshal(accepted, &settings); err != nil || settings.Status.Status != "idle" || settings.Versions.DataVersion != 10 {
		t.Fatalf("accepted snapshot = %s, %v; want server idle/version10", accepted, err)
	}
}
