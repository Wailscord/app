package state

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"
	"time"
)

const privateBranch = `{"application":{"id":"10","name":"Game"},"branch_id":"11","flags":2,"sku":{"id":"21"},"entitlements":[{"type":1,"application_id":"10","sku_id":"21","branches":["11"]}]}`

func TestLibraryActiveBranchPrivacy(t *testing.T) {
	for _, tc := range []struct {
		name    string
		flags   int
		grant   string
		private bool
	}{
		{"first visible entitled", 0, `"type":1`, false},
		{"hidden first branch", 1, `"type":1`, true},
		{"explicit branches override primary", 0, `"type":1,"branches":["11"]`, true},
		{"empty branches use primary", 0, `"type":1,"branches":[]`, false},
		{"deleted", 0, `"type":1,"deleted":true`, true},
		{"unclaimed gift", 0, `"type":6`, true},
		{"claimed gift", 0, `"type":6,"gifter_user_id":"99"`, false},
		{"unrelated sender field", 0, `"type":6,"gifter_id":"99"`, true},
		{"future", 0, `"type":1,"starts_at":"2026-12-19T12:00:01Z"`, true},
		{"inclusive start", 0, `"type":1,"starts_at":"2026-12-19T12:00:00Z"`, false},
		{"exclusive end", 0, `"type":1,"ends_at":"2026-12-19T12:00:00Z"`, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := New()
			s.now = func() time.Time { return time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC) }
			first := fmt.Sprintf(`{"application":{"id":"10","name":"Game"},"branch_id":"10","flags":%d,"sku":{"id":"20"},"entitlements":[{"application_id":"10","sku_id":"20",%s}]}`, tc.flags, tc.grant)
			s.BeginLibraryFetch()(json.RawMessage("["+first+","+privateBranch+"]"), nil)
			if got, _ := s.PlayingStatusPrivate(10, ""); got != tc.private {
				t.Fatalf("private = %t, want %t", got, tc.private)
			}
		})
	}
}

func TestLibraryRegistrationRequiresVisibleMaster(t *testing.T) {
	s := New()
	s.now = func() time.Time { return time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC) }
	s.BeginLibraryFetch()(json.RawMessage("["+privateBranch+"]"), nil)
	if registration, ok := s.LibraryGames()[10]; !ok || registration {
		t.Fatal("an owned beta should allow only running status")
	}
	for _, tc := range []struct {
		flags int
		grant string
		want  bool
	}{
		{8, `"deleted":true`, false},
		{8, `"consumed":true`, false},
		{8, `"ends_at":"2026-12-19T12:00:00Z"`, false},
		{9, `"deleted":false`, false},
		{10, `"deleted":false`, true},
	} {
		raw := fmt.Sprintf(`{"application":{"id":"10","name":"Game"},"branch_id":"10","flags":%d,"sku":{"id":"20"},"entitlements":[{"type":1,"application_id":"10","sku_id":"20",%s}]}`, tc.flags, tc.grant)
		apply(t, s, "LIBRARY_APPLICATION_UPDATE", raw)
		registration, ok := s.LibraryGames()[10]
		if !ok || registration != tc.want {
			t.Fatalf("flags=%d grant=%s: visible=%t, registration=%t, want eligible=%t", tc.flags, tc.grant, ok, registration, tc.want)
		}
	}
}

func TestLibraryRunningBranchBoundaries(t *testing.T) {
	s := NewForAccount("100")
	apply(t, s, "READY", `{"user":{"id":"100"}}`)
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	s.now = func() time.Time { return now }
	const row = `{"application":{"id":"10","name":"Game"},"branch_id":"11","flags":%d,"sku":{"id":"21"},"entitlements":[{"type":%d,"application_id":"10","sku_id":"21","branches":["11"],"starts_at":"2026-12-19T12:00:01Z","ends_at":"2026-12-19T12:00:02Z"}]}`
	check := func(flags, grant int, want bool) {
		t.Helper()
		apply(t, s, "LIBRARY_APPLICATION_UPDATE", fmt.Sprintf(row, flags, grant))
		if registration, visible := s.LibraryGames()[10]; registration || visible != want {
			t.Fatalf("registration=%t visible=%t, want beta visible=%t", registration, visible, want)
		}
	}
	apply(t, s, "LIBRARY_APPLICATION_UPDATE", privateBranch)
	if len(s.LibraryGames()) != 0 {
		t.Fatal("gateway update released the startup hold before the catalog arrived")
	}
	s.BeginLibraryFetch()(json.RawMessage("[]"), nil)
	check(0, 1, false)
	now = now.Add(time.Second)
	check(0, 1, true)
	check(1, 1, false)
	check(0, 4, false)
	check(2, 1, true)
	if _, err := s.WithLibraryLaunch(10, 21, func() error { t.Fatal("beta reached the OS"); return nil }); err == nil {
		t.Fatal("beta was launchable")
	}
	now = now.Add(time.Second)
	if _, visible := s.LibraryGames()[10]; visible {
		t.Fatal("expired beta still disclosed game state")
	}
}

func TestLibraryDispatchRequiresSelectedProduct(t *testing.T) {
	s := NewForAccount("100")
	apply(t, s, "READY", `{"user":{"id":"100"}}`)
	const row = `{"application":{"id":"10","name":"Game"},"branch_id":"10","branch":{"id":"10"},"flags":2,"sku":{"id":"20"%s},"entitlements":[{"type":6,"gifter_user_id":"99","sku_id":"20","user_id":"%s","application_id":"%s","branches":["10"]}]}`
	for _, tc := range []struct {
		name, fields, user, app string
		owned                   bool
	}{
		{"claimed gift", "", "100", "10", true},
		{"other account", "", "101", "10", false},
		{"other app", "", "100", "11", false},
		{"release date", `,"preorder_release_at":"2031-01-01"`, "100", "10", false},
		{"estimate", `,"preorder_approximate_release_date":"Summer"`, "100", "10", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw := fmt.Sprintf("["+row+"]", tc.fields, tc.user, tc.app)
			s.BeginLibraryFetch()(json.RawMessage(raw), nil)
			registration, visible := s.LibraryGames()[10]
			if registration != tc.owned || visible != (tc.user == "100" && tc.app == "10") {
				t.Fatalf("visible=%t, registration=%t", visible, registration)
			}
			calls := 0
			dispatch := func() error { calls++; return nil }
			if changed, err := s.WithLibraryLaunch(10, 21, dispatch); err == nil || changed || calls != 0 {
				t.Fatal("an unrelated SKU reached the launcher")
			}
			if _, err := s.WithLibraryLaunch(10, 20, dispatch); (err == nil) != tc.owned || (calls == 1) != tc.owned {
				t.Fatalf("dispatches = %d, err = %v", calls, err)
			}
		})
	}
}

func TestLibraryPreferenceTracksGrantBoundaries(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"100"}}`)
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	s.now = func() time.Time { return now }
	const master = `{"application":{"id":"10","name":"Game"},"branch_id":"10","flags":%d,"sku":{"id":"20"},"entitlements":[%s]}`
	const testPurchase = `{"type":4,"application_id":"10","sku_id":"20"}`
	const owned = `{"type":1,"application_id":"10","sku_id":"20"}`
	fetch := func(flags int, grants string) {
		s.BeginLibraryFetch()(json.RawMessage("["+privateBranch+","+fmt.Sprintf(master, flags, grants)+"]"), nil)
	}
	check := func(private bool, next time.Time) {
		t.Helper()
		if got, change := s.PlayingStatusPrivate(0, "Game"); got != private || !next.Equal(change) {
			t.Fatalf("private = %t, change = %v; want %t, %v", got, change, private, next)
		}
	}
	fetch(0, testPurchase)
	if _, err := s.WithLibraryLaunch(10, 20, func() error { t.Fatal("launched test purchase"); return nil }); err == nil {
		t.Fatal("test purchase accepted")
	}
	fetch(0, testPurchase+","+owned)
	check(true, time.Time{})
	for _, first := range []bool{true, false} {
		if changed, err := s.WithLibraryLaunch(10, 20, func() error { return nil }); err != nil || changed != first {
			t.Fatalf("selection changed = %t, err = %v", changed, err)
		}
	}
	check(false, time.Time{})
	fetch(1, owned)
	check(true, time.Time{})
	const timed = `{"type":1,"application_id":"10","sku_id":"20","starts_at":"2026-12-19T12:01:00Z","ends_at":"2026-12-19T12:02:00Z"}`
	fetch(0, timed)
	check(true, now.Add(time.Minute))
	now = now.Add(time.Minute)
	check(false, now.Add(time.Minute))
	now = now.Add(time.Minute)
	check(true, time.Time{})
	fetch(0, owned)
	apply(t, s, "READY", `{"user":{"id":"100"}}`)
	check(false, time.Time{})
	apply(t, s, "READY", `{"user":{"id":"101"}}`)
	fetch(0, owned)
	check(true, time.Time{})
}

func TestLibraryDispatchAfterRevocation(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"100"}}`)
	const grant = `{"application":{"id":"10","name":"Game"},"branch_id":"10","flags":0,"sku":{"id":"20"},"entitlements":[{"type":1,"application_id":"10","sku_id":"20"}]}`
	apply(t, s, "LIBRARY_APPLICATION_UPDATE", grant)
	if games := s.LibraryGames(); len(games) != 1 || !games[10] {
		t.Fatalf("initial selection = %v", games)
	}
	apply(t, s, "LIBRARY_APPLICATION_UPDATE", `{"application":{"id":"10","name":"Game"},"branch_id":"10","flags":0,"sku":{"id":"20"},"entitlements":[]}`)
	if _, visible := s.LibraryGames()[10]; visible {
		t.Fatal("revoked grant still exposed play status")
	}
	if _, err := s.WithLibraryLaunch(10, 20, func() error { t.Fatal("revoked grant reached the OS"); return nil }); err == nil {
		t.Fatal("revoked launch reported success")
	}
}

func TestLibrarySubscriptionPrivacy(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"100","premium_type":2}}`)
	row := `{"application":{"id":"10","name":"Game"},"branch_id":"10","flags":2,"sku":{"id":"20"},"entitlements":[{"type":2,"application_id":"10","sku_id":"20"}]}`
	apply(t, s, "LIBRARY_APPLICATION_UPDATE", row)
	check := func(want bool) {
		t.Helper()
		if got, _ := s.PlayingStatusPrivate(10, ""); got != want {
			t.Fatalf("subscription private = %t, want %t", got, want)
		}
	}
	check(true)
	apply(t, s, "USER_UPDATE", `{"id":"100","perks":{"active_perks_bitmask":[0]}}`)
	check(false)
	apply(t, s, "USER_UPDATE", `{"id":"100","premium_type":1,"perks":{"active_perks_bitmask":["1073741824"]}}`)
	check(true)
	apply(t, s, "LIBRARY_APPLICATION_UPDATE", `{"application":{"id":"10","name":"Game"},"branch_id":"10","flags":2,"sku":{"id":"20","premium":false},"entitlements":[{"type":2,"application_id":"10","sku_id":"20"}]}`)
	check(false)
	apply(t, s, "LIBRARY_APPLICATION_UPDATE", `{"application":{"id":"10","name":"Game"},"branch_id":"10","flags":2,"sku":{"id":"20"}}`)
	check(false)
}

func TestLibraryCatalogDuringPreferenceSave(t *testing.T) {
	const product = `{"application":{"id":"10","name":"Game"},"branch_id":"10","sku":{"id":"%d"},"flags":%d,"entitlements":[%s]}`
	const owned = `{"type":1,"application_id":"10","sku_id":"20"}`
	current := fmt.Sprintf(product, 20, 8, owned)
	saved := json.RawMessage(fmt.Sprintf(product, 20, 10, owned))
	for _, tc := range []struct {
		name, fresh string
		wantFlags   uint32
	}{
		{"removed", "", 0},
		{"revoked", fmt.Sprintf(product, 20, 16, ""), 18},
		{"replacement", fmt.Sprintf(product, 21, 16, ""), 16},
		{"overlay disabled", fmt.Sprintf(product, 20, 12, owned), 14},
	} {
		for _, first := range []string{"save", "catalog"} {
			t.Run(tc.name+"/"+first, func(t *testing.T) {
				s := New()
				s.BeginLibraryFetch()(json.RawMessage("["+current+"]"), nil)
				save, refresh := s.BeginLibraryPatch("10", "10"), s.BeginLibraryFetch()
				if first == "save" {
					save(saved, nil)
				}
				refresh(json.RawMessage("["+tc.fresh+"]"), nil)
				if first == "catalog" {
					save(saved, nil)
				}
				row := s.library.apps.branch(10, 10)
				if tc.fresh == "" {
					if row != nil {
						t.Fatal("save restored a removed game")
					}
				} else if row == nil || *row.Flags != tc.wantFlags {
					t.Fatalf("expected catalog flags plus the applicable privacy edit: %d", tc.wantFlags)
				}
				if tc.name == "overlay disabled" {
					if private, _ := s.PlayingStatusPrivate(10, ""); !private || !s.LibraryGames()[10] {
						t.Fatal("lost the privacy edit or the current grant")
					}
				} else if _, err := s.WithLibraryLaunch(10, 20, func() error { t.Fatal("retired product launched"); return nil }); err == nil {
					t.Fatal("accepted a retired grant")
				}
			})
		}
	}
}

func TestLibraryPreferenceCannotFollowReacquiredGame(t *testing.T) {
	s := New()
	catalog := json.RawMessage("[" + privateBranch + "]")
	s.BeginLibraryFetch()(catalog, nil)
	show := s.BeginLibraryPatch("10", "11")
	s.BeginLibraryFetch()(json.RawMessage("[]"), nil)
	s.BeginLibraryFetch()(catalog, nil)
	public := json.RawMessage(`{"application":{"id":"10","name":"Game"},"branch_id":"11","flags":0,"sku":{"id":"21"},"entitlements":[{"type":1,"application_id":"10","sku_id":"21","branches":["11"]}]}`)
	if show(public, nil) {
		t.Fatal("an old preference edit followed a reacquired product")
	}
	if private, _ := s.PlayingStatusPrivate(10, ""); !private {
		t.Fatal("the reacquired branch lost its privacy preference")
	}
}

func TestLibraryAuthorizationRotation(t *testing.T) {
	s := NewForAccount("100")
	apply(t, s, "READY", `{"user":{"id":"100"},"auth_session_id_hash":"same"}`)
	const master = `{"application":{"id":"10","name":"Game"},"branch_id":"10","sku":{"id":"20"},"flags":0,"entitlements":[{"type":1,"application_id":"10","sku_id":"20"}]}`
	catalog := json.RawMessage("[" + privateBranch + "," + master + "]")
	s.BeginLibraryFetch()(catalog, nil)
	if _, err := s.WithLibraryLaunch(10, 20, func() error { return nil }); err != nil {
		t.Fatal(err)
	}
	fetch, patch := s.BeginLibraryFetch(), s.BeginLibraryPatch("10", "10")
	apply(t, s, "AUTH_SESSION_CHANGE", `{"auth_session_id_hash":"same"}`)
	if fetch(catalog, nil) || patch(json.RawMessage(master), nil) {
		t.Fatal("the previous authorization restored the old grants")
	}
	s.BeginLibraryFetch()(nil, context.Canceled)
	if private, _ := s.PlayingStatusPrivate(10, ""); !private || len(s.LibraryGames()) != 0 {
		t.Fatal("exposed a game before the replacement catalog arrived")
	}
	if _, err := s.WithLibraryLaunch(10, 20, func() error { t.Fatal("launched after rotation"); return nil }); err == nil {
		t.Fatal("retired grant still accepted")
	}
	s.BeginLibraryFetch()(catalog, nil)
	if private, _ := s.PlayingStatusPrivate(10, ""); private || !s.LibraryGames()[10] {
		t.Fatal("new grants did not restore the selected master branch")
	}
}

func TestLibraryPrivacyAcrossReadyAndRequests(t *testing.T) {
	s := New()
	const ready = `{"user":{"id":"100"}}`
	apply(t, s, "READY", ready)
	check := func(want bool) {
		t.Helper()
		if got, _ := s.PlayingStatusPrivate(10, ""); got != want {
			t.Fatalf("private = %t, want %t", got, want)
		}
	}
	public := json.RawMessage(`{"application":{"id":"10","name":"Game"},"branch_id":"11","flags":0,"sku":{"id":"21"},"entitlements":[{"type":1,"application_id":"10","sku_id":"21","branches":["11"]}]}`)
	list := s.BeginLibraryFetch()
	oldPatch := s.BeginLibraryPatch("10", "11")
	s.BeginLibraryPatch("10", "11")(json.RawMessage(privateBranch), nil)
	oldPatch(public, nil)
	list(json.RawMessage("["+string(public)+"]"), nil)
	check(true)
	s.BeginLibraryPatch("10", "12")(public, nil)
	s.BeginLibraryFetch()(json.RawMessage(`[{"application":{"id":"10"},"branch_id":"11"}]`), nil)
	check(true)
	list = s.BeginLibraryFetch()
	oldPatch = s.BeginLibraryPatch("10", "11")
	apply(t, s, "READY", ready)
	list(json.RawMessage(`[]`), nil)
	oldPatch(public, nil)
	check(true)
	list = s.BeginLibraryFetch()
	s.BeginLibraryFetch()(json.RawMessage(`[]`), nil)
	list(json.RawMessage("["+privateBranch+"]"), nil)
	check(false)
	hide := s.BeginLibraryPatch("10", "11")
	s.BeginLibraryFetch()(json.RawMessage("["+string(public)+"]"), nil)
	hide(json.RawMessage(privateBranch), nil)
	check(true)
	oldPatch = s.BeginLibraryPatch("10", "11")
	apply(t, s, "LIBRARY_APPLICATION_UPDATE", privateBranch)
	s.BeginLibraryFetch()(json.RawMessage("["+privateBranch+"]"), nil)
	oldPatch(public, nil)
	check(true)
	apply(t, s, "READY", `{"user":{"id":"101"}}`)
	check(false)
}
