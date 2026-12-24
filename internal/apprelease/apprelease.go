package apprelease

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"runtime"
	"strings"

	"github.com/Wailscord/app/sdk"
)

const releases = "https://github.com/Wailscord/app/releases/"

type Release struct {
	Version string `json:"version"`
	URL     string `json:"url"`
	Direct  bool   `json:"direct"`
}

type Finder struct {
	client  *http.Client
	site    string
	current string
	file    string
}

func New(current string) *Finder {
	osRelease, _ := os.ReadFile("/etc/os-release")
	return &Finder{
		client: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		site:   releases, current: current,
		file: packageFile(runtime.GOOS, runtime.GOARCH, os.Getenv("APPIMAGE") != "", string(osRelease)),
	}
}

func (f *Finder) Find(ctx context.Context) (*Release, error) {
	current, err := sdk.ParseVersion(f.current)
	if err != nil {
		return nil, err
	}
	if current.Pre == "dev" {
		return nil, nil
	}
	location, err := f.redirect(ctx, "latest")
	if err != nil {
		return nil, err
	}
	_, tag, _ := strings.Cut(location, "/releases/tag/")
	latest, err := sdk.ParseVersion(tag)
	if err != nil {
		return nil, fmt.Errorf("latest release: %w", err)
	}
	if latest.Compare(current) <= 0 {
		return nil, nil
	}
	release := &Release{Version: latest.String(), URL: f.site + "latest"}
	if f.file != "" {
		if _, err := f.redirect(ctx, "download/"+tag+"/"+f.file); err == nil {
			release.URL, release.Direct = f.site+"latest/download/"+f.file, true
		}
	}
	return release, nil
}

func (f *Finder) redirect(ctx context.Context, path string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, f.site+path, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "Wailscord")
	res, err := f.client.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusFound {
		return "", fmt.Errorf("%s: GitHub answered %s", path, res.Status)
	}
	return res.Header.Get("Location"), nil
}

func packageFile(goos, arch string, appImage bool, osRelease string) string {
	switch goos {
	case "darwin":
		return "wailscord-macos.dmg"
	case "windows":
		return "wailscord-windows-" + arch + ".exe"
	case "android":
		return "wailscord-android-" + arch + ".apk"
	case "linux":
		format := ".AppImage"
		if !appImage {
			format = linuxPackage(osRelease)
		}
		if format != "" {
			return "wailscord-linux-" + arch + format
		}
	}
	return ""
}

func linuxPackage(osRelease string) string {
	for line := range strings.Lines(osRelease) {
		key, value, _ := strings.Cut(strings.TrimSpace(line), "=")
		if key != "ID" && key != "ID_LIKE" {
			continue
		}
		for id := range strings.FieldsSeq(strings.Trim(value, `"'`)) {
			switch id {
			case "debian", "ubuntu":
				return ".deb"
			case "fedora", "rhel", "suse", "opensuse":
				return ".rpm"
			case "arch":
				return ".pkg.tar.zst"
			}
		}
	}
	return ""
}
