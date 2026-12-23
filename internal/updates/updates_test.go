package updates

import (
	"bytes"
	"context"
	"database/sql"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

var pinned = Target{
	HostVersion:       "0.0.427",
	WebBuildNumber:    695694,
	WebVersionHash:    "bec3a7710311cabdb79a49cc09f80e4398c48fc3",
	NativeBuildNumber: 101316,
}

type request struct {
	url    string
	header http.Header
}

type fakeFetcher struct {
	mu       sync.Mutex
	bodies   map[string]string
	status   map[string]int
	requests []request
}

func newFake() *fakeFetcher {
	return &fakeFetcher{bodies: map[string]string{}, status: map[string]int{}}
}

func (f *fakeFetcher) set(path, body string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.bodies[path] = body
	delete(f.status, path)
}

func (f *fakeFetcher) Fetch(_ context.Context, method, raw string, header http.Header, _ io.Reader) (*http.Response, error) {
	if method != http.MethodGet {
		return nil, fmt.Errorf("unexpected method %s", method)
	}
	u, err := url.Parse(raw)
	if err != nil {
		return nil, err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.requests = append(f.requests, request{url: raw, header: header.Clone()})
	key := u.Host + u.Path
	status := http.StatusOK
	if s, ok := f.status[key]; ok {
		status = s
	}
	body, ok := f.bodies[key]
	if !ok {
		status = http.StatusNotFound
	}
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: http.Header{}}, nil
}

func (f *fakeFetcher) paths() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]string, len(f.requests))
	for i, r := range f.requests {
		u, _ := url.Parse(r.url)
		out[i] = u.Host + u.Path
	}
	return out
}

const (
	manifestPath = "updates.discord.com/distributions/app/manifests/latest"
	versionPath  = "discord.com/assets/version.stable.json"
	appPath      = "discord.com/app"
)

func manifestBody(version string, metadata int) string {
	parts := strings.Split(version, ".")
	return fmt.Sprintf(`{"full":{"host_version":[%s],"package_sha256":"00","package_size":1,"url":"https://stable.dl2.discordapp.net/distro/app/stable/osx/universal/%s/full.distro"},"deltas":[],"modules":{},"required_modules":["discord_desktop_core"],"metadata_version":%d,"required_update":true}`,
		strings.Join(parts, ","), version, metadata)
}

func versionBody(hash string, required bool) string {
	return fmt.Sprintf(`{"hash":%q,"required":%t}`, hash, required)
}

func appHTML(build int, hash string) string {
	return fmt.Sprintf(`<!DOCTYPE html><html><head><script nonce="x">window.GLOBAL_ENV = {"NODE_ENV":"production","BUILT_AT":"1797322775855","HTML_TIMESTAMP":Date.now(),"BUILD_NUMBER":"%d","PROJECT_ENV":"production","RELEASE_CHANNEL":"stable","VERSION_HASH":%q}</script></head></html>`, build, hash)
}

func newChecker(f Fetcher) *Checker {
	return New(f, pinned, Options{
		Channel: "stable", Platform: "osx", Arch: "arm64",
		InstallID:       "e1c6aa1b-b095-4ba7-b443-7c2530d4a3b0",
		PlatformVersion: "27.2.1",
		SkipInstalled:   true,
	})
}

func TestCheckUpToDate(t *testing.T) {
	f := newFake()
	f.set(manifestPath, manifestBody("0.0.427", 101316))
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))

	s, err := newChecker(f).Check(t.Context())
	if err != nil {
		t.Fatalf("Check() error = %v", err)
	}
	if s.Level != LevelNone || s.HostOutdated || s.WebOutdated || s.NativeOutdated {
		t.Errorf("Check() = level %s host %t web %t native %t; want none", s.Level, s.HostOutdated, s.WebOutdated, s.NativeOutdated)
	}
	if s.LatestHost != "0.0.427" || s.LatestWebBuild != 695694 || s.LatestWebVersionHash != pinned.WebVersionHash || s.LatestNativeBuild != 101316 {
		t.Errorf("Check() latest = %q %d %q %d", s.LatestHost, s.LatestWebBuild, s.LatestWebVersionHash, s.LatestNativeBuild)
	}
	if got, want := strings.Join(f.paths(), " "), manifestPath+" "+versionPath; got != want {
		t.Errorf("requests = %s; want %s (no /app load while the hash matches)", got, want)
	}
}

func TestRequestsMatchOfficialClient(t *testing.T) {
	f := newFake()
	f.set(manifestPath, manifestBody("0.0.427", 101316))
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	if _, err := newChecker(f).Check(t.Context()); err != nil {
		t.Fatal(err)
	}

	m := f.requests[0]
	wantURL := "https://updates.discord.com/distributions/app/manifests/latest?install_id=e1c6aa1b-b095-4ba7-b443-7c2530d4a3b0&channel=stable&platform=osx&arch=arm64&platform_version=27.2.1&client_version=101316"
	if m.url != wantURL {
		t.Errorf("manifest URL = %s; want %s", m.url, wantURL)
	}
	if got := m.header.Get("User-Agent"); got != "Discord-Updater/1" {
		t.Errorf("manifest User-Agent = %q; want Discord-Updater/1", got)
	}

	v := f.requests[1]
	u, _ := url.Parse(v.url)
	if got, want := u.Query().Get("_"), fmt.Sprint(time.Now().Unix()/300); got != want && got != fmt.Sprint(time.Now().Unix()/300-1) {
		t.Errorf("version.json _ = %s; want 5 minute bucket %s", got, want)
	}
	if v.header.Get("User-Agent") != "" || v.header.Get("Sec-Fetch-Mode") != "" {
		t.Errorf("version.json header = %v; want only Accept (httpx adds the XHR browser headers)", v.header)
	}
}

func TestCheckWebChanged(t *testing.T) {
	const newHash = "1111111111111111111111111111111111111111"
	f := newFake()
	f.set(manifestPath, manifestBody("0.0.427", 101316))
	f.set(versionPath, versionBody(newHash, false))
	f.set(appPath, appHTML(695999, newHash))
	c := newChecker(f)

	s, err := c.Check(t.Context())
	if err != nil {
		t.Fatalf("Check() error = %v", err)
	}
	if s.Level != LevelWebChanged || !s.WebOutdated || s.HostOutdated {
		t.Errorf("Check() level = %s web %t host %t; want web-changed", s.Level, s.WebOutdated, s.HostOutdated)
	}
	if s.LatestWebBuild != 695999 || s.LatestWebVersionHash != newHash {
		t.Errorf("Check() web = %d %s; want 695999 %s", s.LatestWebBuild, s.LatestWebVersionHash, newHash)
	}
	app := f.requests[2]
	if app.header.Get("Sec-Fetch-Mode") != "navigate" || app.header.Get("Sec-Fetch-Dest") != "document" {
		t.Errorf("/app header = %v; want a navigation", app.header)
	}

	if _, err := c.Check(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := len(f.requests); got != 5 {
		t.Errorf("requests over two checks = %d; want 5 (second check reuses the resolved build)", got)
	}
}

func TestWebReleaseSurvivesUnavailableBuildNumber(t *testing.T) {
	const hash = "5555555555555555555555555555555555555555"
	f := newFake()
	f.set(versionPath, versionBody(hash, true))
	c := newChecker(f)
	s, err := c.Check(t.Context())
	if err == nil || len(s.Errors) != 2 || s.Level != LevelWebChanged || !s.WebRequired || s.LatestWebVersionHash != hash || s.LatestWebBuild != 0 {
		t.Fatalf("Check with only a web hash = %+v, %v", s, err)
	}
	f.set(manifestPath, manifestBody(pinned.HostVersion, pinned.NativeBuildNumber))
	f.set(appPath, appHTML(696002, hash))
	s, err = c.Check(t.Context())
	if err != nil || s.LatestWebBuild != 696002 || s.Level != LevelWebChanged {
		t.Fatalf("Check after recovery = %+v, %v", s, err)
	}
}

func TestCheckStaleHTMLIsNotCached(t *testing.T) {
	const newHash = "2222222222222222222222222222222222222222"
	f := newFake()
	f.set(manifestPath, manifestBody("0.0.427", 101316))
	f.set(versionPath, versionBody(newHash, true))
	f.set(appPath, appHTML(695694, pinned.WebVersionHash))
	c := newChecker(f)

	s, err := c.Check(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if s.Level != LevelWebChanged || s.LatestWebBuild != 0 || !s.WebRequired {
		t.Errorf("Check() = level %s build %d required %t; want web-changed, unknown build, required", s.Level, s.LatestWebBuild, s.WebRequired)
	}
	f.set(appPath, appHTML(696000, newHash))
	s, err = c.Check(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if s.LatestWebBuild != 696000 {
		t.Errorf("second Check() build = %d; want 696000 from a fresh /app load", s.LatestWebBuild)
	}
}

func TestCheckHostChanged(t *testing.T) {
	tests := []struct {
		name     string
		version  string
		metadata int
	}{
		{"new host", "0.0.428", 101400},
		{"new native metadata", "0.0.427", 101400},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			const newHash = "3333333333333333333333333333333333333333"
			f := newFake()
			f.set(manifestPath, manifestBody(tt.version, tt.metadata))
			f.set(versionPath, versionBody(newHash, false))
			f.set(appPath, appHTML(696001, newHash))

			s, err := newChecker(f).Check(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			if s.Level != LevelHostChanged {
				t.Errorf("Check() level = %s; want host-changed", s.Level)
			}
			if s.HostOutdated != (tt.version != pinned.HostVersion) || !s.NativeOutdated || !s.WebOutdated {
				t.Errorf("Check() host %t native %t web %t", s.HostOutdated, s.NativeOutdated, s.WebOutdated)
			}
		})
	}
}

func TestCheckPartialFailure(t *testing.T) {
	f := newFake()
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))

	s, err := newChecker(f).Check(t.Context())
	if err == nil {
		t.Fatal("Check() error = nil; want the manifest failure")
	}
	if strings.Contains(err.Error(), "install_id") || strings.Contains(err.Error(), "e1c6aa1b") {
		t.Errorf("Check() error %q leaks the install ID", err)
	}
	if len(s.Errors) != 1 || s.LatestHost != "" || s.LatestWebBuild != pinned.WebBuildNumber || s.Level != LevelNone {
		t.Errorf("Check() = %+v; want the web result with one error", s)
	}
}

func TestInvalidManifestDoesNotClearWarning(t *testing.T) {
	f := newFake()
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	valid := manifestBody(pinned.HostVersion, pinned.NativeBuildNumber)
	for _, body := range []string{
		manifestBody("0.0.-1", pinned.NativeBuildNumber),
		manifestBody("null.0.427", pinned.NativeBuildNumber),
		manifestBody("0.0.0", pinned.NativeBuildNumber),
		strings.Replace(valid, `"full":`, `"full":{},"full":`, 1),
		valid + strings.Repeat(" ", maxBody-len(valid)) + "!",
	} {
		f.set(manifestPath, body)
		s, err := newChecker(f).Check(t.Context())
		if err == nil || len(s.Errors) != 1 || s.LatestHost != "" || strings.Contains(err.Error(), "install_id") {
			t.Fatalf("invalid manifest returned %+v, %v", s, err)
		}
	}
}

func TestManifestURLOmitsUnsetOptionals(t *testing.T) {
	c := New(newFake(), Target{HostVersion: "0.0.427"}, Options{Platform: "osx", Arch: "arm64", PlatformVersion: "-", SkipInstalled: true})
	want := "https://updates.discord.com/distributions/app/manifests/latest?channel=stable&platform=osx&arch=arm64"
	if got := c.manifestURL(); got != want {
		t.Errorf("manifestURL() = %s; want %s", got, want)
	}
}

func TestRunReportsRecovery(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFake()
		f.set(manifestPath, manifestBody("0.0.427", 101316))
		f.set(versionPath, versionBody(pinned.WebVersionHash, false))
		c := newChecker(f)

		ctx, cancel := context.WithCancel(t.Context())
		var mu sync.Mutex
		var got []Status
		done := make(chan struct{})
		go func() {
			defer close(done)
			c.Run(ctx, DefaultInterval, func(s Status) {
				mu.Lock()
				got = append(got, s)
				mu.Unlock()
			})
		}()

		synctest.Wait()
		f.set(manifestPath, "")
		f.set(versionPath, "")
		time.Sleep(DefaultInterval + time.Second)
		synctest.Wait()
		f.set(manifestPath, manifestBody("0.0.428", 101400))
		f.set(versionPath, versionBody(pinned.WebVersionHash, false))
		time.Sleep(DefaultInterval)
		synctest.Wait()
		cancel()
		<-done

		mu.Lock()
		defer mu.Unlock()
		if len(got) != 3 || got[0].Level != LevelNone || len(got[1].Errors) != 2 || got[2].Level != LevelHostChanged || len(got[2].Errors) != 0 {
			t.Errorf("results = %+v, want current, outage and new host", got)
		}
		if n := len(f.paths()); n != 6 {
			t.Errorf("requests = %d; want 6 over three hourly checks", n)
		}
	})
}

func TestParseGlobalEnv(t *testing.T) {
	html, err := os.ReadFile(filepath.Join("testdata", "app.html"))
	if err != nil {
		t.Fatal(err)
	}
	b, err := parseGlobalEnv(html)
	if err != nil {
		t.Fatalf("parseGlobalEnv() error = %v", err)
	}
	if b.number != 695694 || b.hash != pinned.WebVersionHash {
		t.Errorf("parseGlobalEnv() = %d %s; want 695694 %s", b.number, b.hash, pinned.WebVersionHash)
	}
}

func writeFixtureClient(t *testing.T) string {
	t.Helper()
	root := t.TempDir()

	db, err := sql.Open("sqlite", filepath.Join(root, "installer.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`CREATE TABLE key_values (key TEXT NOT NULL PRIMARY KEY, value TEXT NOT NULL)`); err != nil {
		t.Fatal(err)
	}
	hosts := `[{"host_version":{"host":{"name":"app","release_channel":"stable","platform":"osx","arch":"arm64"},"version":[0,0,426]},"install_state":"Installed","distro_manifest":{"manifest_version":1,"files":{}},"modules":[]},` +
		`{"host_version":{"host":{"name":"app","release_channel":"stable","platform":"osx","arch":"arm64"},"version":[0,0,427]},"install_state":"Installed","distro_manifest":{"manifest_version":1,"files":{}},"modules":[]},` +
		`{"host_version":{"host":{"name":"app","release_channel":"stable","platform":"osx","arch":"arm64"},"version":[0,0,428]},"install_state":"PendingInstall","distro_manifest":{"manifest_version":1,"files":{}},"modules":[]}]`
	rows := map[string]string{
		"install_id":                           `"e1c6aa1b-b095-4ba7-b443-7c2530d4a3b0"`,
		"host/app/stable/osx/arm64":            hosts,
		"latest/host/app/stable/osx/arm64":     manifestBody("0.0.428", 101400),
		"latest/host/phoenix/stable/osx/arm64": manifestBody("2.0.101321", 0),
	}
	for k, v := range rows {
		if _, err := db.Exec(`INSERT INTO key_values (key, value) VALUES (?, ?)`, k, v); err != nil {
			t.Fatal(err)
		}
	}

	res := filepath.Join(root, "app-0.0.427", "Discord.app", "Contents", "Resources")
	fw := filepath.Join(root, "app-0.0.427", "Discord.app", "Contents", "Frameworks", "Electron Framework.framework")
	for _, dir := range []string{res, filepath.Join(fw, "Resources"), filepath.Join(fw, "Versions", "A"), filepath.Join(root, "app-0.0.426"), filepath.Join(root, "logs")} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	files := map[string]string{
		filepath.Join(res, "build_info.json"):                    `{"releaseChannel":"stable","sentryDist":"stable-osx-universal","version":"0.0.427"}`,
		filepath.Join(fw, "Resources", "Info.plist"):             "<plist><dict>\n\t<key>CFBundleVersion</key>\n\t<string>44.12.1</string>\n</dict></plist>",
		filepath.Join(fw, "Versions", "A", "Electron Framework"): "\x00\x01junk Chrome/152.0.7977.169\x00 Electron/44.12.1\x00",
		filepath.Join(root, "logs", "renderer_js.log"): "[2026-12-13 20:15:07.709] [info]  [default] [BUILD INFO] Release Channel: stable, Build Number: 693686, Version Hash: 95e50e247a472e46ab00882c5f432dd75e665302\n" +
			"[2026-12-15 20:55:27.000] [info]  [default] other line\n" +
			"[2026-12-15 20:55:27.223] [info]  [default] [BUILD INFO] Release Channel: stable, Build Number: 695694, Version Hash: bec3a7710311cabdb79a49cc09f80e4398c48fc3\n",
	}
	for p, data := range files {
		if err := os.WriteFile(p, []byte(data), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func TestReadInstalled(t *testing.T) {
	root := writeFixtureClient(t)
	f := newFake()
	f.set(manifestPath, manifestBody("0.0.427", 101316))
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	c := New(f, pinned, Options{Channel: "stable", Platform: "osx", Arch: "arm64", Root: root})

	s, err := c.Check(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	in := s.Installed
	if in == nil {
		t.Fatal("Check().Installed = nil; want the fixture client")
	}
	if s.Level != LevelNone {
		t.Fatalf("pending install or cached manifest caused a warning: %+v", s)
	}
	want := Installed{
		Root:              root,
		HostVersion:       "0.0.427",
		LatestHostVersion: "0.0.428",
		NativeBuildNumber: 101400,
		BuildInfoVersion:  "0.0.427",
		ReleaseChannel:    "stable",
		ElectronVersion:   "44.12.1",
		ChromeVersion:     "152.0.7977.169",
		WebBuildNumber:    695694,
		WebVersionHash:    pinned.WebVersionHash,
		WebReleaseChannel: "stable",
		WebSeenAt:         time.Date(2026, 12, 15, 20, 55, 27, 223e6, time.Local),
	}
	if fmt.Sprintf("%+v", *in) != fmt.Sprintf("%+v", want) {
		t.Errorf("Installed = %+v\nwant %+v", *in, want)
	}
}

func TestReadInstalledMissing(t *testing.T) {
	f := newFake()
	f.set(manifestPath, manifestBody(pinned.HostVersion, pinned.NativeBuildNumber))
	f.set(versionPath, versionBody(pinned.WebVersionHash, false))
	c := New(f, pinned, localOptions(filepath.Join(t.TempDir(), "absent")))
	if s, err := c.Check(t.Context()); err != nil || s.Installed != nil || len(s.Errors) != 0 || s.Level != LevelNone {
		t.Fatalf("no installed app: %+v, %v", s, err)
	}
}

func TestScanUserAgentVersionsAcrossChunks(t *testing.T) {
	const chunk = 8 << 20
	const products = "Chrome/152.0.7977.169 Electron/44.12.12"
	data := bytes.Repeat([]byte{0}, chunk+len(products))
	for _, split := range []int{10, len("Chrome/152.0.7977.1"), len(products) - 1, len(products)} {
		start := chunk - split
		copy(data[start:], products)
		chrome, electron, err := scanUserAgentVersions(bytes.NewReader(data[:start+len(products)]))
		if err != nil || chrome != "152.0.7977.169" || electron != "44.12.12" {
			t.Errorf("split at %d: versions = %q %q, %v, want 152.0.7977.169 44.12.12", split, chrome, electron, err)
		}
	}
}

func TestAndroidMinimumVersion(t *testing.T) {
	const path = "dl.discordapp.net/apps/android/versions.json"
	for _, tc := range []struct {
		body  string
		level Level
		fails bool
	}{
		{`{"discord_android_min_version":"388"}`, LevelNone, false},
		{`{"discord_android_min_version":"359024"}`, LevelNone, false},
		{`{"discord_android_min_version":"360005"}`, LevelHostChanged, false},
		{`{}`, LevelNone, true},
	} {
		f := newFake()
		f.set(path, tc.body)
		s, err := New(f, Target{HostVersion: "359.24"}, Options{Platform: "android", SkipInstalled: true, VersionCode: 359024}).Check(t.Context())
		if s.Level != tc.level || (err != nil) != tc.fails || (len(s.Errors) != 0) != tc.fails || len(f.requests) != 1 {
			t.Errorf("Check() with %s = level %q, errors %v, %v, %d requests", tc.body, s.Level, s.Errors, err, len(f.requests))
		}
		if s.HostRequired != (tc.level == LevelHostChanged) || tc.level == LevelHostChanged && s.LatestHost != "360.5" {
			t.Errorf("Check() with %s = required %t, version %q", tc.body, s.HostRequired, s.LatestHost)
		}
	}
}
