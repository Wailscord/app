package main

import (
	"archive/zip"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Wailscord/app/sdk"
)

func write(t *testing.T, files map[string]string) {
	t.Helper()
	t.Chdir(t.TempDir())
	for name, content := range files {
		if err := os.MkdirAll(filepath.Dir(name), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(name, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func entries(t *testing.T, file string) map[string]os.FileMode {
	t.Helper()
	z, err := zip.OpenReader(file)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	out := map[string]os.FileMode{}
	for _, f := range z.File {
		out[f.Name] = f.Mode()
	}
	return out
}

func release(t *testing.T) sdk.Release {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("release", sdk.ReleaseFile))
	if err != nil {
		t.Fatal(err)
	}
	var r sdk.Release
	if err := json.Unmarshal(b, &r); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestPackFrontend(t *testing.T) {
	write(t, map[string]string{
		"manifest.json":  `{"api":1,"id":"a","name":"A","version":"0.0.0","frontend":"dist/index.js","styles":["dist/index.css"]}`,
		"dist/index.js":  "export default () => {}",
		"dist/index.css": "a{}",
		"src/index.ts":   "source",
	})
	if err := run([]string{"pack", "-version", "v1.2.3"}); err != nil {
		t.Fatal(err)
	}
	r := release(t)
	if r.Manifest.Version != "1.2.3" || len(r.Packages) != 1 || r.Packages[0].File != "a-1.2.3.zip" || r.Packages[0].Platform != "" {
		t.Fatalf("release %+v", r)
	}
	files := entries(t, "release/a-1.2.3.zip")
	if len(files) != 3 || files["dist/index.css"] == 0 || files["src/index.ts"] != 0 {
		t.Fatalf("package %v", files)
	}
	first := r.Packages[0].SHA256
	if err := run([]string{"pack", "-version", "v1.2.3"}); err != nil {
		t.Fatal(err)
	}
	if release(t).Packages[0].SHA256 != first {
		t.Fatal("the same files gave another archive")
	}
}

func TestPackNative(t *testing.T) {
	write(t, map[string]string{
		"manifest.json": `{"api":1,"id":"b","name":"B","version":"1.0.0","platforms":["linux","windows"],"backend":{"native":"bin/b"}}`,
		"go.mod":        "module b\n\ngo 1.24\n",
		"main.go":       "package main\n\nfunc main() {}\n",
	})
	if err := run([]string{"pack"}); err != nil {
		t.Fatal(err)
	}
	r := release(t)
	var names []string
	for _, p := range r.Packages {
		names = append(names, p.File)
	}
	if want := []string{"b-1.0.0-linux-amd64.zip", "b-1.0.0-linux-arm64.zip", "b-1.0.0-windows-amd64.zip", "b-1.0.0-windows-arm64.zip"}; !slices.Equal(names, want) {
		t.Fatalf("packages %v", names)
	}
	if mode := entries(t, "release/b-1.0.0-linux-arm64.zip")["bin/b"]; mode&0o100 == 0 {
		t.Fatalf("program mode %v", mode)
	}
	if entries(t, "release/b-1.0.0-windows-amd64.zip")["bin/b.exe"] == 0 {
		t.Fatal("no Windows program")
	}
	if pkg, ok := r.For(sdk.Windows, "arm64"); !ok || !strings.HasSuffix(pkg.File, "windows-arm64.zip") {
		t.Fatalf("package for Windows %+v", pkg)
	}
	if _, ok := r.For(sdk.MacOS, "arm64"); ok {
		t.Fatal("offered an unsupported system")
	}
}

func TestCheck(t *testing.T) {
	write(t, map[string]string{"manifest.json": `{"api":1,"id":"a","name":"A","version":"1.0.0","frontend":"missing.js"}`})
	if err := run([]string{"check"}); err == nil || !strings.Contains(err.Error(), "missing.js") {
		t.Fatalf("missing file: %v", err)
	}
	write(t, map[string]string{"manifest.json": `{"api":1,"id":"a","name":"A","version":"1.0.0","frontends":"a.js"}`})
	if err := run([]string{"check"}); err == nil || !strings.Contains(err.Error(), "frontends") {
		t.Fatalf("misspelled field: %v", err)
	}
}

func TestPackListsEachFileOnce(t *testing.T) {
	write(t, map[string]string{
		"manifest.json":  `{"api":1,"id":"a","name":"A","version":"1.0.0","frontend":"dist/index.js","styles":["dist/css/a.css"],"backend":{"wasm":"dist/a.wasm"}}`,
		"dist/index.js":  "export default () => {}",
		"dist/css/a.css": "a{}",
		"dist/a.wasm":    "module",
	})
	if err := run([]string{"pack"}); err != nil {
		t.Fatal(err)
	}
	z, err := zip.OpenReader("release/a-1.0.0.zip")
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	if len(z.File) != 4 {
		t.Fatalf("the package has %d files, want 4", len(z.File))
	}
}

func TestPackRefusesIncompleteExtensions(t *testing.T) {
	for name, manifest := range map[string]string{
		"frontend": `{"api":1,"id":"a","name":"A","version":"1.0.0","frontend":"dist/main.js"}`,
		"style":    `{"api":1,"id":"a","name":"A","version":"1.0.0","frontend":"dist/index.js","styles":["dist/a.css"]}`,
		"native":   `{"api":1,"id":"a","name":"A","version":"1.0.0","platforms":["linux"],"backend":{"native":"dist/a"}}`,
	} {
		write(t, map[string]string{"manifest.json": manifest, "dist/index.js": "export default () => {}", "dist/a": "program"})
		if err := run([]string{"pack"}); err == nil {
			t.Errorf("%s: packed", name)
		}
	}
}
