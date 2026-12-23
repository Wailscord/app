package identity

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

type Build struct {
	HostVersion       string
	ReleaseChannel    string
	ElectronVersion   string
	ChromeVersion     string
	ClientBuildNumber int
	NativeBuildNumber *int
	WebVersionHash    string
}

var desktopBuild = Build{
	HostVersion:       "0.0.429",
	ReleaseChannel:    "stable",
	ElectronVersion:   "44.13.2",
	ChromeVersion:     "152.0.7977.169",
	ClientBuildNumber: 700444,
	NativeBuildNumber: new(101988),
	WebVersionHash:    "05e526a7e232fc1142da04541299ecd12fd4d2b3",
}

var mobileBuild = Build{
	HostVersion:       "359.24",
	ReleaseChannel:    "googleRelease",
	ClientBuildNumber: 35902400000000,
}

func (b Build) VersionCode() (int, error) {
	major, minor, _ := strings.Cut(b.HostVersion, ".")
	m, err := strconv.Atoi(major)
	if err != nil {
		return 0, fmt.Errorf("identity: invalid version %q", b.HostVersion)
	}
	n, err := strconv.Atoi(minor)
	if err != nil {
		return 0, fmt.Errorf("identity: invalid version %q", b.HostVersion)
	}
	return m*1000 + n, nil
}

func (b Build) ChromeMajor() (int, error) {
	major, _, _ := strings.Cut(b.ChromeVersion, ".")
	n, err := strconv.Atoi(major)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("identity: invalid chrome version %q", b.ChromeVersion)
	}
	return n, nil
}

func (b Build) validate(mobile bool) error {
	switch {
	case b.HostVersion == "":
		return errors.New("identity: empty host version")
	case b.ReleaseChannel == "":
		return errors.New("identity: empty release channel")
	case b.ElectronVersion == "" && !mobile:
		return errors.New("identity: empty electron version")
	case b.ClientBuildNumber <= 0:
		return fmt.Errorf("identity: invalid client build number %d", b.ClientBuildNumber)
	}
	if mobile {
		_, err := b.VersionCode()
		return err
	}
	_, err := b.ChromeMajor()
	return err
}

func (b Build) userAgent() string {
	return "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) discord/" +
		b.HostVersion + " Chrome/" + b.ChromeVersion + " Electron/" + b.ElectronVersion + " Safari/537.36"
}

func (b Build) secCHUA() string {
	major, err := b.ChromeMajor()
	if err != nil {
		return ""
	}
	greasy := []string{" ", "(", ":", "-", ".", "/", ")", ";", "=", "?", "_"}
	versions := []string{"8", "99", "24"}
	grease := `"Not` + greasy[major%len(greasy)] + "A" + greasy[(major+1)%len(greasy)] + `Brand";v="` + versions[major%len(versions)] + `"`
	chromium := `"Chromium";v="` + strconv.Itoa(major) + `"`
	if major%2 == 0 {
		return grease + ", " + chromium
	}
	return chromium + ", " + grease
}
