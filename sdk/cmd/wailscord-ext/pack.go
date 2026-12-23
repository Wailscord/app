package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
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

const manifestFile = "manifest.json"

type project struct {
	manifest sdk.Manifest
	source   string
	out      string
}

func readManifest() (sdk.Manifest, error) {
	var m sdk.Manifest
	b, err := os.ReadFile(manifestFile)
	if err != nil {
		return m, err
	}
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&m); err != nil {
		return m, fmt.Errorf("%s: %w", manifestFile, err)
	}
	if err := m.Validate(); err != nil {
		return m, fmt.Errorf("%s: %w", manifestFile, err)
	}
	return m, nil
}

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
	if _, err := os.Stat("go.mod"); errors.Is(err, fs.ErrNotExist) {
		if p.manifest.Backend.Native != "" {
			return errors.New("there is no go.mod here, and a native backend in another language needs its own packaging")
		}
		return nil
	}
	cmd := exec.Command("go", "build", "-trimpath", "-ldflags=-s -w", "-o", filepath.FromSlash(file), p.source)
	cmd.Env = append(os.Environ(), "GOOS="+goos, "GOARCH="+goarch, "CGO_ENABLED=0")
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("compile for %s/%s: %w", goos, goarch, err)
	}
	return nil
}

func executable(name string, p sdk.Platform) string {
	if p == sdk.Windows && !strings.EqualFold(path.Ext(name), ".exe") {
		return name + ".exe"
	}
	return name
}

func (p project) checkFiles() error {
	return errors.Join(p.checkFrontend(), exist(p.files(sdk.PlatformOf(runtime.GOOS))))
}

func (p project) checkFrontend() error {
	if p.manifest.Frontend == "" {
		return nil
	}
	return exist(append([]string{p.manifest.Frontend}, p.manifest.Styles...))
}

func exist(files []string) error {
	var errs []error
	for _, file := range files {
		if _, err := os.Stat(filepath.FromSlash(file)); err != nil {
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
	for _, name := range []string{"LICENSE", "README.md"} {
		if _, err := os.Stat(name); err == nil {
			add(name)
		}
	}
	return files
}

func (p project) pack() error {
	if err := p.checkFrontend(); err != nil {
		return err
	}
	if err := os.RemoveAll(p.out); err != nil {
		return err
	}
	if err := os.MkdirAll(p.out, 0o755); err != nil {
		return err
	}
	release := sdk.Release{Manifest: p.manifest}
	b := p.manifest.Backend
	if b == nil || b.WASM != "" {
		if err := errors.Join(p.buildHere(), p.checkFiles()); err != nil {
			return err
		}
		pkg, err := p.archive("", "", "")
		if err != nil {
			return err
		}
		release.Packages = append(release.Packages, pkg)
	} else {
		for _, platform := range p.manifest.Platforms {
			for _, arch := range []string{"amd64", "arm64"} {
				file := executable(b.Native, platform)
				if err := p.compile(platform.GOOS(), arch, file); err != nil {
					return err
				}
				pkg, err := p.archive(platform, arch, file)
				if err != nil {
					return err
				}
				release.Packages = append(release.Packages, pkg)
			}
		}
	}
	data, err := json.MarshalIndent(release, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(p.out, sdk.ReleaseFile), append(data, '\n'), 0o644)
}

func (p project) archive(platform sdk.Platform, arch, program string) (sdk.Package, error) {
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
	for _, root := range p.files(platform) {
		err := filepath.WalkDir(filepath.FromSlash(root), func(file string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() {
				return err
			}
			b, err := os.ReadFile(file)
			if err != nil {
				return err
			}
			mode := fs.FileMode(0o644)
			if name := filepath.ToSlash(file); name == program {
				mode = 0o755
			}
			return add(z, filepath.ToSlash(file), mode, b)
		})
		if err != nil {
			return pkg, err
		}
	}
	if err := z.Close(); err != nil {
		return pkg, err
	}
	sum := sha256.Sum256(buf.Bytes())
	pkg.Size, pkg.SHA256 = int64(buf.Len()), hex.EncodeToString(sum[:])
	f, err := os.Create(filepath.Join(p.out, pkg.File))
	if err != nil {
		return pkg, err
	}
	_, err = io.Copy(f, &buf)
	return pkg, errors.Join(err, f.Close())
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
