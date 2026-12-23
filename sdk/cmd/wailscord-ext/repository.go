package main

import (
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"

	"github.com/Wailscord/app/sdk"
)

const extensionsDir = "extensions"

type repository []project

func (r repository) several() bool { return r[0].several() }

func openRepository(names []string, source string) (repository, error) {
	_, err := os.Stat(manifestFile)
	if err == nil {
		if len(names) > 0 {
			return nil, fmt.Errorf("unexpected argument %q: the only extension here is the one of %s", names[0], manifestFile)
		}
		m, err := readManifest(manifestFile)
		return repository{{dir: ".", source: cmp.Or(source, "."), manifest: m}}, err
	}
	if !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	dirs, err := extensionDirs(names)
	if err != nil {
		return nil, err
	}
	if source != "" {
		return nil, errors.New("-source works only in a repository with a single extension. Here the backend is the package in the extension's folder")
	}
	var errs []error
	repo := make(repository, 0, len(dirs))
	for _, dir := range dirs {
		m, err := readManifest(filepath.Join(filepath.FromSlash(dir), manifestFile))
		if err != nil {
			errs = append(errs, err)
			continue
		}
		if i := slices.IndexFunc(repo, func(p project) bool { return p.manifest.ID == m.ID }); i >= 0 {
			errs = append(errs, fmt.Errorf("%s and %s have the same id %q", repo[i].dir, dir, m.ID))
		}
		repo = append(repo, project{dir: dir, source: "./" + dir, manifest: m})
	}
	return repo, errors.Join(errs...)
}

func extensionDirs(names []string) ([]string, error) {
	found, err := filepath.Glob(filepath.Join(extensionsDir, "*", manifestFile))
	if err != nil {
		return nil, err
	}
	if len(found) == 0 {
		return nil, fmt.Errorf("there is no %s here and no %s/<name>/%s", manifestFile, extensionsDir, manifestFile)
	}
	dirs := make([]string, len(found))
	for i, file := range found {
		dirs[i] = filepath.ToSlash(filepath.Dir(file))
	}
	if len(names) == 0 {
		return dirs, nil
	}
	named := make([]string, len(names))
	for i, name := range names {
		named[i] = path.Join(extensionsDir, strings.TrimPrefix(path.Clean(filepath.ToSlash(name)), extensionsDir+"/"))
		if !slices.Contains(dirs, named[i]) {
			return nil, fmt.Errorf("there is no extension %q in the folder %s", name, extensionsDir)
		}
	}
	slices.Sort(named)
	return slices.Compact(named), nil
}

func readManifest(file string) (sdk.Manifest, error) {
	var m sdk.Manifest
	b, err := os.ReadFile(file)
	if err != nil {
		return m, err
	}
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&m); err != nil {
		return m, fmt.Errorf("%s: %w", file, err)
	}
	if err := m.Validate(); err != nil {
		return m, fmt.Errorf("%s: %w", file, err)
	}
	return m, nil
}

func (r repository) each(fn func(project) error) error {
	var errs []error
	for _, p := range r {
		if err := fn(p); err != nil {
			errs = append(errs, r.named(p, err))
		}
	}
	return errors.Join(errs...)
}

func (r repository) named(p project, err error) error {
	if r.several() {
		return fmt.Errorf("%s: %w", p.dir, err)
	}
	return err
}

func (r repository) pack(out, previousFile string) error {
	previous, err := readPrevious(previousFile)
	if err != nil {
		return err
	}
	if err := r.each(project.checkFrontend); err != nil {
		return err
	}
	if err := os.RemoveAll(out); err != nil {
		return err
	}
	if err := os.MkdirAll(out, 0o755); err != nil {
		return err
	}
	releases := make([]sdk.Release, len(r))
	for i, p := range r {
		if releases[i], err = p.pack(out); err != nil {
			return r.named(p, err)
		}
	}
	if err := checkVersions(previous, releases); err != nil {
		return err
	}
	var content any = releases[0]
	if r.several() {
		content = map[string][]sdk.Release{"extensions": releases}
	}
	data, err := json.MarshalIndent(content, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(out, sdk.ReleaseFile), append(data, '\n'), 0o644)
}

func readPrevious(file string) ([]sdk.Release, error) {
	if file == "" {
		return nil, nil
	}
	b, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	releases, err := sdk.ParseReleases(b)
	if err != nil {
		return nil, fmt.Errorf("read the previous release: %w", err)
	}
	return releases, nil
}

func checkVersions(previous, next []sdk.Release) error {
	var unchanged []string
	for _, n := range next {
		i := slices.IndexFunc(previous, func(p sdk.Release) bool { return p.Manifest.ID == n.Manifest.ID })
		if i < 0 {
			continue
		}
		before, err := sdk.ParseVersion(previous[i].Manifest.Version)
		if err != nil {
			return err
		}
		now, err := sdk.ParseVersion(n.Manifest.Version)
		if err != nil {
			return err
		}
		if before == now && !slices.Equal(hashes(previous[i]), hashes(n)) {
			unchanged = append(unchanged, n.Manifest.ID+" "+n.Manifest.Version)
		}
	}
	if len(unchanged) > 0 {
		return fmt.Errorf("these extensions changed but still have the version of the previous release: %s. Raise it, or nobody gets the update", strings.Join(unchanged, ", "))
	}
	return nil
}

func hashes(r sdk.Release) []string {
	sums := make([]string, len(r.Packages))
	for i, pkg := range r.Packages {
		sums[i] = pkg.SHA256
	}
	return sums
}
