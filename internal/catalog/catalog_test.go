package catalog

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk"
)

type github struct {
	mu                 sync.Mutex
	searches, releases int
	limited            bool
	pushed             time.Time
	files              map[string]string
}

func (g *github) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if strings.HasPrefix(r.URL.Path, "/search/") {
		g.searches++
		if g.limited {
			w.Header().Set("X-RateLimit-Remaining", "0")
			w.WriteHeader(http.StatusForbidden)
			return
		}
		pushed := ""
		if !g.pushed.IsZero() {
			pushed = `,"pushed_at":"` + g.pushed.Format(time.RFC3339) + `"`
		}
		fmt.Fprint(w, `{"items":[{"full_name":"a/few","stargazers_count":1`+pushed+`},{"full_name":"a/many","stargazers_count":9,"description":"Many"},
			{"full_name":"a/none","stargazers_count":5},{"full_name":"a/old","archived":true},{"full_name":"../x"}]}`)
		return
	}
	g.releases++
	file, ok := g.files[r.URL.Path]
	if !ok {
		http.NotFound(w, r)
		return
	}
	fmt.Fprint(w, file)
}

func release(t *testing.T, id string, change func(*sdk.Release)) string {
	t.Helper()
	sum := sha256.Sum256([]byte("package"))
	r := sdk.Release{Manifest: sdk.Manifest{API: 1, ID: id, Name: id, Version: "1.0.0"},
		Packages: []sdk.Package{{File: "p.zip", Size: 7, SHA256: hex.EncodeToString(sum[:])}}}
	if change != nil {
		change(&r)
	}
	b, err := json.Marshal(r)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

const latest = "/releases/latest/download/"

func testCatalog(t *testing.T, g *github) *Catalog {
	t.Helper()
	srv := httptest.NewServer(g)
	t.Cleanup(srv.Close)
	c := New(storage.NewFile(filepath.Join(t.TempDir(), "catalog.json")))
	c.api, c.site = srv.URL, srv.URL
	return c
}

func names(r Result) string {
	var out []string
	for _, e := range r.Entries {
		name := e.Repo
		if e.Featured {
			name = "*" + name
		}
		if e.Problem != "" {
			name += "!"
		}
		out = append(out, name)
	}
	return strings.Join(out, " ")
}

func TestList(t *testing.T) {
	other := sdk.Android
	if runtime.GOOS == "android" {
		other = sdk.Linux
	}
	g := &github{files: map[string]string{
		"/a/few" + latest + sdk.ReleaseFile:          release(t, "few", func(r *sdk.Release) { r.Packages[0].Platform = other }),
		"/a/many" + latest + sdk.ReleaseFile:         release(t, "many", func(r *sdk.Release) { r.Manifest.API = sdk.APIVersion + 1 }),
		"/" + Featured[1] + latest + sdk.ReleaseFile: release(t, "mcp", nil),
	}}
	c := testCatalog(t, g)
	now := time.Now()
	c.now = func() time.Time { return now }
	want := "*" + Featured[1] + " a/many! a/few!"
	if r := c.List(t.Context(), false); names(r) != want || r.Error != "" {
		t.Fatalf("list = %s, %s, want %s", names(r), r.Error, want)
	}
	searches, releases := g.searches, g.releases
	if c.List(t.Context(), false); g.searches != searches || g.releases != releases {
		t.Fatal("a second look asked GitHub again")
	}
	for range 5 {
		if r := c.List(t.Context(), true); names(r) != want {
			t.Fatalf("refreshed = %s", names(r))
		}
	}
	g.pushed = now.Truncate(time.Second)
	c.List(t.Context(), true)
	releases = g.releases
	now = now.Add(2 * searchAge)
	if c.List(t.Context(), false); g.releases != releases+1 {
		t.Fatalf("%d releases were checked again, want the one of the fresh push", g.releases-releases)
	}
	g.limited = true
	now = now.Add(2 * searchAge)
	if r := c.List(t.Context(), false); names(r) != want || !strings.Contains(r.Error, "Try again") {
		t.Fatalf("limited = %s, %q", names(r), r.Error)
	}
	reopened := New(c.file)
	reopened.api, reopened.site = "http://127.0.0.1:1", "http://127.0.0.1:1"
	if r := reopened.List(t.Context(), true); names(r) != want || r.Error == "" {
		t.Fatalf("offline = %s, %q", names(r), r.Error)
	}
}

func TestDownload(t *testing.T) {
	g := &github{files: map[string]string{
		"/a/good" + latest + sdk.ReleaseFile: release(t, "good", nil),
		"/a/good" + latest + "p.zip":         "package",
		"/a/bad" + latest + sdk.ReleaseFile:  release(t, "bad", nil),
		"/a/bad" + latest + "p.zip":          "changed",
		"/a/path" + latest + sdk.ReleaseFile: release(t, "path", func(r *sdk.Release) { r.Packages[0].File = "../p.zip" }),
	}}
	c := testCatalog(t, g)
	m, path, err := c.Download(t.Context(), "a/good")
	if err != nil {
		t.Fatal(err)
	}
	defer os.Remove(path)
	if b, err := os.ReadFile(path); err != nil || string(b) != "package" || m.ID != "good" {
		t.Fatalf("downloaded %q of %s, %v", b, m.ID, err)
	}
	for repo, want := range map[string]string{"a/bad": "checksum", "a/path": "no package", "a/none": "no extension release", "a/../b": "invalid repository"} {
		if _, path, err := c.Download(t.Context(), repo); err == nil || path != "" || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %q, %v", repo, path, err)
		}
	}
}
