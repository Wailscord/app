package distro

import (
	"encoding/json/v2"
	"errors"
	"fmt"
	"regexp"
)

var (
	ModuleName = regexp.MustCompile(`^discord_[a-z0-9_]{1,80}$`)
	SHA256     = regexp.MustCompile(`^[0-9a-fA-F]{64}$`)
)

type HostVersion [3]uint32

func (h *HostVersion) UnmarshalJSON(data []byte) error {
	var parts [3]*uint32
	if err := json.Unmarshal(data, &parts); err != nil {
		return err
	}
	for i, p := range parts {
		if p == nil {
			return errors.New("missing host version component")
		}
		h[i] = *p
	}
	if *h == (HostVersion{}) {
		return errors.New("empty host version")
	}
	return nil
}

func (h HostVersion) String() string {
	return fmt.Sprintf("%d.%d.%d", h[0], h[1], h[2])
}

type Package struct {
	Host    HostVersion `json:"host_version"`
	Version uint32      `json:"module_version"`
	Size    int64       `json:"package_size"`
	SHA256  string      `json:"package_sha256"`
}

func (p Package) String() string {
	if p.Version == 0 {
		return "host " + p.Host.String()
	}
	return fmt.Sprintf("host %s module %d", p.Host, p.Version)
}

func (p Package) Valid() bool {
	return p.Host != (HostVersion{}) && SHA256.MatchString(p.SHA256)
}
