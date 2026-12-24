package catalog

import (
	"cmp"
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
	flags              string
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
	if r.URL.Path == "/flagged.json" {
		fmt.Fprint(w, cmp.Or(g.flags, "[]"))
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

func offer(id string) sdk.Release {
	sum := sha256.Sum256([]byte("package " + id))
	return sdk.Release{Manifest: sdk.Manifest{API: 1, ID: id, Name: id, Version: "1.0.0"},
		Packages: []sdk.Package{{File: id + ".zip", Size: 7, SHA256: hex.EncodeToString(sum[:])}}}
}

func release(t *testing.T, id string, change func(*sdk.Release)) string {
	t.Helper()
	r := offer(id)
	if change != nil {
		change(&r)
	}
	return encode(t, r)
}

func several(t *testing.T, ids ...string) string {
	t.Helper()
	var all []sdk.Release
	for _, id := range ids {
		r := offer(id)
		r.Path = "extensions/" + id
		all = append(all, r)
	}
	return encode(t, map[string]any{"extensions": all})
}

func encode(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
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
	c.api, c.site, c.flags = srv.URL, srv.URL, srv.URL+"/flagged.json"
	return c
}

func offlineCopy(c *Catalog) *Catalog {
	reopened := New(c.file)
	reopened.api, reopened.site, reopened.flags = "http://127.0.0.1:1", "http://127.0.0.1:1", "http://127.0.0.1:1"
	return reopened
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
	if r := offlineCopy(c).List(t.Context(), true); names(r) != want || r.Error == "" {
		t.Fatalf("offline = %s, %q", names(r), r.Error)
	}
}

func TestDownload(t *testing.T) {
	g := &github{files: map[string]string{
		"/a/good" + latest + sdk.ReleaseFile: release(t, "good", nil),
		"/a/good" + latest + "good.zip":      "package good",
		"/a/bad" + latest + sdk.ReleaseFile:  release(t, "bad", nil),
		"/a/bad" + latest + "bad.zip":        "changed",
		"/a/path" + latest + sdk.ReleaseFile: release(t, "path", func(r *sdk.Release) { r.Packages[0].File = "../p.zip" }),
	}}
	c := testCatalog(t, g)
	path, err := c.Download(t.Context(), "a/good", "good")
	if err != nil {
		t.Fatal(err)
	}
	defer os.Remove(path)
	if b, err := os.ReadFile(path); err != nil || string(b) != "package good" {
		t.Fatalf("downloaded %q, %v", b, err)
	}
	for repo, want := range map[string]string{"a/bad": "checksum", "a/path": "no package", "a/none": "no extension release", "a/../b": "invalid repository"} {
		if path, err := c.Download(t.Context(), repo, strings.TrimPrefix(repo, "a/")); err == nil || path != "" || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %q, %v", repo, path, err)
		}
	}
}

func offers(r Result) string {
	var out []string
	for _, e := range r.Entries {
		out = append(out, e.Repo+":"+e.Path+":"+e.Manifest.ID)
	}
	return strings.Join(out, " ")
}

func TestSeveralExtensionsInOneRepository(t *testing.T) {
	collection := Featured[2]
	g := &github{files: map[string]string{
		"/a/many" + latest + sdk.ReleaseFile:         several(t, "zebra", "apple"),
		"/a/few" + latest + sdk.ReleaseFile:          `{"extensions":[{"path":"extensions/x","manifest":{"id":"x"}}]}`,
		"/" + Featured[0] + latest + sdk.ReleaseFile: release(t, "single", nil),
		"/" + collection + latest + sdk.ReleaseFile:  several(t, "notes", "clock"),
		"/" + collection + latest + "clock.zip":      "package clock",
		"/" + collection + latest + "notes.zip":      "package notes",
		"/a/none" + latest + sdk.ReleaseFile:         strings.Repeat(" ", maxReleaseFile+1),
	}}
	c := testCatalog(t, g)
	want := Featured[0] + "::single " + collection + ":extensions/clock:clock " + collection + ":extensions/notes:notes a/many:extensions/apple:apple a/many:extensions/zebra:zebra"
	if r := c.List(t.Context(), false); offers(r) != want {
		t.Fatalf("list = %s, want %s", offers(r), want)
	}
	if r := offlineCopy(c).List(t.Context(), true); offers(r) != want {
		t.Fatalf("offline = %s", offers(r))
	}
	for _, id := range []string{"clock", "notes"} {
		path, err := c.Download(t.Context(), collection, id)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { os.Remove(path) })
		if b, err := os.ReadFile(path); err != nil || string(b) != "package "+id {
			t.Fatalf("downloaded %q for %s, %v", b, id, err)
		}
	}
	if path, err := c.Download(t.Context(), collection, "gone"); err == nil || path != "" || !strings.Contains(err.Error(), "doesn't offer") {
		t.Fatalf("unknown id: %q, %v", path, err)
	}
}

func TestFlaggedExtensionsComeLast(t *testing.T) {
	collection := Featured[2]
	g := &github{files: map[string]string{
		"/a/many" + latest + sdk.ReleaseFile:        release(t, "popular", nil),
		"/a/few" + latest + sdk.ReleaseFile:         release(t, "small", nil),
		"/" + collection + latest + sdk.ReleaseFile: several(t, "notes", "clock"),
	}}
	order := func(r Result) string {
		var ids []string
		for _, e := range r.Entries {
			ids = append(ids, e.Manifest.ID)
		}
		return strings.Join(ids, " ")
	}
	c := testCatalog(t, g)
	if r := c.List(t.Context(), false); order(r) != "clock notes popular small" || len(r.Flags) != 0 {
		t.Fatalf("without flags = %s, %v", order(r), r.Flags)
	}
	g.flags = `[{"repo":"A/Many","level":"potentially-malicious"},{"repo":"A/Many","id":"popular","level":"malicious","reason":"Steals tokens"},
		{"repo":"` + collection + `","id":"clock","level":"potentially-malicious"},{"repo":"a/few","id":"other","level":"malicious"}]`
	want := "notes small clock popular"
	if r := c.List(t.Context(), true); order(r) != want || len(r.Flags) != 4 || r.Flags[1].Reason != "Steals tokens" {
		t.Fatalf("flagged = %s, %v", order(r), r.Flags)
	}
	offline := offlineCopy(c)
	if known := offline.Flags(); len(known) != 4 {
		t.Fatalf("flags before the first look = %v", known)
	}
	if r := offline.List(t.Context(), true); order(r) != want || len(r.Flags) != 4 {
		t.Fatalf("offline = %s, %v", order(r), r.Flags)
	}
	g.flags = "not JSON"
	if r := c.List(t.Context(), true); order(r) != want || !strings.Contains(r.Error, "malicious") {
		t.Fatalf("broken list = %s, %q", order(r), r.Error)
	}
	g.flags, g.limited = "[]", true
	if r := c.List(t.Context(), true); order(r) != "clock notes popular small" || len(r.Flags) != 0 {
		t.Fatalf("cleared during a limited search = %s, %v", order(r), r.Flags)
	}
}

func TestOffersReachTheCatalog(t *testing.T) {
	version := func(v string) string {
		return release(t, "many", func(r *sdk.Release) { r.Manifest.Version = v })
	}
	g := &github{pushed: time.Now().Add(-3 * releaseAge).Truncate(time.Second), files: map[string]string{
		"/a/many" + latest + sdk.ReleaseFile: version("1.0.0"),
		"/a/few" + latest + sdk.ReleaseFile:  release(t, "few", nil),
	}}
	c := testCatalog(t, g)
	c.List(t.Context(), false)
	g.files["/a/many"+latest+sdk.ReleaseFile] = version("1.1.0")
	searches, releases := g.searches, g.releases
	found, err := c.Offers(t.Context(), []string{"a/many", "a/gone"})
	if err != nil || len(found) != 1 || found[0].Repo != "a/many" || found[0].Manifest.Version != "1.1.0" {
		t.Fatalf("offers = %+v, %v", found, err)
	}
	if g.searches != searches || g.releases != releases+2 {
		t.Fatalf("%d searches and %d releases for two repositories", g.searches-searches, g.releases-releases)
	}
	r := c.List(t.Context(), false)
	if names(r) != "a/many a/few" || r.Entries[0].Manifest.Version != "1.1.0" {
		t.Fatalf("list after the check = %s, %+v", names(r), r.Entries)
	}
	g.files = nil
	if found, err := offlineCopy(c).Offers(t.Context(), []string{"a/many"}); err != nil || len(found) != 1 || found[0].Manifest.Version != "1.1.0" {
		t.Fatalf("offline = %+v, %v", found, err)
	}
}

func TestBuiltInFlags(t *testing.T) {
	flags, err := parseFlags(builtInFlags)
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range flags {
		if !repoName.MatchString(f.Repo) || f.Level != PotentiallyMalicious && f.Level != Malicious || f.Reason == "" {
			t.Errorf("invalid entry %+v", f)
		}
	}
}

func TestOldCacheIsFetchedAgain(t *testing.T) {
	g := &github{files: map[string]string{"/a/many" + latest + sdk.ReleaseFile: release(t, "many", nil)}}
	c := testCatalog(t, g)
	now := time.Now().Format(time.RFC3339)
	old := `{"repos":[{"full_name":"a/many","stargazers_count":9}],"at":"` + now + `","releases":{"a/many":{"release":` + release(t, "many", nil) + `,"pushedAt":"0001-01-01T00:00:00Z","at":"` + now + `"}}}`
	if err := os.WriteFile(c.file.Path(), []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	reopened := New(c.file)
	reopened.api, reopened.site, reopened.flags = c.api, c.site, c.flags
	if r := reopened.List(t.Context(), false); names(r) != "a/many" || g.searches != 0 {
		t.Fatalf("after an update = %s, %d searches", names(r), g.searches)
	}
}
