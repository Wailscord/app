package sdk

import (
	"strings"
	"testing"
)

const (
	clockEntry = `{"path":"extensions/clock","manifest":{"api":1,"id":"clock","name":"Clock","version":"1.0.0"},"packages":[{"file":"clock.zip"}]}`
	notesEntry = `{"path":"extensions/notes","manifest":{"api":1,"id":"notes","name":"Notes","version":"2.0.0"},"packages":[]}`
)

func TestParseReleases(t *testing.T) {
	single, err := ParseReleases([]byte(`{"manifest":{"api":1,"id":"a","name":"A","version":"1.0.0"},"packages":[{"file":"a.zip"}]}`))
	if err != nil || len(single) != 1 || single[0].Path != "" || single[0].Manifest.ID != "a" || single[0].Packages[0].File != "a.zip" {
		t.Fatalf("single = %+v, %v", single, err)
	}
	several, err := ParseReleases([]byte(`{"extensions":[` + clockEntry + "," + notesEntry + `]}`))
	if err != nil || len(several) != 2 || several[0].Path != "extensions/clock" || several[0].Packages[0].File != "clock.zip" || several[1].Manifest.Version != "2.0.0" {
		t.Fatalf("several = %+v, %v", several, err)
	}
}

func TestParseReleasesKeepsValidExtensions(t *testing.T) {
	future := strings.Replace(notesEntry, `"version"`, `"permissions":["telepathy"],"version"`, 1)
	valid, err := ParseReleases([]byte(`{"extensions":[` + future + "," + clockEntry + `]}`))
	if err == nil || !strings.Contains(err.Error(), "telepathy") || len(valid) != 1 || valid[0].Manifest.ID != "clock" {
		t.Fatalf("valid = %+v, %v", valid, err)
	}
}

func TestParseReleasesRefusesMistakes(t *testing.T) {
	for want, file := range map[string]string{
		"unexpected end":    `{"extensions":[`,
		"name is required":  `{"manifest":{"api":1,"id":"a","version":"1.0.0"}}`,
		"invalid id":        `{}`,
		"lists no":          `{"extensions":[]}`,
		"can't have":        strings.Replace(clockEntry, "clock", "other", 1),
		`same id "clock"`:   `{"extensions":[` + clockEntry + "," + strings.Replace(clockEntry, "extensions/clock", "extensions/copy", 1) + `]}`,
		"extensions/notes:": `{"extensions":[` + clockEntry + "," + strings.Replace(notesEntry, "2.0.0", "2", 1) + `]}`,
		"invalid path":      `{"extensions":[` + strings.Replace(clockEntry, "extensions/clock", "extensions/../clock", 1) + `]}`,
		`invalid path ""`:   `{"extensions":[` + strings.Replace(clockEntry, "extensions/clock", "", 1) + `]}`,
	} {
		if releases, err := ParseReleases([]byte(file)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %+v, %v", want, releases, err)
		}
	}
}
