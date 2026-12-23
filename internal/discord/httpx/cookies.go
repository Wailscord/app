package httpx

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/storage"
	"golang.org/x/net/publicsuffix"
)

type storedCookie struct {
	Name     string    `json:"name"`
	Value    string    `json:"value"`
	Domain   string    `json:"domain"`
	Path     string    `json:"path"`
	HostOnly bool      `json:"host_only"`
	Secure   bool      `json:"secure"`
	HTTPOnly bool      `json:"http_only"`
	SameSite string    `json:"same_site"`
	Expires  time.Time `json:"expires,omitzero"`
	Created  time.Time `json:"created"`
}

func (c *storedCookie) persistent() bool { return !c.Expires.IsZero() }

type cookieContext int

const (
	contextSameSite cookieContext = iota
	contextCrossSite
	contextTopLevel
)

type cookieJar struct {
	path string
	now  func() time.Time

	mu      sync.Mutex
	cookies []*storedCookie
}

func newCookieJar(path string, now func() time.Time) (*cookieJar, error) {
	j := &cookieJar{path: path, now: now}
	if path == "" {
		return j, nil
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return j, nil
	}
	if err != nil {
		return nil, fmt.Errorf("httpx: read cookies: %w", err)
	}
	if err := json.Unmarshal(data, &j.cookies); err != nil {
		return nil, fmt.Errorf("httpx: decode cookies: %w", err)
	}
	return j, nil
}

func siteOf(host string) string {
	site, err := publicsuffix.EffectiveTLDPlusOne(host)
	if err != nil {
		return host
	}
	return site
}

func contextFor(u *url.URL) cookieContext {
	if siteOf(u.Hostname()) == siteOf("discord.com") {
		return contextSameSite
	}
	return contextCrossSite
}

func (j *cookieJar) setCookies(u *url.URL, lines []string, ctx cookieContext) error {
	if len(lines) == 0 {
		return nil
	}
	j.mu.Lock()
	defer j.mu.Unlock()
	now := j.now()
	changed := false
	for _, line := range lines {
		c, err := http.ParseSetCookie(line)
		if err != nil {
			continue
		}
		sc, ok := j.toStored(u, c, now)
		if !ok {
			continue
		}
		if ctx == contextCrossSite && sc.SameSite != "none" {
			continue
		}
		changed = true
		idx := slices.IndexFunc(j.cookies, func(o *storedCookie) bool {
			return o.Name == sc.Name && o.Domain == sc.Domain && o.Path == sc.Path
		})
		expired := !sc.Expires.IsZero() && !sc.Expires.After(now)
		switch {
		case idx >= 0 && expired:
			j.cookies = slices.Delete(j.cookies, idx, idx+1)
		case idx >= 0:
			sc.Created = j.cookies[idx].Created
			j.cookies[idx] = sc
		case !expired:
			j.cookies = append(j.cookies, sc)
		}
	}
	if !changed {
		return nil
	}
	return j.saveLocked()
}

func (j *cookieJar) toStored(u *url.URL, c *http.Cookie, now time.Time) (*storedCookie, bool) {
	host := strings.ToLower(u.Hostname())
	sc := &storedCookie{
		Name: c.Name, Value: c.Value, Secure: c.Secure, HTTPOnly: c.HttpOnly, Created: now,
	}
	if c.Domain == "" {
		sc.Domain, sc.HostOnly = host, true
	} else {
		d := strings.TrimPrefix(strings.ToLower(c.Domain), ".")
		if d != host && !strings.HasSuffix(host, "."+d) {
			return nil, false
		}
		if ps, _ := publicsuffix.PublicSuffix(d); ps == d {
			return nil, false
		}
		sc.Domain = d
	}
	sc.Path = c.Path
	if sc.Path == "" || sc.Path[0] != '/' {
		sc.Path = defaultCookiePath(u.Path)
	}
	switch {
	case c.MaxAge < 0:
		sc.Expires = now.Add(-time.Second)
	case c.MaxAge > 0:
		sc.Expires = now.Add(time.Duration(min(c.MaxAge, 400*24*3600)) * time.Second)
	case !c.Expires.IsZero():
		sc.Expires = minTime(c.Expires, now.Add(400*24*time.Hour))
	}
	switch c.SameSite {
	case http.SameSiteNoneMode:
		sc.SameSite = "none"
		if !sc.Secure {
			return nil, false
		}
	case http.SameSiteLaxMode:
		sc.SameSite = "lax"
	case http.SameSiteStrictMode:
		sc.SameSite = "strict"
	}
	return sc, true
}

func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}

func defaultCookiePath(p string) string {
	if p == "" || p[0] != '/' {
		return "/"
	}
	i := strings.LastIndex(p, "/")
	if i == 0 {
		return "/"
	}
	return p[:i]
}

func (j *cookieJar) header(u *url.URL, ctx cookieContext) string {
	j.mu.Lock()
	defer j.mu.Unlock()
	now := j.now()
	host := strings.ToLower(u.Hostname())
	secure := u.Scheme == "https" || u.Scheme == "wss"
	path := u.Path
	if path == "" {
		path = "/"
	}
	var match []*storedCookie
	expired := false
	for _, c := range j.cookies {
		if !c.Expires.IsZero() && !c.Expires.After(now) {
			expired = true
			continue
		}
		if c.HostOnly && host != c.Domain || !c.HostOnly && host != c.Domain && !strings.HasSuffix(host, "."+c.Domain) {
			continue
		}
		if c.Secure && !secure || !pathMatch(path, c.Path) {
			continue
		}
		if ctx == contextCrossSite && c.SameSite != "none" {
			continue
		}
		match = append(match, c)
	}
	if expired {
		j.cookies = slices.DeleteFunc(j.cookies, func(c *storedCookie) bool {
			return !c.Expires.IsZero() && !c.Expires.After(now)
		})
	}
	slices.SortStableFunc(match, func(a, b *storedCookie) int {
		if c := cmp.Compare(len(b.Path), len(a.Path)); c != 0 {
			return c
		}
		return a.Created.Compare(b.Created)
	})
	parts := make([]string, len(match))
	for i, c := range match {
		parts[i] = c.Name + "=" + c.Value
	}
	return strings.Join(parts, "; ")
}

func pathMatch(reqPath, cookiePath string) bool {
	if reqPath == cookiePath {
		return true
	}
	if strings.HasPrefix(reqPath, cookiePath) {
		return strings.HasSuffix(cookiePath, "/") || reqPath[len(cookiePath)] == '/'
	}
	return false
}

func (j *cookieJar) all() []storedCookie {
	j.mu.Lock()
	defer j.mu.Unlock()
	out := make([]storedCookie, len(j.cookies))
	for i, c := range j.cookies {
		out[i] = *c
	}
	return out
}

func (j *cookieJar) saveLocked() error {
	if j.path == "" {
		return nil
	}
	var keep []*storedCookie
	for _, c := range j.cookies {
		if c.persistent() {
			keep = append(keep, c)
		}
	}
	data, err := json.Marshal(keep)
	if err != nil {
		return fmt.Errorf("httpx: encode cookies: %w", err)
	}
	if err := storage.WriteAtomic(j.path, data, 0o600); err != nil {
		return fmt.Errorf("httpx: write cookies: %w", err)
	}
	return nil
}
