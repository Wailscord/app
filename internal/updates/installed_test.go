package updates

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

func writeInstallFile(t *testing.T, root, name, data string) {
	t.Helper()
	path := filepath.Join(root, name)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(data), 0o644); err != nil {
		t.Fatal(err)
	}
}

func writeAppInfo(t *testing.T, root, dir, version, channel string) {
	t.Helper()
	writeInstallFile(t, root, dir+"/resources/build_info.json", fmt.Sprintf(`{"version":%q,"releaseChannel":%q}`, version, channel))
}

func localOptions(root string) Options {
	return Options{Root: root, Channel: "stable", Platform: "osx", Arch: "arm64", PlatformVersion: "-"}
}

func TestInstalledMarkerOverridesInstaller(t *testing.T) {
	root := writeFixtureClient(t)
	writeInstallFile(t, root, "install-state/app.toml", " # launcher\r\n\tnext = \"0.0.426\"  # selected\r\n")
	writeInstallFile(t, root, "install-state/phoenix.toml", `next = "2.0.101321"`)
	writeAppInfo(t, root, "phoenix-2.0.101321", "2.0.101321", "stable")
	writeAppInfo(t, root, "app-0.0.426", "0.0.426", "stable")
	writeInstallFile(t, root, "app-0.0.426/Discord.exe", "Chrome/150.1.2.3 Electron/42.0.1")
	writeAppInfo(t, root, "app-0.0.428", "0.0.428", "stable")
	writeAppInfo(t, root, "app-0.0.429", "0.0.429", "stable")

	t.Chdir(filepath.Dir(root))
	dir := "copy + #%& [app] ' $"
	if os.PathSeparator != '\\' {
		dir += "?"
	}
	if err := os.Rename(root, dir); err != nil {
		t.Fatal(err)
	}
	in := ReadInstalled(localOptions(dir))
	if in == nil || in.HostVersion != "0.0.426" || in.BuildInfoVersion != "0.0.426" ||
		in.ElectronVersion != "42.0.1" || in.ChromeVersion != "150.1.2.3" ||
		in.LatestHostVersion != "0.0.428" || in.NativeBuildNumber != 101400 || len(in.Problems) != 0 {
		t.Fatalf("ReadInstalled() = %+v, want selected 426 with its runtime and cached manifest 428", in)
	}
}

func TestStagedReleaseBeforePublicFeed(t *testing.T) {
	f := newFake()
	f.set(manifestPath, manifestBody(pinned.HostVersion, pinned.NativeBuildNumber))
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	for _, tc := range []struct {
		name, version string
		web           int
		want          Level
	}{
		{"older installation", "0.0.99", 300000, LevelNone},
		{"host rollout", "0.0.1000", 695694, LevelHostChanged},
		{"web rollout", "0.0.427", 696000, LevelWebChanged},
		{"both", "0.0.428", 696000, LevelHostChanged},
		{"Phoenix only", "", 696000, LevelNone},
	} {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			writeInstallFile(t, root, "install-state/phoenix.toml", `next = "2.0.101321"`)
			writeAppInfo(t, root, "phoenix-2.0.101321", "2.0.101321", "stable")
			if tc.version != "" {
				writeAppInfo(t, root, "app-"+tc.version, tc.version, "stable")
			}
			log := fmt.Sprintf("[now] [BUILD INFO] Release Channel: stable, Build Number: %d, Version Hash: %s\n", tc.web, pinned.WebVersionHash)
			writeInstallFile(t, root, "logs/renderer_js.log", log+"[now] [BUILD INFO] Release Channel: canary, Build Number: 999999, Version Hash: "+strings.Repeat("d", 40)+"\n")
			s, err := New(f, pinned, localOptions(root)).Check(t.Context())
			if err != nil || s.Level != tc.want || s.HostOutdated || s.WebOutdated || s.NativeOutdated {
				t.Fatalf("Check() = %+v, %v, want %s and matching public releases", s, err, tc.want)
			}
			if s.LocalHostAhead != (tc.want == LevelHostChanged) || s.LocalWebAhead != (tc.version != "" && tc.web > pinned.WebBuildNumber) {
				t.Fatalf("wrong update sources: %+v", s)
			}
		})
	}
}

func TestInstalledRendererReplaced(t *testing.T) {
	root := t.TempDir()
	writeAppInfo(t, root, "app-"+pinned.HostVersion, pinned.HostVersion, "stable")
	f := newFake()
	f.set(manifestPath, manifestBody(pinned.HostVersion, pinned.NativeBuildNumber))
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	checker := New(f, pinned, localOptions(root))
	line := func(build int, hash string) string {
		return fmt.Sprintf("[now] [BUILD INFO] Release Channel: stable, Build Number: %d, Version Hash: %s\n", build, hash)
	}
	other := strings.Repeat("a", 40)
	prior := line(pinned.WebBuildNumber, pinned.WebVersionHash)
	replaced := line(pinned.WebBuildNumber, other)
	large := strings.Repeat("x", 1<<20+100) + "\n"
	for _, tc := range []struct {
		name, log string
		warn      bool
	}{
		{"same build with a new hash", prior + replaced, true},
		{"restored", replaced + prior, false},
		{"older renderer", line(pinned.WebBuildNumber-1, other), false},
		{"truncated last hash", prior + replaced[:len(replaced)-15], false},
		{"large entries around last start", prior + large + replaced + large, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			writeInstallFile(t, root, "logs/renderer_js.log", tc.log)
			s, err := checker.Check(t.Context())
			if err != nil || s.LocalWebRepacked != tc.warn || s.WebOutdated || s.LocalWebAhead ||
				(s.Level == LevelWebChanged) != tc.warn || s.Level == LevelHostChanged {
				t.Fatalf("installed renderer: %+v, %v", s, err)
			}
		})
	}
}

func TestSelectedRuntimeChanges(t *testing.T) {
	root := t.TempDir()
	writeAppInfo(t, root, "app-"+pinned.HostVersion, pinned.HostVersion, "stable")
	f := newFake()
	f.set(manifestPath, manifestBody(pinned.HostVersion, pinned.NativeBuildNumber))
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	pin := pinned
	pin.Runtime = RuntimeVersions{Electron: "44.12.1", Chromium: "152.0.7977.169"}
	checker := New(f, pin, localOptions(root))
	check := func(want RuntimeVersions) {
		t.Helper()
		s, err := checker.Check(t.Context())
		if err != nil || s.RuntimeChanges != want || (s.Level == LevelHostChanged) != (want != (RuntimeVersions{})) ||
			s.HostOutdated || s.NativeOutdated || s.WebOutdated {
			t.Fatalf("runtime changes = %+v, want %+v: %+v, %v", s.RuntimeChanges, want, s, err)
		}
	}
	check(RuntimeVersions{})
	const framework = "app-0.0.427/Discord.app/Contents/Frameworks/Electron Framework.framework/"
	const plist = framework + "Resources/Info.plist"
	const binary = framework + "Versions/A/Electron Framework"
	writeInstallFile(t, root, plist, "<key>CFBundleVersion</key><string>44.12.2</string>")
	check(RuntimeVersions{Electron: "44.12.2"})
	writeInstallFile(t, root, binary, "Chrome/152.0.7977.170 Electron/44.12.2")
	check(RuntimeVersions{Electron: "44.12.2", Chromium: "152.0.7977.170"})
	if err := os.Remove(filepath.Join(root, plist)); err != nil {
		t.Fatal(err)
	}
	check(RuntimeVersions{Electron: "44.12.2", Chromium: "152.0.7977.170"})

	path := filepath.Join(root, binary)
	st, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	writeInstallFile(t, root, "replacement", "Chrome/152.0.7977.171 Electron/44.12.1")
	replacement := filepath.Join(root, "replacement")
	if err := os.Chtimes(replacement, st.ModTime(), st.ModTime()); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(replacement, path); err != nil {
		t.Fatal(err)
	}
	check(RuntimeVersions{Chromium: "152.0.7977.171"})
	writeInstallFile(t, root, binary, "Chrome/152.0.7977.169 Electron/44.12.1\n")
	check(RuntimeVersions{})

	writeAppInfo(t, root, "app-0.0.426", "0.0.426", "stable")
	writeInstallFile(t, root, "app-0.0.426/Discord.exe", "Chrome/151.0.1.1 Electron/43.0.0")
	writeInstallFile(t, root, "install-state/app.toml", `next = "0.0.426"`)
	check(RuntimeVersions{})
	writeInstallFile(t, root, "app-0.0.426/Discord.exe", "older host with no Chrome token")
	check(RuntimeVersions{})
}

func TestInstalledCheckFailures(t *testing.T) {
	root := writeFixtureClient(t)
	f := newFake()
	f.set(manifestPath, manifestBody(pinned.HostVersion, pinned.NativeBuildNumber))
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	pin := pinned
	pin.Runtime = RuntimeVersions{Electron: "44.12.1", Chromium: "152.0.7977.169"}
	pin.Archives = PinnedArchives()
	checker := New(f, pin, localOptions(root))
	check := func(source string) {
		t.Helper()
		s, err := checker.Check(t.Context())
		if s.Installed == nil || s.Installed.ElectronVersion != pin.Runtime.Electron || s.LatestHost != pin.HostVersion ||
			s.LatestWebBuild != pin.WebBuildNumber || s.Level != LevelNone || len(s.ArchiveChanges) != 0 || s.RuntimeChanges != (RuntimeVersions{}) {
			t.Fatalf("failed %q check lost evidence or reported a release: %+v, %v", source, s, err)
		}
		if source == "" {
			if err != nil || len(s.Errors) != 0 {
				t.Fatalf("unexpected check failure: %v, %v", s.Errors, err)
			}
			return
		}
		if err == nil || len(s.Errors) != 1 || !strings.Contains(s.Errors[0], source) ||
			!slices.Contains(s.Installed.Problems, s.Errors[0]) || !strings.Contains(err.Error(), s.Errors[0]) ||
			strings.Contains(err.Error(), root) || strings.Contains(err.Error(), "9876543210") {
			t.Fatalf("failed %q check: errors = %v, problems = %v, err = %v", source, s.Errors, s.Installed.Problems, err)
		}
	}
	check("")
	const binary = "app-0.0.427/Discord.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework"
	writeInstallFile(t, root, binary, "Electron/44.12.1")
	check("Chromium")
	writeInstallFile(t, root, binary, "Chrome/152.0.7977.169 Electron/44.12.1")
	plist := filepath.Join(root, "app-0.0.427/Discord.app/Contents/Frameworks/Electron Framework.framework/Resources/Info.plist")
	if err := os.Remove(plist); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(plist, 0o755); err != nil {
		t.Fatal(err)
	}
	check("Info.plist")
	if err := os.Remove(plist); err != nil {
		t.Fatal(err)
	}
	archive := filepath.Join(root, "app-0.0.427/Discord.app/Contents/Resources/app.asar")
	if err := os.Mkdir(archive, 0o755); err != nil {
		t.Fatal(err)
	}
	check("app.asar")
	if err := os.Remove(archive); err != nil {
		t.Fatal(err)
	}
	check("")
	writeInstallFile(t, root, "logs/renderer_js.log", "[now] [BUILD INFO] Release Channel: stable, Build Number: 987654321098765432109876543210, Version Hash: "+pin.WebVersionHash)
	check("renderer_js.log")

	f.status[manifestPath] = 503
	if err := os.Mkdir(archive, 0o755); err != nil {
		t.Fatal(err)
	}
	s, err := checker.Check(t.Context())
	if err == nil || len(s.Errors) != 3 || s.LatestWebBuild != pin.WebBuildNumber || s.Level != LevelNone {
		t.Fatalf("combined failures lost an error or the web result: %+v, %v", s, err)
	}
	messages := strings.Join(s.Errors, "\n")
	for _, source := range []string{"host manifest", "app.asar", "renderer_js.log"} {
		if !strings.Contains(err.Error(), source) || !strings.Contains(messages, source) {
			t.Errorf("missing %s failure: %v, %v", source, s.Errors, err)
		}
	}
}

func TestSelectedElectronArchives(t *testing.T) {
	root := writeFixtureClient(t)
	const host = "app-0.0.427/Discord.app/Contents/Resources/app.asar"
	const core = "app-0.0.427/modules/discord_desktop_core-1/discord_desktop_core/core.asar"
	one := strings.Replace(installedCore, `"version":3`, `"version":1`, 1)
	pending := strings.Replace(installedCore, "Installed", "PendingInstall", 1)
	installModules(t, root, "["+one+","+pending+"]")
	writeInstallFile(t, root, strings.Replace(core, "core-1", "core-3", 1), "pending")
	writeInstallFile(t, root, strings.Replace(host, "app-0.0.427", "phoenix-2.0.101321", 1), "ignored")
	target := moduleTarget()
	target.Archives = map[string]string{
		"app.asar":  "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
		"core.asar": "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
	}
	f := newFake()
	f.set(manifestPath, moduleManifest(1))
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	checker := New(f, target, localOptions(root))
	for _, tc := range []struct {
		app, core string
		want      []string
	}{
		{"abc", "hello", nil},
		{"abd", "hello", []string{"app.asar"}},
		{"abc", "world", []string{"core.asar"}},
		{"abd", "world", []string{"app.asar", "core.asar"}},
		{"abc", "hello", nil},
	} {
		writeInstallFile(t, root, host, tc.app)
		writeInstallFile(t, root, core, tc.core)
		s, err := checker.Check(t.Context())
		if err != nil || !slices.Equal(s.ArchiveChanges, tc.want) || (s.Level == LevelHostChanged) != (tc.want != nil) ||
			s.HostRepacked || s.ModulesOutdated || len(s.ModuleChanges) > 0 || len(s.Installed.Problems) > 0 {
			t.Fatalf("installed %q, %q: %+v, %v, want changes %v", tc.app, tc.core, s, err, tc.want)
		}
	}
	installModules(t, root, "["+installedCore+"]")
	if s, err := checker.Check(t.Context()); err != nil || len(s.ArchiveChanges) != 0 || !slices.Equal(s.ModuleChanges, []string{desktopCore}) {
		t.Fatalf("compared core hashes across revisions: %+v, %v", s, err)
	}
	writeInstallFile(t, root, "install-state/app.toml", `next = "0.0.426"`)
	writeInstallFile(t, root, strings.Replace(host, "427", "426", 1), "earlier")
	if s, err := checker.Check(t.Context()); err != nil || s.Level != LevelNone || len(s.ArchiveChanges) != 0 {
		t.Fatalf("compared archives across host releases: %+v, %v", s, err)
	}
}

func TestInstalledArchiveRefusesLink(t *testing.T) {
	root := writeFixtureClient(t)
	const host = "app-0.0.427/Discord.app/Contents/Resources/app.asar"
	if err := os.Symlink(filepath.Join(root, "installer.db"), filepath.Join(root, host)); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	in := ReadInstalled(localOptions(root))
	if in == nil || len(in.Archives) != 0 || len(in.Problems) != 1 || !strings.Contains(in.Problems[0], "app.asar") {
		t.Fatalf("linked archive: %+v", in)
	}
}

func TestInstalledRejectsInvalidMarkers(t *testing.T) {
	root := writeFixtureClient(t)
	writeAppInfo(t, root, "app-0.0.428", "0.0.428", "stable")
	writeAppInfo(t, root, "app-0.0.429", "0.0.429", "stable")
	for name, data := range map[string]string{
		"missing directory": `next = "0.0.424"`,
		"pending":           `next = "0.0.428"`,
		"traversal":         `next = "0.0.429/../app-0.0.426"`,
		"wrong key":         `notnext = "0.0.426"`,
		"duplicate":         "next = \"0.0.426\"\nnext = \"0.0.429\"",
		"section":           "[phoenix]\nnext = \"0.0.426\"",
		"extra data":        `next = "0.0.426" garbage`,
		"unquoted":          `next = 0.0.426`,
		"mismatched quotes": `next = '0.0.426"`,
		"oversized":         `next = "0.0.426" #` + strings.Repeat("x", 4096),
	} {
		t.Run(name, func(t *testing.T) {
			writeInstallFile(t, root, "install-state/app.toml", data)
			in := ReadInstalled(localOptions(root))
			if in == nil || in.HostVersion != "0.0.427" || in.LatestHostVersion != "0.0.428" ||
				len(in.Problems) == 0 || !strings.Contains(in.Problems[0], "app.toml") {
				t.Fatalf("ReadInstalled() = %+v, want installer host 427 and marker warning", in)
			}
		})
	}
}

func TestInstalledDirectoryFallback(t *testing.T) {
	root := writeFixtureClient(t)
	db, err := sql.Open("sqlite", filepath.Join(root, "installer.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	const hosts = `[{"host_version":{"version":[0,0,428]},"install_state":"PendingInstall"},
		{"host_version":{"version":[0,0,427]},"install_state":"PendingDelete"},
		{"host_version":{"version":[2,0,101321],"host":{"name":"phoenix"}},"install_state":"Installed"}]`
	if _, err := db.Exec(`UPDATE key_values SET value=? WHERE key='host/app/stable/osx/arm64'`, hosts); err != nil {
		t.Fatal(err)
	}
	for _, v := range []string{"0.0.9", "0.0.10", "0.0.428", "2.0.101321", "3.4", "4.5.6.7", "5.0.+7", "6.0.-1", "7.0.00"} {
		writeAppInfo(t, root, "app-"+v, v, "stable")
	}
	writeAppInfo(t, root, "app-0.0.429", "0.0.429", "canary")
	writeAppInfo(t, root, "app-0.0.430", "0.0.431", "stable")
	writeInstallFile(t, root, "app-9.9.9/unrelated", "")
	writeInstallFile(t, root, "install-state/phoenix.toml", `next = "2.0.101321"`)
	in := ReadInstalled(localOptions(root))
	if in == nil || in.HostVersion != "0.0.10" || in.BuildInfoVersion != "0.0.10" || in.LatestHostVersion != "0.0.428" {
		t.Fatalf("ReadInstalled() = %+v, want newest eligible Electron folder 0.0.10 and latest 0.0.428", in)
	}
}

func TestInstalledIgnoresUnreadableOlderHost(t *testing.T) {
	root := t.TempDir()
	writeInstallFile(t, root, "app-0.0.426/resources/build_info.json", "{")
	writeAppInfo(t, root, "app-"+pinned.HostVersion, pinned.HostVersion, "stable")
	f := newFake()
	f.set(manifestPath, manifestBody(pinned.HostVersion, pinned.NativeBuildNumber))
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	s, err := New(f, pinned, localOptions(root)).Check(t.Context())
	if err != nil || len(s.Errors) != 0 || s.Installed == nil || s.Installed.HostVersion != pinned.HostVersion {
		t.Fatalf("older host affected selected installation: %+v, %v", s, err)
	}
}

func TestInstalledBrokenLatestKeepsHostRecords(t *testing.T) {
	root := writeFixtureClient(t)
	db, err := sql.Open("sqlite", filepath.Join(root, "installer.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`UPDATE key_values SET value='{' WHERE key='latest/host/app/stable/osx/arm64'`); err != nil {
		t.Fatal(err)
	}
	writeAppInfo(t, root, "app-0.0.429", "0.0.429", "stable")
	f := newFake()
	f.set(manifestPath, manifestBody(pinned.HostVersion, pinned.NativeBuildNumber))
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	s, err := New(f, pinned, localOptions(root)).Check(t.Context())
	in := s.Installed
	if err != nil || len(s.Errors) != 0 || s.Level != LevelNone || in == nil || in.HostVersion != "0.0.427" || in.LatestHostVersion != "" || len(in.Problems) == 0 {
		t.Fatalf("cached manifest failure affected host selection or consent: %+v, %+v, %v", s, in, err)
	}
}

func TestInstalledWithoutDatabase(t *testing.T) {
	root := t.TempDir()
	writeInstallFile(t, root, "install-state/phoenix.toml", `next = "2.0.101321"`)
	writeAppInfo(t, root, "phoenix-2.0.101321", "2.0.101321", "stable")
	if in := ReadInstalled(localOptions(root)); in != nil {
		t.Fatalf("ReadInstalled() = %+v, want no Electron client", in)
	}
	writeAppInfo(t, root, "app-0.0.428", "0.0.428", "stable")
	writeInstallFile(t, root, "app-0.0.427/resources/app.asar", "")
	writeInstallFile(t, root, "install-state/app.toml", `next='0.0.427'`)
	in := ReadInstalled(localOptions(root))
	if in == nil || in.HostVersion != "0.0.427" || in.LatestHostVersion != "" {
		t.Fatalf("ReadInstalled() = %+v, want marker-selected 427 without cached manifest", in)
	}
}

func TestInstalledRejectsLinkedHost(t *testing.T) {
	root := t.TempDir()
	writeAppInfo(t, root, "app-0.0.427", "0.0.427", "stable")
	writeAppInfo(t, root, "phoenix-2.0.101321", "2.0.101321", "stable")
	if err := os.Symlink("phoenix-2.0.101321", filepath.Join(root, "app-2.0.101321")); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	writeInstallFile(t, root, "install-state/app.toml", `next = "2.0.101321"`)
	in := ReadInstalled(localOptions(root))
	if in == nil || in.HostVersion != "0.0.427" || in.BuildInfoVersion != "0.0.427" {
		t.Fatalf("ReadInstalled() = %+v, want real Electron host 427", in)
	}
}

func TestInstalledFolderBlockedBySystem(t *testing.T) {
	if runtime.GOOS == "windows" || os.Getuid() == 0 {
		t.Skip("needs folder permissions")
	}
	root := t.TempDir()
	writeInstallFile(t, root, "install-state/app.toml", `next = "0.0.426"`)
	if err := os.Chmod(root, 0o311); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(root, 0o755) })
	if in, failures := New(nil, Target{}, localOptions(root)).readInstalled(); in != nil || len(failures) != 0 {
		t.Fatalf("readInstalled() = %+v, %v; want nothing for a folder the system blocks", in, failures)
	}
}
