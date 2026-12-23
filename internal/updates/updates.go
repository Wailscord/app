package updates

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"
)

const DefaultInterval = time.Hour

type RuntimeVersions struct {
	Electron string `json:"electron,omitzero"`
	Chromium string `json:"chromium,omitzero"`
}

type Target struct {
	HostVersion       string            `json:"hostVersion"`
	HostSHA256        string            `json:"hostSHA256,omitzero"`
	WebBuildNumber    int               `json:"webBuildNumber"`
	WebVersionHash    string            `json:"webVersionHash"`
	NativeBuildNumber int               `json:"nativeBuildNumber,omitzero"`
	Modules           map[string]Module `json:"modules,omitempty"`
	Archives          map[string]string `json:"archives,omitempty"`
	Runtime           RuntimeVersions   `json:"runtime,omitzero"`
}

type Fetcher interface {
	Fetch(ctx context.Context, method, url string, header http.Header, body io.Reader) (*http.Response, error)
}

type Level string

const (
	LevelNone        Level = "none"
	LevelWebChanged  Level = "web-changed"
	LevelHostChanged Level = "host-changed"
)

type Status struct {
	Pinned               Target            `json:"pinned"`
	LatestHost           string            `json:"latestHost"`
	LatestHostSHA256     string            `json:"latestHostSHA256,omitzero"`
	LatestNativeBuild    int               `json:"latestNativeBuild,omitzero"`
	LatestModules        map[string]Module `json:"latestModules,omitempty"`
	ModuleChanges        []string          `json:"moduleChanges,omitempty"`
	ArchiveChanges       []string          `json:"archiveChanges,omitempty"`
	RuntimeChanges       RuntimeVersions   `json:"runtimeChanges,omitzero"`
	ModulesOutdated      bool              `json:"modulesOutdated"`
	HostRequired         bool              `json:"hostRequired"`
	LatestWebBuild       int               `json:"latestWebBuild"`
	LatestWebVersionHash string            `json:"latestWebVersionHash"`
	WebRequired          bool              `json:"webRequired"`
	Installed            *Installed        `json:"installed"`
	CheckedAt            time.Time         `json:"checkedAt"`
	ReleaseSince         time.Time         `json:"releaseSince,omitzero"`
	HostOutdated         bool              `json:"hostOutdated"`
	HostRepacked         bool              `json:"hostRepacked"`
	NativeOutdated       bool              `json:"nativeOutdated"`
	WebOutdated          bool              `json:"webOutdated"`
	LocalHostAhead       bool              `json:"localHostAhead,omitzero"`
	LocalWebAhead        bool              `json:"localWebAhead,omitzero"`
	LocalWebRepacked     bool              `json:"localWebRepacked,omitzero"`
	Level                Level             `json:"level"`
	Errors               []string          `json:"errors,omitempty"`
}

type Options struct {
	Channel         string
	Platform        string
	Arch            string
	InstallID       string
	PlatformVersion string
	UpdateEndpoint  string
	WebEndpoint     string
	Root            string
	SkipInstalled   bool
	VersionCode     int
	Logger          *slog.Logger
}

type Checker struct {
	f      Fetcher
	pinned Target
	o      Options

	mu  sync.Mutex
	web webBuild
	fw  frameworkCache
}

func New(f Fetcher, pinned Target, o Options) *Checker {
	if o.Channel == "" {
		o.Channel = "stable"
	}
	if o.Platform == "" {
		o.Platform = platformName(runtime.GOOS)
	}
	if o.Arch == "" {
		o.Arch = archName(runtime.GOARCH)
	}
	switch o.PlatformVersion {
	case "":
		o.PlatformVersion = osProductVersion()
	case "-":
		o.PlatformVersion = ""
	}
	if o.UpdateEndpoint == "" {
		o.UpdateEndpoint = "https://updates.discord.com/"
	}
	if o.WebEndpoint == "" {
		o.WebEndpoint = webEndpoint(o.Channel)
	}
	if o.Root == "" && !o.SkipInstalled {
		if dir, err := os.UserConfigDir(); err == nil {
			o.Root = filepath.Join(dir, "discord")
		}
	}
	if o.Logger == nil {
		o.Logger = slog.Default()
	}
	return &Checker{f: f, pinned: pinned, o: o}
}

func (c *Checker) Check(ctx context.Context) (Status, error) {
	if c.o.Platform == "android" {
		return c.checkAndroid(ctx)
	}
	s := Status{Pinned: c.pinned, CheckedAt: time.Now()}

	host, hostErr := c.fetchHost(ctx)
	web, webErr := c.fetchWeb(ctx)

	if host.version != "" {
		s.LatestHost = host.version
		s.LatestHostSHA256 = host.sha256
		s.LatestModules = host.modules
		s.LatestNativeBuild = host.metadataVersion
		s.HostRequired = host.required
		s.HostOutdated = s.LatestHost != c.pinned.HostVersion
		s.HostRepacked = !s.HostOutdated && host.sha256 != "" && host.sha256 != c.pinned.HostSHA256
		s.NativeOutdated = c.pinned.NativeBuildNumber != 0 && s.LatestNativeBuild != 0 &&
			s.LatestNativeBuild != c.pinned.NativeBuildNumber
	}
	if hostErr != nil {
		s.Errors = append(s.Errors, hostErr.Error())
	}
	if web.build.hash != "" {
		s.LatestWebBuild = web.build.number
		s.LatestWebVersionHash = web.build.hash
		s.WebRequired = web.required
		s.WebOutdated = s.LatestWebVersionHash != c.pinned.WebVersionHash ||
			(s.LatestWebBuild != 0 && s.LatestWebBuild != c.pinned.WebBuildNumber)
	}
	if webErr != nil {
		s.Errors = append(s.Errors, webErr.Error())
	}

	var localErr error
	if !c.o.SkipInstalled && c.o.Root != "" {
		var failures []string
		s.Installed, failures = c.readInstalled()
		if len(failures) != 0 {
			s.Errors = append(s.Errors, failures...)
			localErr = errors.New(strings.Join(failures, "\n"))
		}
	}

	if in := s.Installed; in != nil && in.HostVersion != "" {
		pinned := parseVersion(c.pinned.HostVersion)
		s.LocalHostAhead = pinned != nil && slices.Compare(parseVersion(in.HostVersion), pinned) > 0
		if in.HostVersion == c.pinned.HostVersion {
			s.RuntimeChanges = in.runtimeChanges(c.pinned.Runtime)
		}
		if in.WebReleaseChannel == c.o.Channel {
			s.LocalWebAhead = in.WebBuildNumber > c.pinned.WebBuildNumber
			s.LocalWebRepacked = in.WebBuildNumber == c.pinned.WebBuildNumber &&
				c.pinned.WebVersionHash != "" && in.WebVersionHash != c.pinned.WebVersionHash
		}
	}
	s.compareModules()
	s.compareArchives()
	switch {
	case s.HostOutdated || s.HostRepacked || s.NativeOutdated || s.LocalHostAhead ||
		len(s.ModuleChanges) > 0 || len(s.ArchiveChanges) > 0 || s.RuntimeChanges != (RuntimeVersions{}):
		s.Level = LevelHostChanged
	case s.WebOutdated || s.LocalWebAhead || s.LocalWebRepacked:
		s.Level = LevelWebChanged
	default:
		s.Level = LevelNone
	}
	return s, errors.Join(hostErr, webErr, localErr)
}

func (c *Checker) Run(ctx context.Context, interval time.Duration, onResult func(Status)) {
	if interval <= 0 {
		interval = DefaultInterval
	}
	check := func() {
		checkCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		s, err := c.Check(checkCtx)
		cancel()
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			c.o.Logger.WarnContext(ctx, "update check failed", "err", err)
		}
		onResult(s)
	}

	check()
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			check()
		}
	}
}

func platformName(goos string) string {
	switch goos {
	case "darwin":
		return "osx"
	case "windows":
		return "win"
	default:
		return goos
	}
}

func archName(goarch string) string {
	switch goarch {
	case "amd64":
		return "x64"
	case "386":
		return "x86"
	default:
		return goarch
	}
}

func webEndpoint(channel string) string {
	switch channel {
	case "ptb", "canary":
		return "https://" + channel + ".discord.com"
	case "development":
		return "https://canary.discord.com"
	default:
		return "https://discord.com"
	}
}
