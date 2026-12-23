package main

import (
	"archive/zip"
	"encoding/json"
	"os"
	"os/exec"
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

const wasmProgram = "package main\n\nfunc main() { println(\"tick\") }\n"

func twoExtensions() map[string]string {
	return map[string]string{
		"go.mod":                         "module repo\n\ngo 1.24\n",
		"LICENSE":                        "shared",
		"extensions/clock/manifest.json": `{"api":1,"id":"clock","name":"Clock","version":"1.2.0","backend":{"wasm":"backend.wasm"}}`,
		"extensions/clock/main.go":       wasmProgram,
		"extensions/notes/manifest.json": `{"api":1,"id":"my-notes","name":"Notes","version":"0.3.0","frontend":"dist/index.js"}`,
		"extensions/notes/dist/index.js": "export default () => {}",
		"extensions/notes/LICENSE":       "own",
		"extensions/shared/util.go":      "package shared\n",
	}
}

func releases(t *testing.T) []sdk.Release {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("release", sdk.ReleaseFile))
	if err != nil {
		t.Fatal(err)
	}
	out, err := sdk.ParseReleases(b)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func git(t *testing.T, args ...string) {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"}, args...)...)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
}

func TestPackSeveral(t *testing.T) {
	write(t, twoExtensions())
	if err := run([]string{"pack"}); err != nil {
		t.Fatal(err)
	}
	first := releases(t)
	if len(first) != 2 || first[0].Path != "extensions/clock" || first[0].Packages[0].File != "clock-1.2.0.zip" || first[1].Path != "extensions/notes" || first[1].Packages[0].File != "my-notes-0.3.0.zip" {
		t.Fatalf("releases %+v", first)
	}
	if files := entries(t, "release/clock-1.2.0.zip"); len(files) != 3 || files["backend.wasm"] == 0 || files["LICENSE"] == 0 {
		t.Fatalf("clock has %v", files)
	}
	if files := entries(t, "release/my-notes-0.3.0.zip"); len(files) != 3 || files["dist/index.js"] == 0 || files["LICENSE"] == 0 {
		t.Fatalf("notes has %v", files)
	}

	write(t, twoExtensions())
	git(t, "init", "-q")
	git(t, "add", ".")
	git(t, "commit", "-qm", "first")
	if err := run([]string{"pack"}); err != nil {
		t.Fatal(err)
	}
	for i, r := range releases(t) {
		if r.Packages[0] != first[i].Packages[0] {
			t.Errorf("%s differs in another folder and commit: %+v, %+v", r.Path, r.Packages[0], first[i].Packages[0])
		}
	}
}

func TestPackNamed(t *testing.T) {
	write(t, twoExtensions())
	if err := run([]string{"pack", "notes"}); err != nil {
		t.Fatal(err)
	}
	if r := releases(t); len(r) != 1 || r[0].Manifest.ID != "my-notes" {
		t.Fatalf("releases %+v", r)
	}
	if err := run([]string{"build", "extensions/clock/"}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat("extensions/clock/backend.wasm"); err != nil {
		t.Fatal(err)
	}
	for want, args := range map[string][]string{
		"version of its own manifest": {"pack", "-version", "v1.0.0"},
		"-source works only":          {"build", "-source", "./cmd"},
		`no extension "shared"`:       {"check", "shared"},
	} {
		if err := run(args); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%v: %v", args, err)
		}
	}
}

func TestSeveralReportsEveryMistake(t *testing.T) {
	files := twoExtensions()
	files["extensions/copy/manifest.json"] = `{"api":1,"id":"clock","name":"Copy","version":"1.0.0"}`
	files["extensions/typo/manifest.json"] = `{"api":1,"id":"typo","nmae":"Typo","version":"1.0.0"}`
	write(t, files)
	err := run([]string{"check"})
	if err == nil || !strings.Contains(err.Error(), "extensions/clock and extensions/copy") || !strings.Contains(err.Error(), "nmae") {
		t.Fatalf("check = %v", err)
	}
	write(t, map[string]string{"extensions/readme.md": ""})
	if err := run([]string{"check"}); err == nil || !strings.Contains(err.Error(), "extensions/<name>/manifest.json") {
		t.Fatalf("empty repository: %v", err)
	}
}

func TestPackKeepsForeignModules(t *testing.T) {
	files := twoExtensions()
	delete(files, "extensions/clock/main.go")
	files["extensions/clock/backend.wasm"] = "from another language"
	write(t, files)
	if err := run([]string{"pack", "clock"}); err != nil {
		t.Fatal(err)
	}
}

func TestPackPrevious(t *testing.T) {
	write(t, twoExtensions())
	previous := filepath.Join("release", sdk.ReleaseFile)
	pack := []string{"pack", "-previous", previous}
	for range 2 {
		if err := run(pack); err != nil {
			t.Fatal(err)
		}
	}
	b, err := os.ReadFile(previous)
	if err != nil {
		t.Fatal(err)
	}
	change := func(files map[string]string) {
		t.Helper()
		files["previous.json"] = string(b)
		for name, content := range files {
			if err := os.WriteFile(name, []byte(content), 0o600); err != nil {
				t.Fatal(err)
			}
		}
	}
	pack[2] = "previous.json"
	change(map[string]string{"extensions/clock/main.go": strings.Replace(wasmProgram, "tick", "tock", 1)})
	if err := run(pack); err == nil || !strings.Contains(err.Error(), "clock 1.2.0") || strings.Contains(err.Error(), "my-notes") {
		t.Fatalf("changed clock: %v", err)
	}
	if _, err := os.Stat(previous); !os.IsNotExist(err) {
		t.Fatalf("a refused release left its %s: %v", sdk.ReleaseFile, err)
	}
	change(map[string]string{"extensions/clock/manifest.json": strings.Replace(twoExtensions()["extensions/clock/manifest.json"], "1.2.0", "1.2.1", 1)})
	if err := run(pack); err != nil {
		t.Fatalf("raised version: %v", err)
	}
	b = []byte("{")
	change(map[string]string{})
	if err := run(pack); err == nil || !strings.Contains(err.Error(), "previous release") {
		t.Fatalf("broken previous file: %v", err)
	}
}
