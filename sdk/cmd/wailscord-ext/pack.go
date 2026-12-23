package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk"
)

const (
	manifestFile = "manifest.json"
	licenseFile  = "LICENSE"
)

type project struct {
	dir      string
	source   string
	manifest sdk.Manifest
}

func (p project) path(file string) string {
	return filepath.Join(filepath.FromSlash(p.dir), filepath.FromSlash(file))
}

func (p project) several() bool { return p.dir != "." }

func (p project) buildHere() error {
	b := p.manifest.Backend
	switch {
	case b == nil:
		return nil
	case b.WASM != "":
		return p.compile("wasip1", "wasm", b.WASM)
	default:
		return p.compile(runtime.GOOS, runtime.GOARCH, executable(b.Native, sdk.PlatformOf(runtime.GOOS)))
	}
}

func (p project) compile(goos, goarch, file string) error {
	ok, err := p.hasGo()
	if err != nil {
		return err
	}
	if !ok {
		if p.manifest.Backend.Native != "" {
			return errors.New("there is no Go program here, and a native backend in another language needs its own packaging")
		}
		return nil
	}
	cmd := exec.Command("go", "build", "-trimpath", "-buildvcs=false", "-ldflags=-s -w -buildid=", "-o", p.path(file), p.source)
	cmd.Env = append(os.Environ(), "GOOS="+goos, "GOARCH="+goarch, "CGO_ENABLED=0")
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("compile for %s/%s: %w", goos, goarch, err)
	}
	return nil
}

func (p project) hasGo() (bool, error) {
	if _, err := os.Stat("go.mod"); errors.Is(err, fs.ErrNotExist) {
		return false, nil
	} else if err != nil || !p.several() {
		return err == nil, err
	}
	files, err := filepath.Glob(p.path("*.go"))
	return len(files) > 0, err
}

func executable(name string, p sdk.Platform) string {
	if p == sdk.Windows && !strings.EqualFold(path.Ext(name), ".exe") {
		return name + ".exe"
	}
	return name
}

func (p project) checkFiles() error {
	return errors.Join(p.checkFrontend(), p.exist(p.files(sdk.PlatformOf(runtime.GOOS))))
}

func (p project) checkFrontend() error {
	if p.manifest.Frontend == "" {
		return nil
	}
	return p.exist(append([]string{p.manifest.Frontend}, p.manifest.Styles...))
}

func (p project) exist(files []string) error {
	var errs []error
	for _, file := range files {
		if _, err := os.Stat(p.path(file)); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

func (p project) files(platform sdk.Platform) []string {
	var files []string
	add := func(file string) {
		if !slices.ContainsFunc(files, func(known string) bool { return file == known || strings.HasPrefix(file, known+"/") }) {
			files = append(files, file)
		}
	}
	if m := p.manifest; m.Frontend != "" {
		if dir := path.Dir(m.Frontend); dir != "." {
			add(dir)
		} else {
			add(m.Frontend)
		}
		for _, style := range m.Styles {
			add(style)
		}
	}
	if b := p.manifest.Backend; b != nil {
		if b.WASM != "" {
			add(b.WASM)
		} else {
			add(executable(b.Native, platform))
		}
	}
	for _, name := range []string{licenseFile, "README.md"} {
		if _, err := os.Stat(p.path(name)); err == nil {
			add(name)
		}
	}
	return files
}

func (p project) pack(out string) (sdk.Release, error) {
	release := sdk.Release{Manifest: p.manifest}
	if p.several() {
		release.Path = p.dir
	}
	b := p.manifest.Backend
	if b == nil || b.WASM != "" {
		if err := errors.Join(p.buildHere(), p.checkFiles()); err != nil {
			return release, err
		}
		pkg, err := p.archive(out, "", "", "")
		release.Packages = append(release.Packages, pkg)
		return release, err
	}
	for _, platform := range p.manifest.Platforms {
		for _, arch := range []string{"amd64", "arm64"} {
			file := executable(b.Native, platform)
			if err := p.compile(platform.GOOS(), arch, file); err != nil {
				return release, err
			}
			pkg, err := p.archive(out, platform, arch, file)
			if err != nil {
				return release, err
			}
			release.Packages = append(release.Packages, pkg)
		}
	}
	return release, nil
}

func (p project) archive(out string, platform sdk.Platform, arch, program string) (sdk.Package, error) {
	parts := []string{p.manifest.ID, p.manifest.Version}
	if platform != "" {
		parts = append(parts, string(platform), arch)
	}
	pkg := sdk.Package{Platform: platform, Arch: arch, File: strings.Join(parts, "-") + ".zip"}
	manifest, err := json.MarshalIndent(p.manifest, "", "  ")
	if err != nil {
		return pkg, err
	}
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	if err := add(z, manifestFile, 0o644, manifest); err != nil {
		return pkg, err
	}
	files := p.files(platform)
	for _, root := range files {
		if err := p.addTree(z, root, program); err != nil {
			return pkg, err
		}
	}
	if p.several() && !slices.Contains(files, licenseFile) {
		license, err := os.ReadFile(licenseFile)
		if err == nil {
			err = add(z, licenseFile, 0o644, license)
		}
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return pkg, err
		}
	}
	if err := z.Close(); err != nil {
		return pkg, err
	}
	sum := sha256.Sum256(buf.Bytes())
	pkg.Size, pkg.SHA256 = int64(buf.Len()), hex.EncodeToString(sum[:])
	return pkg, os.WriteFile(filepath.Join(out, pkg.File), buf.Bytes(), 0o644)
}

func (p project) addTree(z *zip.Writer, root, program string) error {
	return filepath.WalkDir(p.path(root), func(file string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		b, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		name, err := filepath.Rel(filepath.FromSlash(p.dir), file)
		if err != nil {
			return err
		}
		name = filepath.ToSlash(name)
		mode := fs.FileMode(0o644)
		if name == program {
			mode = 0o755
		}
		return add(z, name, mode, b)
	})
}

var packed = time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)

func add(z *zip.Writer, name string, mode fs.FileMode, content []byte) error {
	h := &zip.FileHeader{Name: name, Method: zip.Deflate, Modified: packed}
	h.SetMode(mode)
	w, err := z.CreateHeader(h)
	if err != nil {
		return err
	}
	_, err = w.Write(content)
	return err
}
