package extension

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/Wailscord/app/sdk"
)

const manifestFile = "manifest.json"

func readManifest(dir string) (sdk.Manifest, error) {
	var m sdk.Manifest
	b, err := os.ReadFile(filepath.Join(dir, manifestFile))
	if err != nil {
		return m, err
	}
	if err := json.Unmarshal(b, &m); err != nil {
		return m, fmt.Errorf("manifest: %w", err)
	}
	return m, m.Validate()
}

func (r *Registry) Load() []error {
	r.removeLeftovers()
	return r.addFound()
}

func (r *Registry) addFound() []error {
	found, errs := r.scan()
	for dir, m := range found {
		if err := r.add(m, dir, newRunner(m, dir, r.opts.CacheDir)); err != nil {
			errs = append(errs, err)
		}
	}
	return errs
}

func (r *Registry) scan() (map[string]sdk.Manifest, []error) {
	ents, err := os.ReadDir(r.opts.Dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, []error{err}
	}
	var errs []error
	found := map[string]sdk.Manifest{}
	for _, de := range ents {
		dir := filepath.Join(r.opts.Dir, de.Name())
		if st, err := os.Stat(dir); err != nil || !st.IsDir() || strings.HasPrefix(de.Name(), ".") {
			continue
		}
		m, err := readManifest(dir)
		if err != nil {
			errs = append(errs, fmt.Errorf("%s: %w", de.Name(), err))
			continue
		}
		found[dir] = m
	}
	return found, errs
}

func (e *entry) revision() string { return strconv.FormatInt(e.loaded, 36) }

func (r *Registry) FrontendHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if !r.serveFile(w, req) {
			http.NotFound(w, req)
		}
	})
}

func (r *Registry) serveFile(w http.ResponseWriter, req *http.Request) bool {
	parts := strings.SplitN(strings.TrimPrefix(req.URL.Path, "/extensions/"), "/", 3)
	if len(parts) != 3 || !sdk.ValidPath(parts[2]) {
		return false
	}
	r.mu.Lock()
	e := r.entries[parts[0]]
	var dir string
	if e != nil && e.m.Frontend != "" && e.status == StatusRunning && e.revision() == parts[1] {
		dir = e.dir
	}
	r.mu.Unlock()
	if dir == "" {
		return false
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return false
	}
	defer root.Close()
	f, err := root.Open(parts[2])
	if err != nil {
		return false
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() {
		return false
	}
	if manifest, err := root.Stat(manifestFile); err != nil || os.SameFile(st, manifest) {
		return false
	}
	switch filepath.Ext(parts[2]) {
	case ".js", ".mjs":
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
	case ".css":
		w.Header().Set("Content-Type", "text/css; charset=utf-8")
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, req, st.Name(), st.ModTime(), f)
	return true
}
