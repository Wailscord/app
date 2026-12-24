package catalog

import (
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk"
)

const (
	searchAge      = 10 * time.Minute
	releaseAge     = time.Hour
	pageSize       = 100
	maxPages       = 3
	parallel       = 6
	maxReleaseFile = 4 << 20
	maxSearch      = 16 << 20
	maxDownload    = 256 << 20
)

var ErrNoRelease = errors.New("this repository has no extension release")

type Entry struct {
	Repo        string       `json:"repo"`
	Path        string       `json:"path,omitempty"`
	Description string       `json:"description,omitempty"`
	Stars       int          `json:"stars"`
	Featured    bool         `json:"featured"`
	Manifest    sdk.Manifest `json:"manifest"`
	Size        int64        `json:"size,omitempty"`
	Problem     string       `json:"problem,omitempty"`
	severity    int
}

type Result struct {
	Entries   []Entry   `json:"entries"`
	Flags     []Flag    `json:"flags"`
	FetchedAt time.Time `json:"fetchedAt"`
	Error     string    `json:"error,omitempty"`
}

type repository struct {
	Name        string    `json:"full_name"`
	Description string    `json:"description"`
	Stars       int       `json:"stargazers_count"`
	PushedAt    time.Time `json:"pushed_at"`
	Archived    bool      `json:"archived"`
}

type cachedRelease struct {
	Extensions []sdk.Release `json:"extensions,omitempty"`
	PushedAt   time.Time     `json:"pushedAt"`
	At         time.Time     `json:"at"`
}

func (c cachedRelease) current(r repository, now time.Time) bool {
	settled := c.At.Sub(r.PushedAt) > releaseAge
	return settled && c.PushedAt.Equal(r.PushedAt) && now.Sub(c.At) < releaseAge
}

type cache struct {
	Repos    []repository             `json:"repos"`
	At       time.Time                `json:"at"`
	Releases map[string]cachedRelease `json:"offers"`
	Flags    []Flag                   `json:"flags"`
}

type Catalog struct {
	client *http.Client
	file   *storage.File
	api    string
	site   string
	flags  string
	now    func() time.Time

	known atomic.Pointer[[]Flag]

	mu    sync.Mutex
	cache cache
}

func New(file *storage.File) *Catalog {
	c := &Catalog{client: &http.Client{Timeout: 5 * time.Minute}, file: file, api: "https://api.github.com", site: "https://github.com", flags: flagsURL, now: time.Now}
	if err := file.Load(&c.cache); err != nil {
		c.cache = cache{}
	}
	if c.cache.Releases == nil {
		c.cache.Releases = map[string]cachedRelease{}
	}
	flags := c.cache.Flags
	if flags == nil {
		flags, _ = parseFlags(builtInFlags)
	}
	c.setFlags(flags)
	return c
}

func (c *Catalog) List(ctx context.Context, refresh bool) Result {
	c.mu.Lock()
	defer c.mu.Unlock()
	var problem string
	if refresh || c.now().Sub(c.cache.At) > searchAge {
		repos, err := c.search(ctx)
		if err != nil {
			problem = err.Error()
		} else {
			c.cache.Repos, c.cache.At = repos, c.now()
		}
		if c.loadFlags(ctx) != nil {
			problem = cmp.Or(problem, "Wailscord couldn't load the current list of malicious extensions.")
		}
	}
	repos := withFeatured(c.cache.Repos)
	c.loadReleases(ctx, repos, refresh)
	maps.DeleteFunc(c.cache.Releases, func(name string, _ cachedRelease) bool {
		return !slices.ContainsFunc(repos, func(r repository) bool { return r.Name == name })
	})
	if err := c.file.Save(c.cache); err != nil {
		problem = cmp.Or(problem, err.Error())
	}
	out := Result{Entries: []Entry{}, Flags: c.cache.Flags, FetchedAt: c.cache.At, Error: problem}
	for _, r := range repos {
		for _, release := range c.cache.Releases[r.Name].Extensions {
			e := entry(r, release)
			e.severity = c.severity(e.Repo, e.Manifest.ID)
			out.Entries = append(out.Entries, e)
		}
	}
	slices.SortStableFunc(out.Entries, compareEntries)
	return out
}

func (c *Catalog) Offers(ctx context.Context, names []string) ([]Entry, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	repos := make([]repository, len(names))
	for i, name := range names {
		repos[i] = repository{Name: name, PushedAt: c.cache.Releases[name].PushedAt}
	}
	c.loadReleases(ctx, repos, true)
	entries := []Entry{}
	for _, r := range repos {
		for _, release := range c.cache.Releases[r.Name].Extensions {
			entries = append(entries, entry(r, release))
		}
	}
	return entries, c.file.Save(c.cache)
}

func compareEntries(a, b Entry) int {
	return cmp.Or(
		cmp.Compare(rank(a), rank(b)),
		cmp.Compare(b.Stars, a.Stars),
		strings.Compare(a.Repo, b.Repo),
		strings.Compare(strings.ToLower(a.Manifest.Name), strings.ToLower(b.Manifest.Name)),
	)
}

func rank(e Entry) int {
	switch {
	case e.severity > 0:
		return 2 + e.severity
	case !e.Featured:
		return 2
	case e.Path != "":
		return 1
	}
	return 0
}

func featured(repo string) bool {
	return slices.ContainsFunc(Featured, func(f string) bool { return strings.EqualFold(f, repo) })
}

func withFeatured(found []repository) []repository {
	repos := slices.Clone(found)
	for _, name := range Featured {
		if !slices.ContainsFunc(repos, func(r repository) bool { return strings.EqualFold(r.Name, name) }) {
			repos = append(repos, repository{Name: name})
		}
	}
	return repos
}

func entry(r repository, release sdk.Release) Entry {
	e := Entry{Repo: r.Name, Path: release.Path, Description: r.Description, Stars: r.Stars, Featured: featured(r.Name), Manifest: release.Manifest}
	pkg, ok := release.For(sdk.PlatformOf(runtime.GOOS), runtime.GOARCH)
	switch {
	case release.Manifest.API > sdk.APIVersion:
		e.Problem = "Needs a newer version of Wailscord."
	case !ok:
		e.Problem = "Doesn't support this system."
	default:
		e.Size = pkg.Size
	}
	return e
}

func (c *Catalog) search(ctx context.Context) ([]repository, error) {
	var repos []repository
	for page := 1; page <= maxPages; page++ {
		q := url.Values{"q": {"topic:" + sdk.Topic}, "sort": {"stars"}, "per_page": {strconv.Itoa(pageSize)}, "page": {strconv.Itoa(page)}}
		var out struct {
			Items []repository `json:"items"`
		}
		data, err := c.read(ctx, c.api+"/search/repositories?"+q.Encode(), maxSearch)
		if err != nil {
			return nil, err
		}
		if err := json.Unmarshal(data, &out); err != nil {
			return nil, fmt.Errorf("read GitHub's answer: %w", err)
		}
		for _, r := range out.Items {
			if !r.Archived && repoName.MatchString(r.Name) {
				repos = append(repos, r)
			}
		}
		if len(out.Items) < pageSize {
			break
		}
	}
	return repos, nil
}

func (c *Catalog) loadReleases(ctx context.Context, repos []repository, refresh bool) {
	var mu sync.Mutex
	var wg sync.WaitGroup
	slots := make(chan struct{}, parallel)
	fetched := make(map[string]cachedRelease, len(repos))
	for _, r := range repos {
		if old, ok := c.cache.Releases[r.Name]; ok && !refresh && old.current(r, c.now()) {
			continue
		}
		wg.Go(func() {
			slots <- struct{}{}
			defer func() { <-slots }()
			releases, err := c.latest(ctx, r.Name)
			if err != nil && !errors.Is(err, ErrNoRelease) {
				return
			}
			mu.Lock()
			fetched[r.Name] = cachedRelease{Extensions: releases, PushedAt: r.PushedAt, At: c.now()}
			mu.Unlock()
		})
	}
	wg.Wait()
	maps.Copy(c.cache.Releases, fetched)
}

var repoName = regexp.MustCompile(`^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$`)

func (c *Catalog) latest(ctx context.Context, repo string) ([]sdk.Release, error) {
	if !repoName.MatchString(repo) {
		return nil, fmt.Errorf("invalid repository %q", repo)
	}
	data, err := c.read(ctx, c.site+"/"+repo+"/releases/latest/download/"+sdk.ReleaseFile, maxReleaseFile)
	if err != nil {
		return nil, err
	}
	releases, err := sdk.ParseReleases(data)
	if len(releases) == 0 {
		return nil, fmt.Errorf("%w: %w", ErrNoRelease, err)
	}
	return releases, nil
}

func (c *Catalog) get(ctx context.Context, address string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Wailscord")
	res, err := c.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("could not reach GitHub: %w", err)
	}
	if res.StatusCode == http.StatusOK {
		return res, nil
	}
	res.Body.Close()
	switch {
	case res.StatusCode == http.StatusNotFound:
		return nil, ErrNoRelease
	case res.StatusCode == http.StatusTooManyRequests, res.StatusCode == http.StatusForbidden && res.Header.Get("X-RateLimit-Remaining") == "0":
		return nil, errors.New("GitHub allows no more searches right now. Try again in a minute")
	}
	return nil, fmt.Errorf("GitHub answered %s", res.Status)
}

func (c *Catalog) read(ctx context.Context, address string, limit int64) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	res, err := c.get(ctx, address)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil {
		return nil, fmt.Errorf("read GitHub's answer: %w", err)
	}
	if int64(len(data)) > limit {
		return nil, errors.New("GitHub's answer is too large")
	}
	return data, nil
}

func (c *Catalog) Download(ctx context.Context, repo, id string) (string, error) {
	releases, err := c.latest(ctx, repo)
	if err != nil {
		return "", err
	}
	i := slices.IndexFunc(releases, func(r sdk.Release) bool { return r.Manifest.ID == id })
	if i < 0 {
		return "", fmt.Errorf("%s doesn't offer the extension %s. Refresh the list and try again", repo, id)
	}
	pkg, ok := releases[i].For(sdk.PlatformOf(runtime.GOOS), runtime.GOARCH)
	if !ok || !sdk.ValidPath(pkg.File) || strings.Contains(pkg.File, "/") {
		return "", fmt.Errorf("%s has no package for this system", releases[i].Manifest.Name)
	}
	res, err := c.get(ctx, c.site+"/"+repo+"/releases/latest/download/"+url.PathEscape(pkg.File))
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	return save(res.Body, pkg)
}

func save(r io.Reader, pkg sdk.Package) (path string, err error) {
	f, err := os.CreateTemp("", "wailscord-extension-*.zip")
	if err != nil {
		return "", err
	}
	defer func() {
		if err = errors.Join(err, f.Close()); err != nil {
			err = errors.Join(err, os.Remove(f.Name()))
			path = ""
		}
	}()
	hash := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, hash), io.LimitReader(r, maxDownload+1))
	switch {
	case err != nil:
		return "", fmt.Errorf("download extension: %w", err)
	case n > maxDownload:
		return "", errors.New("the package is too large")
	case !strings.EqualFold(hex.EncodeToString(hash.Sum(nil)), pkg.SHA256):
		return "", errors.New("the download doesn't match its checksum")
	}
	return f.Name(), nil
}
