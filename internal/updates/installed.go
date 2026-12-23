package updates

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"time"

	_ "modernc.org/sqlite"

	"github.com/Wailscord/app/internal/updates/distro"
)

type Installed struct {
	Root              string            `json:"root"`
	HostVersion       string            `json:"hostVersion"`
	Modules           map[string]int    `json:"modules,omitempty"`
	Archives          map[string]string `json:"archives,omitempty"`
	LatestHostVersion string            `json:"latestHostVersion"`
	NativeBuildNumber int               `json:"nativeBuildNumber"`
	BuildInfoVersion  string            `json:"buildInfoVersion"`
	ReleaseChannel    string            `json:"releaseChannel"`
	ElectronVersion   string            `json:"electronVersion"`
	ChromeVersion     string            `json:"chromeVersion"`
	WebBuildNumber    int               `json:"webBuildNumber"`
	WebVersionHash    string            `json:"webVersionHash"`
	WebReleaseChannel string            `json:"webReleaseChannel"`
	WebSeenAt         time.Time         `json:"webSeenAt,omitzero"`
	Problems          []string          `json:"problems,omitempty"`
}

func ReadInstalled(o Options) *Installed {
	if o.SkipInstalled {
		return nil
	}
	in, _ := New(nil, Target{}, o).readInstalled()
	return in
}

type installedCheck struct {
	*Installed
	pinned   *Target
	failures []string
}

func (in *installedCheck) problem(message string, relevant bool) {
	if !slices.Contains(in.Problems, message) {
		in.Problems = append(in.Problems, message)
	}
	if relevant && !slices.Contains(in.failures, message) {
		in.failures = append(in.failures, message)
	}
}

func (c *Checker) readInstalled() (*Installed, []string) {
	root := c.o.Root
	if st, err := os.Stat(root); err != nil || !st.IsDir() || !readable(root) {
		return nil, nil
	}
	in := &installedCheck{Installed: &Installed{Root: root}, pinned: &c.pinned}
	states, dbErr := c.readInstallerDB(in.Installed)
	marker, err := readAppMarker(root)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		in.problem("Could not read the installed Discord host selection in app.toml", true)
	}
	if err := selectApp(in, c.o.Channel, marker, states); err != nil {
		in.problem("Could not inspect the installed Discord host directory", true)
	}
	if dbErr != nil && !errors.Is(dbErr, fs.ErrNotExist) {
		in.problem("Could not read the installed Discord host records in installer.db", in.HostVersion != "")
	}
	if in.HostVersion != "" {
		in.readModules(states[in.HostVersion], c.o)
		app := filepath.Join(root, "app-"+in.HostVersion)
		if c.o.Platform == "osx" {
			in.readArchives(app)
		}
		if err := c.readElectron(app, in); err != nil && !errors.Is(err, fs.ErrNotExist) {
			in.problem("Could not verify Chromium in the installed Discord runtime", in.HostVersion == c.pinned.HostVersion && c.pinned.Runtime.Chromium != "")
		}
		if err := readRendererLog(filepath.Join(root, "logs", "renderer_js.log"), c.o.Channel, in.Installed); err != nil && !errors.Is(err, fs.ErrNotExist) {
			in.problem("Could not read the installed Discord web build from renderer_js.log", true)
		}
	}
	if in.HostVersion == "" && in.LatestHostVersion == "" && len(in.Problems) == 0 {
		return nil, nil
	}
	return in.Installed, in.failures
}

func readable(root string) bool {
	dir, err := os.Open(root)
	if err != nil {
		return !errors.Is(err, fs.ErrPermission)
	}
	defer dir.Close()
	_, err = dir.Readdirnames(1)
	return !errors.Is(err, fs.ErrPermission)
}

var reNext = regexp.MustCompile(`^next[ \t]*=[ \t]*(?:"([0-9.]+)"|'([0-9.]+)')$`)

func readAppMarker(root string) (string, error) {
	path := filepath.Join(root, "install-state", "app.toml")
	st, err := os.Lstat(path)
	if err != nil {
		return "", err
	}
	if !st.Mode().IsRegular() || st.Size() > 4096 {
		return "", errors.New("install-state/app.toml: expected a small regular file")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	var next string
	for line := range strings.Lines(string(data)) {
		line, _, _ = strings.Cut(line, "#")
		line = strings.Trim(line, " \t\r\n")
		if line == "" {
			continue
		}
		m := reNext.FindStringSubmatch(line)
		if next != "" || m == nil {
			return "", errors.New("install-state/app.toml: invalid next marker")
		}
		next = m[1] + m[2]
	}
	if parseVersion(next) == nil {
		return "", errors.New("install-state/app.toml: invalid next version")
	}
	return next, nil
}

type installedHost struct {
	HostVersion  installerVersion `json:"host_version"`
	InstallState string           `json:"install_state"`
	Modules      json.RawMessage  `json:"modules"`
}

func (c *Checker) readInstallerDB(in *Installed) (map[string]*installedHost, error) {
	path, err := filepath.Abs(filepath.Join(in.Root, "installer.db"))
	if err != nil {
		return nil, err
	}
	if _, err := os.Stat(path); err != nil {
		return nil, err
	}
	location := filepath.ToSlash(path)
	if runtime.GOOS == "windows" {
		location = "/" + location
	}
	dsn := (&url.URL{Scheme: "file", Path: location, RawQuery: "mode=ro&_pragma=busy_timeout(2000)"}).String()
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("installer.db: %w", err)
	}
	defer db.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	suffix := c.o.Channel + "/" + c.o.Platform + "/" + c.o.Arch

	var latest manifest
	if err := readInstallerValue(ctx, db, "latest/host/app/"+suffix, &latest); err != nil {
		in.Problems = append(in.Problems, "Could not read the cached Discord manifest in installer.db")
	} else if latest.Full.Host != (distro.HostVersion{}) {
		in.LatestHostVersion = latest.Full.Host.String()
		if latest.MetadataVersion != nil {
			in.NativeBuildNumber = *latest.MetadataVersion
		}
	}

	var list []installedHost
	err = readInstallerValue(ctx, db, "host/app/"+suffix, &list)
	states := make(map[string]*installedHost, len(list))
	for i := range list {
		h := &list[i]
		v := h.HostVersion.Version
		if len(v) != 3 || v[0] < 0 || v[1] < 0 || v[2] < 0 {
			continue
		}
		name := h.HostVersion.Host.Name
		version := fmt.Sprintf("%d.%d.%d", v[0], v[1], v[2])
		if h.InstallState == "Installed" && (name == "" || strings.EqualFold(name, "app")) {
			states[version] = h
		} else {
			states[version] = nil
		}
	}
	return states, err
}

func readInstallerValue(ctx context.Context, db *sql.DB, key string, dst any) error {
	var data []byte
	err := db.QueryRowContext(ctx, `SELECT value FROM key_values WHERE key = ?`, key).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err == nil {
		err = json.Unmarshal(data, dst)
	}
	if err != nil {
		return fmt.Errorf("installer.db %s: %w", key, err)
	}
	return nil
}

func selectApp(in *installedCheck, channel, marker string, states map[string]*installedHost) error {
	useTracked := func(v string) bool {
		st, err := os.Lstat(filepath.Join(in.Root, "app-"+v))
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			in.problem("Could not inspect the installed Discord host directory", true)
		}
		return err == nil && st.IsDir() && useApp(in, v, channel, true)
	}
	if marker != "" {
		active, known := states[marker]
		if (!known || active != nil) && useTracked(marker) {
			return nil
		}
		in.problem("The Discord host selected by app.toml is unavailable", true)
	}

	newestFirst := func(a, b string) int {
		return slices.Compare(parseVersion(b), parseVersion(a))
	}
	var versions []string
	for v, active := range states {
		if active != nil && v != marker {
			versions = append(versions, v)
		}
	}
	slices.SortFunc(versions, newestFirst)
	for _, v := range versions {
		if useTracked(v) {
			return nil
		}
	}

	entries, err := os.ReadDir(in.Root)
	if err != nil {
		return err
	}
	versions = versions[:0]
	for _, entry := range entries {
		v, ok := strings.CutPrefix(entry.Name(), "app-")
		if !ok || !entry.IsDir() || v == marker {
			continue
		}
		if _, known := states[v]; known {
			continue
		}
		if parseVersion(v) != nil {
			versions = append(versions, v)
		}
	}
	slices.SortFunc(versions, newestFirst)
	for _, v := range versions {
		if useApp(in, v, channel, false) {
			return nil
		}
	}
	return nil
}

func useApp(in *installedCheck, v, channel string, tracked bool) bool {
	var candidate Installed
	err := readBuildInfo(filepath.Join(in.Root, "app-"+v), &candidate)
	if errors.Is(err, fs.ErrNotExist) {
		if !tracked {
			return false
		}
	} else if err != nil {
		in.problem("Could not read the installed Discord build_info.json", true)
		return false
	} else if candidate.BuildInfoVersion != v || (candidate.ReleaseChannel != "" && candidate.ReleaseChannel != channel) {
		return false
	}
	in.HostVersion, in.BuildInfoVersion, in.ReleaseChannel = v, candidate.BuildInfoVersion, candidate.ReleaseChannel
	return true
}

func parseVersion(s string) []int {
	var out [3]int
	for i := range out {
		f, rest, more := strings.Cut(s, ".")
		n, err := strconv.Atoi(f)
		if err != nil || n < 0 || strconv.Itoa(n) != f || more != (i < 2) {
			return nil
		}
		out[i], s = n, rest
	}
	return out[:]
}

func resourcesDirs(app string) []string {
	return []string{
		filepath.Join(app, "Discord.app", "Contents", "Resources"),
		filepath.Join(app, "resources"),
	}
}

func readBuildInfo(app string, in *Installed) error {
	var data []byte
	var err error
	for _, dir := range resourcesDirs(app) {
		data, err = os.ReadFile(filepath.Join(dir, "build_info.json"))
		if !errors.Is(err, fs.ErrNotExist) {
			break
		}
	}
	if err != nil {
		return err
	}
	var bi struct {
		ReleaseChannel string `json:"releaseChannel"`
		Version        string `json:"version"`
	}
	if err := json.Unmarshal(data, &bi); err != nil {
		return fmt.Errorf("build_info.json: %w", err)
	}
	in.BuildInfoVersion, in.ReleaseChannel = bi.Version, bi.ReleaseChannel
	return nil
}

func (in *Installed) runtimeChanges(pin RuntimeVersions) RuntimeVersions {
	var changed RuntimeVersions
	if pin.Electron != "" && in.ElectronVersion != pin.Electron {
		changed.Electron = in.ElectronVersion
	}
	if pin.Chromium != "" && in.ChromeVersion != pin.Chromium {
		changed.Chromium = in.ChromeVersion
	}
	return changed
}

var reBundleVersion = regexp.MustCompile(`<key>CFBundleVersion</key>\s*<string>(\d+\.\d+\.\d+)</string>`)

type frameworkCache struct {
	file     fs.FileInfo
	chrome   string
	electron string
}

func (c *Checker) readElectron(app string, in *installedCheck) error {
	fw := filepath.Join(app, "Discord.app", "Contents", "Frameworks", "Electron Framework.framework")
	plist, err := os.ReadFile(filepath.Join(fw, "Resources", "Info.plist"))
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		in.problem("Could not read the installed Discord Electron Info.plist", in.HostVersion == c.pinned.HostVersion && c.pinned.Runtime.Electron != "")
	} else if m := reBundleVersion.FindSubmatch(plist); m != nil {
		in.ElectronVersion = string(m[1])
	}
	bin := filepath.Join(fw, "Versions", "A", "Electron Framework")
	st, err := os.Stat(bin)
	if errors.Is(err, fs.ErrNotExist) {
		bin = filepath.Join(app, "Discord.exe")
		st, err = os.Stat(bin)
	}
	if err != nil {
		return err
	}

	c.mu.Lock()
	cached := c.fw
	c.mu.Unlock()
	if cached.file != nil && os.SameFile(st, cached.file) && st.Size() == cached.file.Size() && st.ModTime().Equal(cached.file.ModTime()) {
		in.ChromeVersion = cached.chrome
		if in.ElectronVersion == "" {
			in.ElectronVersion = cached.electron
		}
		return nil
	}

	f, err := os.Open(bin)
	if err != nil {
		return err
	}
	defer f.Close()
	chrome, electron, err := scanUserAgentVersions(f)
	if in.ElectronVersion == "" {
		in.ElectronVersion = electron
	}
	if err != nil {
		return fmt.Errorf("scan %s: %w", filepath.Base(bin), err)
	}
	c.mu.Lock()
	c.fw = frameworkCache{file: st, chrome: chrome, electron: electron}
	c.mu.Unlock()
	in.ChromeVersion = chrome
	return nil
}

var (
	reChromeUA   = regexp.MustCompile(`Chrome/(\d+\.\d+\.\d+\.\d+)`)
	reElectronUA = regexp.MustCompile(`Electron/(\d+\.\d+\.\d+)`)
)

func versionToken(pattern *regexp.Regexp, window []byte, final bool) string {
	m := pattern.FindSubmatchIndex(window)
	if m == nil || !final && m[1] == len(window) {
		return ""
	}
	return string(window[m[2]:m[3]])
}

func scanUserAgentVersions(r io.Reader) (chrome, electron string, err error) {
	const chunk = 8 << 20
	const overlap = 64
	buf := make([]byte, chunk+overlap)
	carry := 0
	for chrome == "" || electron == "" {
		n, rerr := io.ReadFull(r, buf[carry:])
		window := buf[:carry+n]
		if chrome == "" {
			chrome = versionToken(reChromeUA, window, rerr != nil)
		}
		if electron == "" {
			electron = versionToken(reElectronUA, window, rerr != nil)
		}
		if rerr != nil {
			if errors.Is(rerr, io.EOF) || errors.Is(rerr, io.ErrUnexpectedEOF) {
				break
			}
			return chrome, electron, rerr
		}
		carry = copy(buf, window[len(window)-overlap:])
	}
	if chrome == "" {
		return "", electron, errors.New("no Chrome/ version token")
	}
	return chrome, electron, nil
}

var reBuildInfoLine = regexp.MustCompile(`^\[([^\]]+)\].*\[BUILD INFO\] Release Channel: (\S+), Build Number: (\d+), Version Hash: ([0-9a-f]{40,})\b`)

func readRendererLog(path, channel string, in *Installed) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return err
	}
	for _, tail := range []int64{1 << 20, st.Size()} {
		off := max(st.Size()-tail, 0)
		if _, err := f.Seek(off, io.SeekStart); err != nil {
			return err
		}
		if ok, err := lastBuildInfo(f, channel, in); err != nil || ok {
			return err
		}
		if off == 0 {
			break
		}
	}
	return nil
}

func lastBuildInfo(r io.Reader, channel string, in *Installed) (bool, error) {
	reader := bufio.NewReaderSize(r, 64<<10)
	var stamp, number, hash string
	var skipping bool
	for {
		line, more, err := reader.ReadLine()
		if err == io.EOF {
			break
		}
		if err != nil {
			return false, err
		}
		if more || skipping {
			skipping = more
			continue
		}
		if !bytes.Contains(line, []byte("[BUILD INFO]")) {
			continue
		}
		if m := reBuildInfoLine.FindSubmatch(line); m != nil && string(m[2]) == channel {
			stamp, number, hash = string(m[1]), string(m[3]), string(m[4])
		}
	}
	if hash == "" {
		return false, nil
	}
	n, err := strconv.Atoi(number)
	if err != nil {
		return false, err
	}
	in.WebReleaseChannel, in.WebBuildNumber, in.WebVersionHash = channel, n, hash
	if t, err := time.ParseInLocation("2006-01-02 15:04:05.000", stamp, time.Local); err == nil {
		in.WebSeenAt = t
	}
	return true, nil
}
