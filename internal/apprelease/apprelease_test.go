package apprelease

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestFind(t *testing.T) {
	for _, tc := range []struct {
		name, current, latest, file string
		want                        *Release
		fails                       bool
	}{
		{"newer with a file", "0.2.0", "/releases/tag/v0.10.0", "app.dmg", &Release{Version: "0.10.0", URL: "latest/download/app.dmg", Direct: true}, false},
		{"newer without the file", "0.2.0", "/releases/tag/v0.3.0", "missing.dmg", &Release{Version: "0.3.0", URL: "latest"}, false},
		{"newer on an unknown system", "0.2.0", "/releases/tag/v0.3.0", "", &Release{Version: "0.3.0", URL: "latest"}, false},
		{"release after its beta", "0.3.0-beta.1", "/releases/tag/v0.3.0", "", &Release{Version: "0.3.0", URL: "latest"}, false},
		{"same", "0.3.0", "/releases/tag/v0.3.0", "app.dmg", nil, false},
		{"older", "0.4.0", "/releases/tag/v0.3.0", "app.dmg", nil, false},
		{"development build", "0.0.0-dev", "/releases/tag/v0.3.0", "app.dmg", nil, false},
		{"no release", "0.2.0", "/releases", "app.dmg", nil, true},
		{"release of the SDK", "0.2.0", "/releases/tag/sdk/v1.1.0", "app.dmg", nil, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/releases/latest":
					http.Redirect(w, r, tc.latest, http.StatusFound)
				case "/releases/download/v0.10.0/app.dmg":
					http.Redirect(w, r, "/storage", http.StatusFound)
				default:
					http.NotFound(w, r)
				}
			}))
			defer server.Close()
			f := New(tc.current)
			f.site, f.file = server.URL+"/releases/", tc.file
			got, err := f.Find(t.Context())
			if (err != nil) != tc.fails || (got == nil) != (tc.want == nil) {
				t.Fatalf("Find() = %+v, %v, want %+v", got, err, tc.want)
			}
			if got == nil {
				return
			}
			tc.want.URL = f.site + tc.want.URL
			if *got != *tc.want {
				t.Fatalf("Find() = %+v, want %+v", got, tc.want)
			}
		})
	}
}

func TestPackageFile(t *testing.T) {
	for _, tc := range []struct {
		goos, arch string
		appImage   bool
		osRelease  string
		want       string
	}{
		{"darwin", "arm64", false, "", "wailscord-macos.dmg"},
		{"windows", "arm64", false, "", "wailscord-windows-arm64.exe"},
		{"android", "arm64", false, "", "wailscord-android-arm64.apk"},
		{"linux", "amd64", true, "ID=ubuntu\n", "wailscord-linux-amd64.AppImage"},
		{"linux", "amd64", false, "NAME=\"Linux Mint\"\nID=linuxmint\nID_LIKE=\"ubuntu debian\"\n", "wailscord-linux-amd64.deb"},
		{"linux", "arm64", false, "ID=fedora\n", "wailscord-linux-arm64.rpm"},
		{"linux", "amd64", false, "ID=\"opensuse-tumbleweed\"\nID_LIKE=\"opensuse suse\"\n", "wailscord-linux-amd64.rpm"},
		{"linux", "amd64", false, "ID=manjaro\nID_LIKE=arch\n", "wailscord-linux-amd64.pkg.tar.zst"},
		{"linux", "amd64", false, "ID=nixos\nVERSION_ID=\"debian\"\n", ""},
		{"freebsd", "amd64", false, "", ""},
	} {
		if got := packageFile(tc.goos, tc.arch, tc.appImage, tc.osRelease); got != tc.want {
			t.Errorf("packageFile(%s, %s, %t, %q) = %q, want %q", tc.goos, tc.arch, tc.appImage, tc.osRelease, got, tc.want)
		}
	}
}
