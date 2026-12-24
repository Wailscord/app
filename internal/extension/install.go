package extension

import (
	"archive/zip"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk"
)

const (
	maxPackageFiles = 5000
	maxPackageSize  = 512 << 20

	stagedPrefix   = ".install-"
	replacedPrefix = ".replaced-"
)

func (r *Registry) Install(ctx context.Context, archive, id, repo string, accepted []sdk.Permission) error {
	if err := os.MkdirAll(r.opts.Dir, 0o700); err != nil {
		return err
	}
	staged, err := os.MkdirTemp(r.opts.Dir, stagedPrefix)
	if err != nil {
		return err
	}
	defer os.RemoveAll(staged)
	if err := unpack(archive, staged); err != nil {
		return fmt.Errorf("unpack extension: %w", err)
	}
	m, err := readManifest(staged)
	if err != nil {
		return err
	}
	if m.ID != id {
		return fmt.Errorf("the package contains %q, not %q", m.ID, id)
	}
	if err := supported(m); err != nil {
		return err
	}
	for _, p := range m.Permissions {
		if !slices.Contains(accepted, p) {
			return fmt.Errorf("%s now asks for the permission %s. Refresh the list and try again", m.Name, p)
		}
	}

	r.lifecycle.Lock()
	defer r.lifecycle.Unlock()
	r.mu.Lock()
	previous, enabled := r.entries[id], r.cfg.Enabled[id]
	r.mu.Unlock()
	dir := filepath.Join(r.opts.Dir, id)
	if previous != nil {
		dir = previous.dir
		r.stopDependents(ctx, id)
		r.stop(ctx, id, StatusStopped, nil)
	} else if _, err := os.Lstat(dir); err == nil {
		return fmt.Errorf("the extensions folder already has something named %s", id)
	}
	if err := r.replaceDir(staged, dir); err != nil {
		if previous != nil && enabled {
			err = errors.Join(err, r.startPlan(ctx, map[string]bool{id: true}))
		}
		return err
	}
	r.forget(id)
	if err := r.add(m, dir, newRunner(m, dir, r.opts.CacheDir)); err != nil {
		return err
	}
	if err := r.saveRepo(id, repo); err != nil {
		return err
	}
	r.emit("", "list", nil)
	if enabled {
		return r.startPlan(ctx, map[string]bool{id: true})
	}
	return nil
}

func (r *Registry) replaceDir(staged, dir string) error {
	backup, err := os.MkdirTemp(r.opts.Dir, replacedPrefix)
	if err != nil {
		return err
	}
	old := filepath.Join(backup, filepath.Base(dir))
	if err := os.Rename(dir, old); err != nil && !errors.Is(err, os.ErrNotExist) {
		return errors.Join(err, os.Remove(backup))
	}
	if err := os.Rename(staged, dir); err != nil {
		if undo := os.Rename(old, dir); undo != nil && !errors.Is(undo, os.ErrNotExist) {
			err = errors.Join(err, undo)
		}
		return errors.Join(err, os.Remove(backup))
	}
	if err := os.RemoveAll(backup); err != nil {
		r.log.Warn("remove replaced extension", "err", err)
	}
	return nil
}

func (r *Registry) removeLeftovers() {
	entries, err := os.ReadDir(r.opts.Dir)
	if err != nil {
		return
	}
	for _, e := range entries {
		dir := filepath.Join(r.opts.Dir, e.Name())
		switch {
		case strings.HasPrefix(e.Name(), replacedPrefix):
			r.restore(dir)
		case !strings.HasPrefix(e.Name(), stagedPrefix):
			continue
		}
		if err := os.RemoveAll(dir); err != nil {
			r.log.Warn("remove unfinished installation", "err", err)
		}
	}
}

func (r *Registry) restore(backup string) {
	entries, err := os.ReadDir(backup)
	if err != nil {
		return
	}
	for _, e := range entries {
		dir := filepath.Join(r.opts.Dir, e.Name())
		if _, err := os.Lstat(dir); !errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err := os.Rename(filepath.Join(backup, e.Name()), dir); err != nil {
			r.log.Warn("restore extension", "err", err)
		}
	}
}

func unpack(archive, dir string) error {
	z, err := zip.OpenReader(archive)
	if err != nil {
		return err
	}
	defer z.Close()
	if len(z.File) > maxPackageFiles {
		return errors.New("the package has too many files")
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	defer root.Close()
	left := int64(maxPackageSize)
	for _, f := range z.File {
		if f.FileInfo().IsDir() {
			continue
		}
		if !f.Mode().IsRegular() || !filepath.IsLocal(filepath.FromSlash(f.Name)) {
			return fmt.Errorf("invalid file %q", f.Name)
		}
		n, err := unpackFile(root, f, left)
		if err != nil {
			return err
		}
		left -= n
	}
	return nil
}

func unpackFile(root *os.Root, f *zip.File, limit int64) (n int64, err error) {
	name := filepath.FromSlash(f.Name)
	if err := root.MkdirAll(filepath.Dir(name), 0o700); err != nil {
		return 0, err
	}
	in, err := f.Open()
	if err != nil {
		return 0, err
	}
	defer in.Close()
	out, err := root.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600|f.Mode()&0o100)
	if err != nil {
		return 0, err
	}
	defer func() { err = errors.Join(err, out.Close()) }()
	n, err = io.Copy(out, io.LimitReader(in, limit+1))
	if err == nil && n > limit {
		err = errors.New("the package is too large")
	}
	return n, err
}

func (r *Registry) Uninstall(ctx context.Context, id string) error {
	r.lifecycle.Lock()
	defer r.lifecycle.Unlock()
	r.mu.Lock()
	e := r.entries[id]
	r.mu.Unlock()
	if e == nil {
		return fmt.Errorf("%w: %s", ErrUnknownExtension, id)
	}
	r.stopDependents(ctx, id)
	r.stop(ctx, id, StatusDisabled, nil)
	if st, err := os.Lstat(e.dir); err == nil && st.Mode()&os.ModeSymlink != 0 {
		if err := os.Remove(e.dir); err != nil {
			return err
		}
	} else if err := os.RemoveAll(e.dir); err != nil {
		return err
	}
	if r.opts.DataDir != "" {
		if err := os.RemoveAll(filepath.Join(r.opts.DataDir, id)); err != nil {
			return err
		}
	}
	r.forget(id)
	r.mu.Lock()
	cfg := r.cfg
	cfg.Enabled, cfg.Settings, cfg.Repos = maps.Clone(cfg.Enabled), maps.Clone(cfg.Settings), maps.Clone(cfg.Repos)
	delete(cfg.Enabled, id)
	delete(cfg.Settings, id)
	delete(cfg.Repos, id)
	err := r.saveConfigLocked(cfg)
	r.mu.Unlock()
	r.emit("", "list", nil)
	return err
}

func (r *Registry) Reload(ctx context.Context) error {
	r.lifecycle.Lock()
	defer r.lifecycle.Unlock()
	for _, id := range slices.Backward(r.order()) {
		r.stop(ctx, id, StatusStopped, nil)
		r.forget(id)
	}
	errs := r.addFound()
	r.emit("", "list", nil)
	r.startEnabled(ctx)
	return errors.Join(errs...)
}

func (r *Registry) forget(id string) {
	r.mu.Lock()
	delete(r.entries, id)
	r.ordered = nil
	r.mu.Unlock()
}

func (r *Registry) saveRepo(id, repo string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	cfg := r.cfg
	cfg.Repos = maps.Clone(cfg.Repos)
	if cfg.Repos == nil {
		cfg.Repos = map[string]string{}
	}
	cfg.Repos[id] = repo
	return r.saveConfigLocked(cfg)
}

func newEntry(m sdk.Manifest, dir string, run runner) *entry {
	return &entry{run: run, m: m, dir: dir, status: StatusStopped, loaded: time.Now().UnixMicro(), size: diskSize(dir)}
}

func diskSize(dir string) int64 {
	var total int64
	_ = fs.WalkDir(os.DirFS(dir), ".", func(_ string, d fs.DirEntry, err error) error {
		if err != nil || !d.Type().IsRegular() {
			return nil
		}
		if info, err := d.Info(); err == nil {
			total += info.Size()
		}
		return nil
	})
	return total
}
