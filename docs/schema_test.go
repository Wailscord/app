package docs

import (
	"encoding/json"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/Wailscord/app/sdk"
)

type schema struct {
	Properties map[string]schema `json:"properties"`
	Items      *schema           `json:"items"`
	Enum       []string          `json:"enum"`
}

func TestSchemaNamesEveryManifestField(t *testing.T) {
	b, err := os.ReadFile("public/manifest.schema.json")
	if err != nil {
		t.Fatal(err)
	}
	var root schema
	if err := json.Unmarshal(b, &root); err != nil {
		t.Fatal(err)
	}
	compare(t, "manifest", root, reflect.TypeFor[sdk.Manifest]())

	var permissions, platforms []string
	for _, p := range sdk.Permissions {
		permissions = append(permissions, string(p))
	}
	for _, p := range sdk.Platforms {
		platforms = append(platforms, string(p))
	}
	if got := root.Properties["permissions"].Items.Enum; !slices.Equal(got, permissions) {
		t.Errorf("permissions: got %v, want %v", got, permissions)
	}
	if got := root.Properties["platforms"].Items.Enum; !slices.Equal(got, platforms) {
		t.Errorf("platforms: got %v, want %v", got, platforms)
	}
}

func compare(t *testing.T, name string, s schema, typ reflect.Type) {
	t.Helper()
	for typ.Kind() == reflect.Pointer || typ.Kind() == reflect.Slice && typ.Elem().Kind() != reflect.Uint8 {
		typ = typ.Elem()
	}
	if s.Items != nil {
		s = *s.Items
	}
	if typ.Kind() != reflect.Struct {
		return
	}
	seen := map[string]bool{}
	for i := range typ.NumField() {
		field := typ.Field(i)
		key, _, _ := strings.Cut(field.Tag.Get("json"), ",")
		seen[key] = true
		sub, ok := s.Properties[key]
		if !ok {
			t.Errorf("%s lacks %q", name, key)
			continue
		}
		compare(t, name+"."+key, sub, field.Type)
	}
	for key := range s.Properties {
		if !seen[key] {
			t.Errorf("%s has %q, which the manifest doesn't know", name, key)
		}
	}
}
