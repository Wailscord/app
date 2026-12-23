package sdk

import (
	"encoding/json"
	"errors"
	"fmt"
	"path"
)

// Topic is the GitHub topic of a repository that offers extensions.
const Topic = "wailscord-extension"

// ReleaseFile is the name of the file in a GitHub release that describes the packages of its extensions.
// It contains a [Release], or {"extensions": [...]} with a [Release] for each extension of the repository.
const ReleaseFile = "extension.json"

// Release describes the packages of one version of an extension.
type Release struct {
	// Path is the extension's folder in a repository with several extensions, such as "extensions/clock".
	// It is empty if the repository has a single extension.
	Path     string    `json:"path,omitempty"`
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

// ParseReleases reads the content of a [ReleaseFile] in either form.
// If some of several extensions are invalid, it returns the valid ones together with an error about the others.
func ParseReleases(data []byte) ([]Release, error) {
	var file struct {
		Release
		Extensions *[]Release `json:"extensions"`
	}
	if err := json.Unmarshal(data, &file); err != nil {
		return nil, fmt.Errorf("%s: %w", ReleaseFile, err)
	}
	if file.Extensions == nil {
		if file.Path != "" {
			return nil, fmt.Errorf("%s: a single extension can't have the path %q", ReleaseFile, file.Path)
		}
		if err := file.Manifest.Validate(); err != nil {
			return nil, fmt.Errorf("%s: %w", ReleaseFile, err)
		}
		return []Release{file.Release}, nil
	}
	if len(*file.Extensions) == 0 {
		return nil, fmt.Errorf("%s lists no extensions", ReleaseFile)
	}
	var valid []Release
	var errs []error
	paths := make(map[string]string, len(*file.Extensions))
	for _, r := range *file.Extensions {
		if err := r.validate(paths); err != nil {
			errs = append(errs, err)
			continue
		}
		paths[r.Manifest.ID] = r.Path
		valid = append(valid, r)
	}
	if err := errors.Join(errs...); err != nil {
		return valid, fmt.Errorf("%s: %w", ReleaseFile, err)
	}
	return valid, nil
}

func (r Release) validate(paths map[string]string) error {
	if !ValidPath(r.Path) || path.Dir(r.Path) != "extensions" {
		return fmt.Errorf("extension %q has the invalid path %q", r.Manifest.ID, r.Path)
	}
	if err := r.Manifest.Validate(); err != nil {
		return fmt.Errorf("%s: %w", r.Path, err)
	}
	if other, ok := paths[r.Manifest.ID]; ok {
		return fmt.Errorf("%s and %s have the same id %q", other, r.Path, r.Manifest.ID)
	}
	return nil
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
