package session

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

func TestExtensionSettingsRestrictions(t *testing.T) {
	s := statusSession(t.Context())
	view := s.ExtensionAccess().State()
	apply := func(event, data string) {
		t.Helper()
		if err := s.st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("READY", `{"user":{"id":"10","nsfw_allowed":false,"age_verification_status":2},
		"regional_feature_config":{"teen_by_default_settings":4,"age_gated_features":6},
		"ad_personalization_toggles_disabled":true,"linked_users":[{"link_type":1,"link_status":2}]}`)
	blocked := view.SettingsRestrictions()
	if blocked.FamilyUnlocked || !blocked.TeenMedia || !blocked.VerifyMedia || !blocked.ForceRequests || !blocked.VerifyRequests || !blocked.AdsDisabled {
		t.Fatalf("missing desktop restrictions: %+v", blocked)
	}
	apply("USER_UPDATE", `{"id":"11","linked_users":[]}`)
	apply("USER_UPDATE", `{"id":"10","username":"renamed"}`)
	if view.SettingsRestrictions() != blocked {
		t.Fatal("an unrelated update released managed settings")
	}
	apply("USER_UPDATE", `{"id":"10","nsfw_allowed":true,"age_verification_status":3,"linked_users":[{"link_type":2,"link_status":2},{"link_type":1,"link_status":1}]}`)
	open := view.SettingsRestrictions()
	if !open.FamilyUnlocked || open.TeenMedia || open.VerifyMedia || open.ForceRequests || open.VerifyRequests || !open.AdsDisabled {
		t.Fatalf("active child or pending guardian locked settings: %+v", open)
	}
	apply("READY", `{"user":{"id":"10","linked_users":[{"link_type":1,"link_status":2}]},"linked_users":[]}`)
	if view.SettingsRestrictions().FamilyUnlocked || view.SettingsRestrictions().AdsDisabled {
		t.Fatal("READY reused stale linkage or previous regional policy")
	}
	for _, links := range []string{`null`, `[{}]`, `[{"link_type":1,"link_status":99}]`} {
		apply("USER_UPDATE", `{"id":"10","linked_users":`+links+`}`)
		if view.SettingsRestrictions().FamilyUnlocked {
			t.Fatalf("invalid authority unlocked settings: %s", links)
		}
	}
}

func TestAccountReplyKeepsNewFamilyDecisions(t *testing.T) {
	const guardians = `[{"user_id":"11","link_type":1,"link_status":2}]`
	for _, tc := range []struct {
		name, update            string
		keepLinks, keepSchedule bool
	}{
		{"new guardian", `"linked_users":` + guardians, false, true},
		{"downtime", `"restricted_schedule":` + allDaySchedule, true, false},
		{"both", `"linked_users":` + guardians + `,"restricted_schedule":` + allDaySchedule, false, false},
		{"unrelated", `"avatar":null`, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var s *Session
			s = requestSession(t, func(context.Context, *httpx.Request) (*httpx.Response, error) {
				if err := s.st.Apply("USER_UPDATE", json.RawMessage(`{"id":"10",`+tc.update+`}`)); err != nil {
					t.Fatal(err)
				}
				return nativeResponse(`{"id":"10","username":"renamed","linked_users":[],"restricted_schedule":null}`)
			})
			defer s.Stop()
			raw, _, err := s.Request(t.Context(), "PATCH", "/users/@me", nil, json.RawMessage(`{"username":"renamed"}`), RequestOptions{})
			if err != nil {
				t.Fatal(err)
			}
			var reply map[string]json.RawMessage
			if err := json.Unmarshal(raw, &reply); err != nil {
				t.Fatal(err)
			}
			if string(reply["username"]) != `"renamed"` || (reply["linked_users"] != nil) != tc.keepLinks ||
				(reply["restricted_schedule"] != nil) != tc.keepSchedule {
				t.Fatalf("unexpected renderer patch: %s", raw)
			}
			me, ok := s.st.Me()
			canDelegate := s.ExtensionAccess().CurrentLogin().AccountID == 10
			if !ok || me.Username != "renamed" || s.st.SettingsRestrictions().FamilyUnlocked != tc.keepLinks || canDelegate != tc.keepSchedule {
				t.Fatal("account patch and native delegation policy diverged")
			}
		})
	}
}

func TestAccountReplyKeepsNewAccessDecisions(t *testing.T) {
	for _, tc := range []struct {
		name, update                string
		keepAge, keepMedia, keepMFA bool
	}{
		{"teen", `"age_verification_status":2`, false, false, true},
		{"restricted content", `"nsfw_allowed":false`, true, false, true},
		{"unknown content access", `"nsfw_allowed":null`, true, false, true},
		{"MFA removed", `"mfa_enabled":false`, true, true, false},
		{"factors changed", `"authenticator_types":[]`, true, true, false},
		{"unrelated", `"avatar":null`, true, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var s *Session
			s = requestSession(t, func(context.Context, *httpx.Request) (*httpx.Response, error) {
				if err := s.st.Apply("USER_UPDATE", json.RawMessage(`{"id":"10",`+tc.update+`}`)); err != nil {
					t.Fatal(err)
				}
				return nativeResponse(`{"id":"10","username":"fresh","age_verification_status":3,"nsfw_allowed":true,"mfa_enabled":true,"authenticator_types":[2]}`)
			})
			defer s.Stop()
			raw, _, err := s.Request(t.Context(), "GET", "/users/@me", nil, nil, RequestOptions{})
			if err != nil {
				t.Fatal(err)
			}
			var reply map[string]json.RawMessage
			if err := json.Unmarshal(raw, &reply); err != nil {
				t.Fatal(err)
			}
			if (reply["age_verification_status"] != nil) != tc.keepAge || (reply["nsfw_allowed"] != nil) != tc.keepMedia ||
				(reply["mfa_enabled"] != nil) != tc.keepMFA || (reply["authenticator_types"] != nil) != tc.keepMFA {
				t.Fatalf("unexpected access fields: %s", raw)
			}
			me, ok := s.st.Me()
			if !ok || me.Username != "fresh" || (me.AgeVerificationStatus == 3) != tc.keepAge ||
				me.MFAEnabled != tc.keepMFA || s.ExtensionAccess().State().SettingsRestrictions().TeenMedia == tc.keepMedia {
				t.Fatal("account patch and native access diverged")
			}
		})
	}
}

func TestAccountReplyCannotCancelFamilyWrite(t *testing.T) {
	s := requestSession(t, func(context.Context, *httpx.Request) (*httpx.Response, error) {
		return nativeResponse(`{"id":"10","linked_users":[]}`)
	})
	finish := s.st.BeginFamilyLinks(true)
	raw, _, err := s.Request(t.Context(), "GET", "/users/@me", nil, nil, RequestOptions{})
	if err != nil {
		t.Fatal(err)
	}
	var reply map[string]json.RawMessage
	if err := json.Unmarshal(raw, &reply); err != nil || reply["linked_users"] != nil {
		t.Fatalf("profile read during family write: %s, %v", raw, err)
	}
	finish(json.RawMessage(`[{"link_type":1,"link_status":2}]`))
	if s.st.SettingsRestrictions().FamilyUnlocked {
		t.Fatal("profile overrode a guardian acceptance")
	}
}

func TestAccountReplyCannotCrossReady(t *testing.T) {
	var s *Session
	s = requestSession(t, func(context.Context, *httpx.Request) (*httpx.Response, error) {
		if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"10","username":"new"},"auth_session_id_hash":"current-device"}`)); err != nil {
			t.Fatal(err)
		}
		return nativeResponse(`{"id":"10","username":"old","linked_users":[]}`)
	})
	raw, _, err := s.Request(t.Context(), "GET", "/users/@me", nil, nil, RequestOptions{})
	if !errors.Is(err, context.Canceled) || raw != nil {
		t.Fatalf("previous login reached the renderer: %s, %v", raw, err)
	}
	me, ok := s.st.Me()
	if !ok || me.Username != "new" || s.st.SettingsRestrictions().FamilyUnlocked {
		t.Fatal("previous login replaced current family decisions")
	}
}

func TestAccountReplyAfterGuardianLookup(t *testing.T) {
	var finishLookup func(json.RawMessage)
	s := requestSession(t, func(context.Context, *httpx.Request) (*httpx.Response, error) {
		finishLookup(json.RawMessage(`[{"link_type":1,"link_status":2}]`))
		return nativeResponse(`{"id":"10","linked_users":[],"restricted_schedule":` + allDaySchedule + `}`)
	})
	defer s.Stop()
	finishLookup = s.st.BeginFamilyLinks(false)
	raw, _, err := s.Request(t.Context(), "GET", "/users/@me", nil, nil, RequestOptions{})
	if err != nil {
		t.Fatal(err)
	}
	var reply map[string]json.RawMessage
	if err := json.Unmarshal(raw, &reply); err != nil || reply["linked_users"] != nil || reply["restricted_schedule"] == nil {
		t.Fatalf("profile replaced the guardian lookup or lost independent downtime: %s, %v", raw, err)
	}
	if s.st.SettingsRestrictions().FamilyUnlocked || !s.ExtensionAccess().CurrentLogin().AccountID.IsZero() {
		t.Fatal("late profile relaxed delegated access")
	}
}

func TestExtensionFamilyRESTRefresh(t *testing.T) {
	var response string
	var during func()
	s := requestSession(t, func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
		if during != nil {
			during()
		}
		return nativeResponse(response)
	})
	const linked = `[{"link_type":1,"link_status":2}]`
	const unlinked = `{"linked_users":[]}`
	links := rest.Endpoints.FamilyCenterLinkedUsers()
	unlocked := func() bool { return s.ExtensionAccess().State().SettingsRestrictions().FamilyUnlocked }
	request := func(method, path, body string, want bool) {
		t.Helper()
		response = body
		if _, _, err := s.Request(t.Context(), method, path, nil, nil, RequestOptions{}); err != nil {
			t.Fatal(err)
		}
		if unlocked() != want {
			t.Fatalf("%s %s: unlocked = %v, want %v", method, path, unlocked(), want)
		}
	}
	if unlocked() {
		t.Fatal("missing link information authorized an edit")
	}
	request("GET", links, unlinked, true)
	during = func() {
		if unlocked() {
			t.Fatal("delegated changes allowed during link acceptance")
		}
	}
	request("PATCH", links, linked, false)
	during = nil
	request("GET", "/family-center/11/activity", unlinked, false)
	request("DELETE", links, `[]`, true)
	request("POST", links, `{"linked_users":`+linked+`}`, false)
	request("GET", rest.Endpoints.FamilyCenterTeenActivityMe(), unlinked, true)
	during = func() {
		if err := s.st.Apply("USER_UPDATE", json.RawMessage(`{"id":"10","linked_users":`+linked+`}`)); err != nil {
			t.Fatal(err)
		}
	}
	request("GET", links, unlinked, false)
	during = nil
	request("GET", links, unlinked, true)
	request("GET", links, `{}`, false)
	request("GET", links, unlinked, true)
	during = func() {
		if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"10"},"auth_session_id_hash":"current-device","linked_users":`+linked+`}`)); err != nil {
			t.Fatal(err)
		}
	}
	request("PATCH", links, `[]`, false)
}
