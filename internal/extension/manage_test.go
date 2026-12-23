package extension

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/Wailscord/app/sdk"
)

func TestManageOtherExtensions(t *testing.T) {
	needed := &fakeExt{m: sdk.Manifest{API: sdk.APIVersion, ID: "needed", Name: "Needed", Version: "1.0.0"}}
	other := &fakeExt{m: sdk.Manifest{API: sdk.APIVersion, ID: "other", Name: "Other", Version: "1.0.0", Settings: []sdk.Setting{
		{Key: "size", Label: "Size", Type: sdk.SettingNumber, Default: 1.0}, {Key: "key", Label: "Key", Type: sdk.SettingSecret, Default: "hidden"},
	}}}
	agent := &fakeExt{m: sdk.Manifest{API: sdk.APIVersion, ID: "agent", Name: "Agent", Version: "1.0.0", Permissions: []sdk.Permission{sdk.PermExtensions},
		Requires: []sdk.Dependency{{ID: "needed"}}}}
	r := newTestRegistry(t, needed, other, agent)
	r.StartAll(t.Context())
	defer r.StopAll(t.Context())
	call := func(from, method string, params any) (any, error) {
		raw, err := json.Marshal(params)
		if err != nil {
			t.Fatal(err)
		}
		return r.entries[from].host.serve(t.Context(), nil, method, raw)
	}

	if _, err := call("other", "extensions.list", nil); err == nil {
		t.Fatal("an extension without the permission got the list")
	}
	listed, err := call("agent", "extensions.list", nil)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(listed)
	if strings.Contains(string(raw), "hidden") || strings.Contains(string(raw), `"id":"agent"`) || !strings.Contains(string(raw), `"id":"other"`) {
		t.Fatalf("list = %s", raw)
	}

	if _, err := call("agent", "extensions.change", sdk.ChangeParams{Extension: "other", Key: "size", Value: json.RawMessage("5")}); err != nil {
		t.Fatal(err)
	}
	if info, _ := r.Get("other"); info.Settings["size"] != 5.0 {
		t.Fatalf("settings = %v", info.Settings)
	}
	if _, err := call("agent", "extensions.change", sdk.ChangeParams{Extension: "agent", Key: "size", Value: json.RawMessage("5")}); !errors.Is(err, errOwnExtension) {
		t.Fatalf("own settings: %v", err)
	}

	for _, enabled := range []bool{false, true} {
		if _, err := call("agent", "extensions.enable", sdk.EnableParams{Extension: "other", Enabled: enabled}); err != nil {
			t.Fatal(err)
		}
		if info, _ := r.Get("other"); info.Enabled != enabled {
			t.Fatalf("enabled = %v", info.Enabled)
		}
	}
	if _, err := call("agent", "extensions.enable", sdk.EnableParams{Extension: "needed", Enabled: false}); err == nil || r.status("agent") != StatusRunning {
		t.Fatalf("turned off its own dependency: %v", err)
	}
	if _, err := call("agent", "extensions.enable", sdk.EnableParams{Extension: "missing", Enabled: true}); !errors.Is(err, ErrUnknownExtension) {
		t.Fatalf("missing: %v", err)
	}
}
