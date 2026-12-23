package updates

import (
	"context"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/updates/distro"
)

const updaterUserAgent = "Discord-Updater/1"

const maxBody = 4 << 20

type hostManifest struct {
	version         string
	sha256          string
	metadataVersion int
	required        bool
	modules         map[string]Module
}

type manifest struct {
	Full            distro.Package `json:"full"`
	MetadataVersion *int           `json:"metadata_version"`
	RequiredUpdate  bool           `json:"required_update"`
	Modules         jsontext.Value `json:"modules"`
	RequiredModules jsontext.Value `json:"required_modules"`
}

func (c *Checker) manifestURL() string {
	q := make([]string, 0, 6)
	add := func(k, v string) { q = append(q, k+"="+url.QueryEscape(v)) }
	if c.o.InstallID != "" {
		add("install_id", c.o.InstallID)
	}
	add("channel", c.o.Channel)
	add("platform", c.o.Platform)
	add("arch", c.o.Arch)
	if c.o.PlatformVersion != "" {
		add("platform_version", c.o.PlatformVersion)
	}
	if c.pinned.NativeBuildNumber != 0 {
		add("client_version", strconv.Itoa(c.pinned.NativeBuildNumber))
	}
	base := strings.TrimSuffix(c.o.UpdateEndpoint, "/")
	return base + "/distributions/app/manifests/latest?" + strings.Join(q, "&")
}

func (c *Checker) fetchHost(ctx context.Context) (hostManifest, error) {
	h := http.Header{}
	h.Set("User-Agent", updaterUserAgent)
	h.Set("Accept", "*/*")
	body, err := c.get(ctx, c.manifestURL(), h)
	if err != nil {
		return hostManifest{}, fmt.Errorf("host manifest: %w", err)
	}
	var m manifest
	if err := json.Unmarshal(body, &m); err != nil {
		return hostManifest{}, fmt.Errorf("host manifest: %w", err)
	}
	if m.Full.Host == (distro.HostVersion{}) {
		return hostManifest{}, errors.New("host manifest: missing host version")
	}
	out := hostManifest{version: m.Full.Host.String(), required: m.RequiredUpdate}
	if m.MetadataVersion != nil {
		out.metadataVersion = *m.MetadataVersion
	}
	if len(c.pinned.Modules) > 0 {
		out.modules, err = m.packages()
	}
	if c.pinned.HostSHA256 != "" {
		if m.Full.Version != 0 || !m.Full.Valid() {
			return out, errors.Join(err, errors.New("host manifest: invalid desktop package or missing SHA-256"))
		}
		out.sha256 = strings.ToLower(m.Full.SHA256)
	}
	return out, err
}

type webBuild struct {
	number int
	hash   string
}

type webStatus struct {
	build    webBuild
	required bool
}

func versionBucket(t time.Time) int64 {
	return t.Unix() / 60 / 5
}

func (c *Checker) fetchWeb(ctx context.Context) (webStatus, error) {
	u := fmt.Sprintf("%s/assets/version.%s.json?_=%d", c.o.WebEndpoint, c.o.Channel, versionBucket(time.Now()))
	h := http.Header{}
	h.Set("Accept", "*/*")
	body, err := c.get(ctx, u, h)
	if err != nil {
		return webStatus{}, fmt.Errorf("web version: %w", err)
	}
	var v struct {
		Hash     string `json:"hash"`
		Required bool   `json:"required"`
	}
	if err := json.Unmarshal(body, &v); err != nil {
		return webStatus{}, fmt.Errorf("web version: %w", err)
	}
	if v.Hash == "" {
		return webStatus{}, errors.New("web version: empty hash")
	}
	b, err := c.webBuild(ctx, v.Hash)
	if err != nil {
		b.hash = v.Hash
	}
	return webStatus{build: b, required: v.Required}, err
}

func (c *Checker) webBuild(ctx context.Context, hash string) (webBuild, error) {
	if hash == c.pinned.WebVersionHash {
		return webBuild{number: c.pinned.WebBuildNumber, hash: hash}, nil
	}
	c.mu.Lock()
	cached := c.web
	c.mu.Unlock()
	if cached.hash == hash {
		return cached, nil
	}

	u := fmt.Sprintf("%s/app?_=%d", c.o.WebEndpoint, time.Now().UnixMilli())
	h := http.Header{}
	h.Set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7")
	h.Set("Sec-Fetch-Site", "none")
	h.Set("Sec-Fetch-Mode", "navigate")
	h.Set("Sec-Fetch-User", "?1")
	h.Set("Sec-Fetch-Dest", "document")
	body, err := c.get(ctx, u, h)
	if err != nil {
		return webBuild{}, fmt.Errorf("web app html: %w", err)
	}
	b, err := parseGlobalEnv(body)
	if err != nil {
		return webBuild{}, fmt.Errorf("web app html: %w", err)
	}
	if b.hash != hash {
		return webBuild{hash: hash}, nil
	}
	c.mu.Lock()
	c.web = b
	c.mu.Unlock()
	return b, nil
}

var (
	reBuildNumber = regexp.MustCompile(`"BUILD_NUMBER"\s*:\s*"?(\d+)"?`)
	reVersionHash = regexp.MustCompile(`"VERSION_HASH"\s*:\s*"([0-9a-f]+)"`)
)

func parseGlobalEnv(html []byte) (webBuild, error) {
	n := reBuildNumber.FindSubmatch(html)
	h := reVersionHash.FindSubmatch(html)
	if n == nil || h == nil {
		return webBuild{}, errors.New("GLOBAL_ENV BUILD_NUMBER or VERSION_HASH not found")
	}
	num, err := strconv.Atoi(string(n[1]))
	if err != nil {
		return webBuild{}, fmt.Errorf("BUILD_NUMBER: %w", err)
	}
	return webBuild{number: num, hash: string(h[1])}, nil
}

func (c *Checker) get(ctx context.Context, u string, h http.Header) ([]byte, error) {
	resp, err := c.f.Fetch(ctx, http.MethodGet, u, h, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("GET %s: status %d", redactQuery(u), resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBody+1))
	if err != nil {
		return nil, err
	}
	if len(body) > maxBody {
		return nil, fmt.Errorf("GET %s: response exceeds %d bytes", redactQuery(u), maxBody)
	}
	return body, nil
}

func redactQuery(u string) string {
	base, _, _ := strings.Cut(u, "?")
	return base
}
