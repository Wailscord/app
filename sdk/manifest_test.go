package sdk

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestManifest(t *testing.T) {
	input := json.RawMessage(`{"type":"object","properties":{"id":{"type":"string"}}}`)
	good := Tool{Name: "read_note", Title: "Read", Description: "Reads.", Class: ToolRead, Input: input,
		References: []ToolReference{{Argument: "id", Kind: EntityChannel}}}
	with := func(change func(*Tool)) Tool {
		tool := good
		change(&tool)
		return tool
	}
	for name, tc := range map[string]struct {
		m    Manifest
		want string
	}{
		"valid":                {Manifest{Backend: &Backend{WASM: "a.wasm"}, Tools: []Tool{good}}, ""},
		"tool of the frontend": {Manifest{Frontend: "a.js", Tools: []Tool{with(func(t *Tool) { t.Frontend = true })}}, ""},
		"tool without program": {Manifest{Frontend: "a.js", Tools: []Tool{good}}, "nothing that runs it"},
		"repeated":             {Manifest{Tools: []Tool{good, good}}, "duplicate tool"},
		"name":                 {Manifest{Tools: []Tool{with(func(t *Tool) { t.Name = "Read Note" })}}, "invalid tool name"},
		"class":                {Manifest{Tools: []Tool{with(func(t *Tool) { t.Class = "" })}}, "unknown class"},
		"schema":               {Manifest{Tools: []Tool{with(func(t *Tool) { t.Input = json.RawMessage(`[]`) })}}, "JSON Schema"},
		"missing argument":     {Manifest{Tools: []Tool{with(func(t *Tool) { t.References = []ToolReference{{Argument: "x", Kind: EntityUser}} })}}, "input lacks"},
		"unknown object":       {Manifest{Tools: []Tool{with(func(t *Tool) { t.References = []ToolReference{{Argument: "id", Kind: "thing"}} })}}, "known kind"},
		"unknown access":       {Manifest{Tools: []Tool{with(func(t *Tool) { t.References = []ToolReference{{Argument: "id", Kind: EntityUser, Access: "own"}} })}}, "unknown access"},
		"setting dependency":   {Manifest{Settings: []Setting{{Key: "a", Label: "A", Type: SettingBool, Requires: "debug"}}}, "not a dependency"},
		"declared dependency": {Manifest{Requires: []Dependency{{ID: "debug", Optional: true}},
			Settings: []Setting{{Key: "a", Label: "A", Type: SettingBool, Requires: "debug"}}}, ""},
		"wrong default":     {Manifest{Settings: []Setting{{Key: "a", Label: "A", Type: SettingBool, Default: "yes"}}}, "doesn't fit"},
		"unknown option":    {Manifest{Settings: []Setting{{Key: "a", Label: "A", Type: SettingSelect, Default: "b", Options: []SelectOption{{"a", "A"}}}}}, "doesn't fit"},
		"empty select":      {Manifest{Settings: []Setting{{Key: "a", Label: "A", Type: SettingSelect}}}, "needs options"},
		"known option":      {Manifest{Settings: []Setting{{Key: "a", Label: "A", Type: SettingSelect, Default: "a", Options: []SelectOption{{"a", "A"}}}}}, ""},
		"empty label":       {Manifest{Settings: []Setting{{Key: "a", Type: SettingBool}}}, "label is required"},
		"empty dependency":  {Manifest{Requires: []Dependency{{}}}, "invalid dependency"},
		"both backends":     {Manifest{Backend: &Backend{WASM: "a.wasm", Native: "a"}}, "either wasm or native"},
		"native everywhere": {Manifest{Backend: &Backend{Native: "a"}}, "list its platforms"},
		"native on Android": {Manifest{Platforms: []Platform{Linux, Android}, Backend: &Backend{Native: "a"}}, "Android can't"},
		"native":            {Manifest{Platforms: []Platform{Linux}, Backend: &Backend{Native: "bin/a"}}, ""},
		"outside path":      {Manifest{Frontend: "../a.js"}, "invalid frontend"},
		"style without ui":  {Manifest{Styles: []string{"a.css"}}, "invalid style"},
		"permission":        {Manifest{Permissions: []Permission{"root"}}, "unknown permission"},
		"platform":          {Manifest{Platforms: []Platform{"beos"}}, "unknown platform"},
	} {
		tc.m.API, tc.m.ID, tc.m.Name, tc.m.Version = 1, "notes", "Notes", "1.0.0"
		err := tc.m.Validate()
		if (err == nil) != (tc.want == "") || err != nil && !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: %v, want %q", name, err, tc.want)
		}
	}
}
