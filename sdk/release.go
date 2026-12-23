package sdk

// Topic is the GitHub topic of a repository that offers an extension.
const Topic = "wailscord-extension"

// ReleaseFile is the name of the file in a GitHub release that describes the extension's packages.
const ReleaseFile = "extension.json"

// Release describes the packages of one version of an extension.
type Release struct {
	Manifest Manifest  `json:"manifest"`
	Packages []Package `json:"packages"`
}

// Package is a ZIP archive with manifest.json at its root.
type Package struct {
	// Platform and Arch are empty if the package works everywhere the manifest allows.
	Platform Platform `json:"platform,omitempty"`
	// Arch is a value of [runtime.GOARCH].
	Arch   string `json:"arch,omitempty"`
	File   string `json:"file"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
}

// For returns the package for a system.
func (r Release) For(p Platform, arch string) (Package, bool) {
	if !r.Manifest.Supports(p) {
		return Package{}, false
	}
	for _, pkg := range r.Packages {
		if (pkg.Platform == "" || pkg.Platform == p) && (pkg.Arch == "" || pkg.Arch == arch) {
			return pkg, true
		}
	}
	return Package{}, false
}
