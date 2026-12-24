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

const manifestPath = "updates.discord.com/distributions/app/manifests/latest"

func manifestBody(version string, metadata int) string {
	parts := strings.Split(version, ".")
	return fmt.Sprintf(`{"full":{"host_version":[%s],"package_sha256":"00","package_size":1,"url":"https://stable.dl2.discordapp.net/distro/app/stable/osx/universal/%s/full.distro"},"deltas":[],"modules":{},"required_modules":["discord_desktop_core"],"metadata_version":%d,"required_update":true}`,
		strings.Join(parts, ","), version, metadata)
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

	s, err := newChecker(f).Check(t.Context())
	if err != nil {
		t.Fatalf("Check() error = %v", err)
	}
	if s.Level != LevelNone || s.HostOutdated || s.NativeOutdated {
		t.Errorf("Check() = level %s host %t native %t; want none", s.Level, s.HostOutdated, s.NativeOutdated)
	}
	if s.LatestHost != "0.0.427" || s.LatestNativeBuild != 101316 {
		t.Errorf("Check() latest = %q %d", s.LatestHost, s.LatestNativeBuild)
	}
	if got := strings.Join(f.paths(), " "); got != manifestPath {
		t.Errorf("requests = %s; want %s", got, manifestPath)
	}
}

func TestRequestsMatchOfficialClient(t *testing.T) {
	f := newFake()
	f.set(manifestPath, manifestBody("0.0.427", 101316))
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
			f := newFake()
			f.set(manifestPath, manifestBody(tt.version, tt.metadata))

			s, err := newChecker(f).Check(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			if s.Level != LevelHostChanged {
				t.Errorf("Check() level = %s; want host-changed", s.Level)
			}
			if s.HostOutdated != (tt.version != pinned.HostVersion) || !s.NativeOutdated {
				t.Errorf("Check() host %t native %t", s.HostOutdated, s.NativeOutdated)
			}
		})
	}
}

func TestCheckPartialFailure(t *testing.T) {
	f := newFake()

	s, err := newChecker(f).Check(t.Context())
	if err == nil {
		t.Fatal("Check() error = nil; want the manifest failure")
	}
	if strings.Contains(err.Error(), "install_id") || strings.Contains(err.Error(), "e1c6aa1b") {
		t.Errorf("Check() error %q leaks the install ID", err)
	}
	if len(s.Errors) != 1 || s.LatestHost != "" || s.Level != LevelNone {
		t.Errorf("Check() = %+v; want one error and no release", s)
	}
}

func TestInvalidManifestDoesNotClearWarning(t *testing.T) {
	f := newFake()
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
		time.Sleep(DefaultInterval + time.Second)
		synctest.Wait()
		f.set(manifestPath, manifestBody("0.0.428", 101400))
		time.Sleep(DefaultInterval)
		synctest.Wait()
		cancel()
		<-done

		mu.Lock()
		defer mu.Unlock()
		if len(got) != 3 || got[0].Level != LevelNone || len(got[1].Errors) != 1 || got[2].Level != LevelHostChanged || len(got[2].Errors) != 0 {
			t.Errorf("results = %+v, want current, outage and new host", got)
		}
		if n := len(f.paths()); n != 3 {
			t.Errorf("requests = %d; want 3 over three hourly checks", n)
		}
	})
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
	}
	if fmt.Sprintf("%+v", *in) != fmt.Sprintf("%+v", want) {
		t.Errorf("Installed = %+v\nwant %+v", *in, want)
	}
}

func TestReadInstalledMissing(t *testing.T) {
	f := newFake()
	f.set(manifestPath, manifestBody(pinned.HostVersion, pinned.NativeBuildNumber))
	c := New(f, pinned, localOptions(filepath.Join(t.TempDir(), "absent")))
	if s, err := c.Check(t.Context()); err != nil || s.Installed != nil || s.InstalledHidden || len(s.Errors) != 0 || s.Level != LevelNone {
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
