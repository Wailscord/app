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
	"net/http"
	"net/url"
	"os"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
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
	maxReleaseFile = 1 << 20
	maxDownload    = 256 << 20
)

var ErrNoRelease = errors.New("this repository has no extension release")

type Entry struct {
	Repo        string       `json:"repo"`
	Description string       `json:"description,omitempty"`
	Stars       int          `json:"stars"`
	Featured    bool         `json:"featured"`
	Manifest    sdk.Manifest `json:"manifest"`
	Size        int64        `json:"size,omitempty"`
	Problem     string       `json:"problem,omitempty"`
}

type Result struct {
	Entries   []Entry   `json:"entries"`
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
	Release  *sdk.Release `json:"release,omitempty"`
	PushedAt time.Time    `json:"pushedAt"`
	At       time.Time    `json:"at"`
}

func (c cachedRelease) current(r repository, now time.Time) bool {
	settled := c.At.Sub(r.PushedAt) > releaseAge
	return settled && c.PushedAt.Equal(r.PushedAt) && now.Sub(c.At) < releaseAge
}

type cache struct {
	Repos    []repository             `json:"repos"`
	At       time.Time                `json:"at"`
	Releases map[string]cachedRelease `json:"releases"`
}

type Catalog struct {
	client *http.Client
	file   *storage.File
	api    string
	site   string
	now    func() time.Time

	mu    sync.Mutex
	cache cache
}

func New(file *storage.File) *Catalog {
	c := &Catalog{client: &http.Client{Timeout: 5 * time.Minute}, file: file, api: "https://api.github.com", site: "https://github.com", now: time.Now}
	if err := file.Load(&c.cache); err != nil {
		c.cache = cache{}
	}
	if c.cache.Releases == nil {
		c.cache.Releases = map[string]cachedRelease{}
	}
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
	}
	repos := withFeatured(c.cache.Repos)
	c.loadReleases(ctx, repos, refresh)
	if err := c.file.Save(c.cache); err != nil {
		problem = cmp.Or(problem, err.Error())
	}
	out := Result{Entries: []Entry{}, FetchedAt: c.cache.At, Error: problem}
	for _, r := range repos {
		if release := c.cache.Releases[r.Name].Release; release != nil {
			out.Entries = append(out.Entries, entry(r, *release))
		}
	}
	return out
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
	slices.SortStableFunc(repos, func(a, b repository) int {
		if fa, fb := featured(a.Name), featured(b.Name); fa != fb {
			if fa {
				return -1
			}
			return 1
		}
		return cmp.Compare(b.Stars, a.Stars)
	})
	return repos
}

func entry(r repository, release sdk.Release) Entry {
	e := Entry{Repo: r.Name, Description: r.Description, Stars: r.Stars, Featured: featured(r.Name), Manifest: release.Manifest}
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
		if err := c.getJSON(ctx, c.api+"/search/repositories?"+q.Encode(), 16<<20, &out); err != nil {
			return nil, err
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
	kept := make(map[string]cachedRelease, len(repos))
	for _, r := range repos {
		if old, ok := c.cache.Releases[r.Name]; ok {
			kept[r.Name] = old
		}
	}
	for _, r := range repos {
		if old, ok := c.cache.Releases[r.Name]; ok && !refresh && old.current(r, c.now()) {
			continue
		}
		wg.Go(func() {
			slots <- struct{}{}
			defer func() { <-slots }()
			release, err := c.latest(ctx, r.Name)
			if err != nil && !errors.Is(err, ErrNoRelease) {
				return
			}
			mu.Lock()
			kept[r.Name] = cachedRelease{Release: release, PushedAt: r.PushedAt, At: c.now()}
			mu.Unlock()
		})
	}
	wg.Wait()
	c.cache.Releases = kept
}

var repoName = regexp.MustCompile(`^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$`)

func (c *Catalog) latest(ctx context.Context, repo string) (*sdk.Release, error) {
	if !repoName.MatchString(repo) {
		return nil, fmt.Errorf("invalid repository %q", repo)
	}
	var release sdk.Release
	if err := c.getJSON(ctx, c.site+"/"+repo+"/releases/latest/download/"+sdk.ReleaseFile, maxReleaseFile, &release); err != nil {
		return nil, err
	}
	if err := release.Manifest.Validate(); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrNoRelease, err)
	}
	return &release, nil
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

func (c *Catalog) getJSON(ctx context.Context, address string, limit int64, out any) error {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	res, err := c.get(ctx, address)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if err := json.NewDecoder(io.LimitReader(res.Body, limit)).Decode(out); err != nil {
		return fmt.Errorf("read GitHub's answer: %w", err)
	}
	return nil
}

func (c *Catalog) Download(ctx context.Context, repo string) (sdk.Manifest, string, error) {
	release, err := c.latest(ctx, repo)
	if err != nil {
		return sdk.Manifest{}, "", err
	}
	m := release.Manifest
	pkg, ok := release.For(sdk.PlatformOf(runtime.GOOS), runtime.GOARCH)
	if !ok || !sdk.ValidPath(pkg.File) || strings.Contains(pkg.File, "/") {
		return m, "", fmt.Errorf("%s has no package for this system", m.Name)
	}
	res, err := c.get(ctx, c.site+"/"+repo+"/releases/latest/download/"+url.PathEscape(pkg.File))
	if err != nil {
		return m, "", err
	}
	defer res.Body.Close()
	path, err := save(res.Body, pkg)
	return m, path, err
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
