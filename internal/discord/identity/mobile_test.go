package identity

import (
	"encoding/json"
	"math/rand/v2"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

var testPhone = Host{
	OSVersion: "16", PreferredLanguages: []string{"sk-SK", "en-US"}, Timezone: "Europe/Bratislava",
	Phone: &Phone{Device: "malachite", Model: "24095PCADG", SDK: "36", Installer: "com.android.vending"},
}

func newMobileIdentity(t *testing.T, statePath string, seed byte) *Identity {
	t.Helper()
	now := func() time.Time { return time.Date(2026, 12, 23, 12, 0, 0, 5, time.UTC) }
	id, err := New(mobileBuild, Options{Host: &testPhone, StatePath: statePath, Now: now, Random: rand.NewChaCha8([32]byte{seed})})
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func TestMobileSuperProperties(t *testing.T) {
	id := newMobileIdentity(t, "", 1)
	id.SetAuthToken("token")
	raw := id.SuperProperties()
	base := []string{
		"os", "browser", "device", "device_model_name", "system_locale", "has_client_mods", "client_version", "release_channel",
		"device_vendor_id", "design_id", "browser_user_agent", "browser_version", "os_version", "os_version_is_release", "os_sdk_version",
		"client_build_number", "client_event_source", "client_launch_id", "install_source", "launch_signature",
	}
	if got, want := keys(t, raw), append(slices.Clone(base), "client_heartbeat_session_id", "client_app_state"); !slices.Equal(got, want) {
		t.Fatalf("keys = %v\nwant %v", got, want)
	}
	var p map[string]any
	if err := json.Unmarshal(raw, &p); err != nil {
		t.Fatal(err)
	}
	for key, want := range map[string]any{
		"os": "Android", "browser": "Discord Android", "device": "malachite", "system_locale": "sk-SK", "client_version": "359.24 - rn",
		"release_channel": "googleRelease", "os_version": "16", "os_sdk_version": "36", "client_build_number": 35902400000000.0,
		"browser_user_agent": "", "client_event_source": nil, "launch_signature": "1798027200000000005", "client_app_state": "active",
	} {
		if p[key] != want {
			t.Errorf("%s = %v; want %v", key, p[key], want)
		}
	}
	if !id.Mobile() || id.UserAgent() != "Discord-Android/359024;RNA" || id.Locale() != "en-US" {
		t.Errorf("mobile = %t, user agent = %q, locale = %q", id.Mobile(), id.UserAgent(), id.Locale())
	}

	fast, _ := id.IdentifyProperties()
	want := append(slices.Clone(base), "client_heartbeat_session_id", "client_app_state", "is_fast_connect", "gateway_connect_reasons")
	if got := keys(t, fast); !slices.Equal(got, want) {
		t.Errorf("fast connect keys = %v\nwant %v", got, want)
	}
	id.SetAppFocused(false)
	if err := json.Unmarshal(id.SuperProperties(), &p); err != nil || p["client_app_state"] != "background" {
		t.Errorf("state in the background = %v, %v", p["client_app_state"], err)
	}
}

func TestDeviceVendorIDStays(t *testing.T) {
	path := filepath.Join(t.TempDir(), "identity.json")
	first := newMobileIdentity(t, path, 1).super.get("device_vendor_id")
	if second := newMobileIdentity(t, path, 2).super.get("device_vendor_id"); first != second || first == "" {
		t.Errorf("device_vendor_id changed from %v to %v", first, second)
	}
}
