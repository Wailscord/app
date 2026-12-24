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
	"strconv"
	"strings"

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
