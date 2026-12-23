package updates

import (
	"database/sql"
	"fmt"
	"maps"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

const coreHash = "2f3179d84694f2d2f55180ab94dcdf61e3616fedc2d656c6b0faeed5d7893430"

func moduleTarget() Target {
	target := pinned
	target.Modules = map[string]Module{"discord_desktop_core": {Version: 1, Required: true, SHA256: coreHash}}
	return target
}

func moduleManifest(revision int) string {
	return fmt.Sprintf(`{"full":{"host_version":[0,0,427]},"metadata_version":101316,"required_update":true,
		"required_modules":["discord_desktop_core"],"modules":{"discord_desktop_core":{
		"full":{"module_version":%d,"host_version":[0,0,427],"package_sha256":%q},
		"deltas":[{"module_version":7,"host_version":[0,0,426]}]}}}`, revision, coreHash)
}

func TestHostPackageRelease(t *testing.T) {
	f := newFake()
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	target := moduleTarget()
	target.HostSHA256 = PinnedHostSHA256
	c := New(f, target, Options{SkipInstalled: true, PlatformVersion: "-"})
	const full = `"full":{"host_version":[0,0,427]`
	other := strings.Repeat("b", 64)
	for _, tc := range []struct {
		name, fields, digest string
		level                Level
		invalid              bool
	}{
		{"matching", `,"package_sha256":"` + PinnedHostSHA256 + `"`, PinnedHostSHA256, LevelNone, false},
		{"case only", `,"package_sha256":"` + strings.ToUpper(PinnedHostSHA256) + `"`, PinnedHostSHA256, LevelNone, false},
		{"repack", `,"package_sha256":"` + other + `"`, other, LevelHostChanged, false},
		{"missing", "", "", LevelNone, true},
		{"invalid", `,"package_sha256":"abc"`, "", LevelNone, true},
		{"module", `,"module_version":1,"package_sha256":"` + other + `"`, "", LevelNone, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			body := strings.Replace(moduleManifest(1), full, full+tc.fields, 1)
			f.set(manifestPath, body)
			s, err := c.Check(t.Context())
			if (err != nil) != tc.invalid || (len(s.Errors) != 0) != tc.invalid || s.Level != tc.level ||
				s.HostOutdated || s.HostRepacked != (tc.level == LevelHostChanged) || s.LatestHostSHA256 != tc.digest ||
				s.LatestHost != pinned.HostVersion || s.LatestWebBuild != pinned.WebBuildNumber || !maps.Equal(s.LatestModules, target.Modules) {
				t.Fatalf("host package check = %+v, %v", s, err)
			}
		})
	}
	next := strings.Replace(moduleManifest(1), full, full+`,"package_sha256":"`+other+`"`, 1)
	f.set(manifestPath, strings.ReplaceAll(next, "0,0,427", "0,0,428"))
	if s, err := c.Check(t.Context()); err != nil || !s.HostOutdated || s.HostRepacked || s.LatestHostSHA256 != other {
		t.Fatalf("new host reported as a repack: %+v, %v", s, err)
	}
}

func TestModuleRelease(t *testing.T) {
	f := newFake()
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	c := New(f, moduleTarget(), Options{SkipInstalled: true, PlatformVersion: "-"})
	current := moduleManifest(1)
	for _, tc := range []struct {
		name, body string
		level      Level
	}{
		{"matching package", current, LevelNone},
		{"different delta", strings.Replace(current, `"module_version":7`, `"module_version":9`, 1), LevelNone},
		{"module patch", moduleManifest(2), LevelHostChanged},
		{"same revision repackaged", strings.Replace(current, coreHash, strings.Repeat("d", 64), 1), LevelHostChanged},
		{"now optional", strings.Replace(current, `["discord_desktop_core"]`, `[]`, 1), LevelHostChanged},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f.set(manifestPath, tc.body)
			s, err := c.Check(t.Context())
			if err != nil || s.Level != tc.level || s.HostOutdated || s.NativeOutdated || s.WebOutdated || !s.HostRequired {
				t.Fatalf("Check = %+v, %v; want %s with unchanged host, metadata and web build", s, err, tc.level)
			}
			if tc.level == LevelNone {
				if s.ModulesOutdated || len(s.ModuleChanges) != 0 {
					t.Fatalf("unexpected warning for %v", s.ModuleChanges)
				}
			} else if !s.ModulesOutdated || !slices.Equal(s.ModuleChanges, []string{"discord_desktop_core"}) {
				t.Fatalf("missing public module change: %+v", s)
			}
		})
	}
}

func TestInvalidModuleFeedPreservesOtherSources(t *testing.T) {
	f := newFake()
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	c := New(f, moduleTarget(), Options{SkipInstalled: true, PlatformVersion: "-"})
	current := moduleManifest(1)
	for _, data := range []string{
		manifestBody(pinned.HostVersion, pinned.NativeBuildNumber),
		moduleManifest(0),
		strings.Replace(current, `"module_version":1`, `"module_version":"unknown"`, 1),
		strings.Replace(current, `"module_version":1`, `"module_version":4294967296`, 1),
		strings.Replace(current, `"module_version":1,"host_version":[0`, `"module_version":1,"host_version":[null`, 1),
		strings.ReplaceAll(current, "discord_desktop_core", "phoenix_core"),
		strings.Replace(current, `"required_modules":["discord_desktop_core"]`, `"required_modules":false`, 1),
		strings.Replace(current, `["discord_desktop_core"]`, `["discord_unknown"]`, 1),
		strings.Replace(current, coreHash, "00", 1),
		strings.Replace(current, "0,0,427", "0,0,428", 1),
	} {
		f.set(manifestPath, data)
		s, err := c.Check(t.Context())
		if err == nil || len(s.Errors) != 1 || s.LatestHost == "" || s.LatestWebBuild != pinned.WebBuildNumber || len(s.ModuleChanges) != 0 {
			t.Fatalf("invalid inventory reported %+v, %v", s, err)
		}
	}
}

func TestModuleInventoryChanges(t *testing.T) {
	f := newFake()
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	target := moduleTarget()
	target.Modules["discord_old"] = Module{Version: 1, SHA256: coreHash}
	c := New(f, target, Options{SkipInstalled: true, PlatformVersion: "-"})
	const added = `"discord_extra":{"full":{"host_version":[0,0,427],"module_version":1,"package_sha256":"` + coreHash + `"}}`
	f.set(manifestPath, strings.Replace(moduleManifest(1), `"modules":{`, `"modules":{`+added+`,`, 1))
	s, err := c.Check(t.Context())
	if err != nil || !s.ModulesOutdated || !slices.Equal(s.ModuleChanges, []string{"discord_extra", "discord_old"}) {
		t.Fatalf("changed optional packages: %+v, %v", s, err)
	}
	f.set(manifestPath, strings.ReplaceAll(moduleManifest(1), "0,0,427", "0,0,428"))
	s, err = c.Check(t.Context())
	if err != nil || !s.HostOutdated || s.ModulesOutdated || len(s.ModuleChanges) != 0 {
		t.Fatalf("compared package revisions across hosts: %+v, %v", s, err)
	}
}

func installModules(t *testing.T, root, inventory string) {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(root, "installer.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`UPDATE key_values SET value=json_set(value, '$[1].modules', json(?)) WHERE key='host/app/stable/osx/arm64'`, inventory); err != nil {
		t.Fatal(err)
	}
}

const installedCore = `{"install_state":"Installed","module_version":{"version":3,"module":{"name":"discord_desktop_core",
	"host_version":{"version":[0,0,427],"host":{"name":"app","release_channel":"stable","platform":"osx","arch":"arm64"}}}}}`

func TestSelectedModuleRollout(t *testing.T) {
	root := writeFixtureClient(t)
	inventory := "[" + strings.Join([]string{installedCore,
		strings.Replace(installedCore, "discord_desktop_core", "discord_new", 1),
		strings.Replace(installedCore, "Installed", "PendingInstall", 1),
		strings.Replace(strings.Replace(installedCore, "Installed", "PendingDelete", 1), `"version":3`, `"version":9`, 1),
		strings.Replace(installedCore, "0,0,427", "0,0,428", 1),
		strings.Replace(installedCore, `"app"`, `"phoenix"`, 1),
	}, ",") + "]"
	installModules(t, root, inventory)
	f := newFake()
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	f.set(manifestPath, moduleManifest(1))
	c := New(f, moduleTarget(), localOptions(root))
	s, err := c.Check(t.Context())
	if err != nil || s.Level != LevelHostChanged || s.ModulesOutdated || s.LocalHostAhead || s.Installed == nil ||
		!maps.Equal(s.Installed.Modules, map[string]int{"discord_new": 3, "discord_desktop_core": 3}) ||
		!slices.Equal(s.ModuleChanges, []string{"discord_desktop_core", "discord_new"}) || len(s.Installed.Problems) != 2 {
		t.Fatalf("installed-only update: %+v, %+v, %v", s, s.Installed, err)
	}
	f.set(manifestPath, moduleManifest(2))
	s, err = c.Check(t.Context())
	if err != nil || !s.ModulesOutdated || !slices.Equal(s.ModuleChanges, []string{"discord_desktop_core", "discord_new"}) {
		t.Fatalf("duplicate or missing patches: %+v, %v", s, err)
	}
	writeInstallFile(t, root, "install-state/app.toml", `next = "0.0.426"`)
	f.set(manifestPath, moduleManifest(1))
	s, err = c.Check(t.Context())
	if err != nil || s.Level != LevelNone || s.Installed == nil || len(s.Installed.Modules) != 0 {
		t.Fatalf("non-selected module leaked: %+v, %v", s, err)
	}
}
