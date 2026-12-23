package httpx

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const defaultRetryAfter = 5 * time.Second

type limiter struct {
	now func() time.Time

	mu      sync.Mutex
	routes  map[string]string
	buckets map[string]*bucket
	global  time.Time
}

type bucket struct {
	remaining int
	reset     time.Time
}

func newLimiter(now func() time.Time) *limiter {
	return &limiter{now: now, routes: make(map[string]string), buckets: make(map[string]*bucket)}
}

func routeKey(method, path string) (route, major string) {
	path, _, _ = strings.Cut(path, "?")
	orig := strings.Split(strings.Trim(path, "/"), "/")
	segs := make([]string, 0, len(orig))
	var majors []string
	for i, s := range orig {
		prev := ""
		if i > 0 {
			prev = orig[i-1]
		}
		switch {
		case prev == "gift-codes":
			segs = append(segs, ":code")
		case prev == "reactions":
			segs = append(segs, "*")
			return method + " /" + strings.Join(segs, "/"), strings.Join(majors, "/")
		case i == 1 && isSnowflake(s) && (prev == "channels" || prev == "guilds" || prev == "webhooks"):
			majors = append(majors, s)
			segs = append(segs, ":major")
		case i == 2 && orig[0] == "webhooks" && isSnowflake(prev):
			majors = append(majors, s)
			segs = append(segs, ":major")
		case isSnowflake(s):
			segs = append(segs, ":id")
		default:
			segs = append(segs, s)
		}
	}
	return method + " /" + strings.Join(segs, "/"), strings.Join(majors, "/")
}

func isSnowflake(s string) bool {
	if len(s) < 15 || len(s) > 21 {
		return false
	}
	for i := range len(s) {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return true
}

func (l *limiter) stateKeyLocked(route, major string) string {
	if h, ok := l.routes[route]; ok {
		return h + ":" + major
	}
	return route + ":" + major
}

func (l *limiter) wait(ctx context.Context, method, path string) error {
	route, major := routeKey(method, path)
	for {
		l.mu.Lock()
		now := l.now()
		delay := l.global.Sub(now)
		b := l.buckets[l.stateKeyLocked(route, major)]
		if b != nil && b.remaining <= 0 && b.reset.After(now) {
			delay = max(delay, b.reset.Sub(now))
		}
		if delay <= 0 {
			if b != nil && b.remaining > 0 {
				b.remaining--
			}
			l.mu.Unlock()
			return nil
		}
		l.mu.Unlock()
		t := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			t.Stop()
			return context.Cause(ctx)
		case <-t.C:
		}
	}
}

func (l *limiter) update(method, path string, status int, header http.Header, apiErr *APIError) {
	route, major := routeKey(method, path)
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	if h := header.Get("X-RateLimit-Bucket"); h != "" {
		l.routes[route] = h
	}
	key := l.stateKeyLocked(route, major)
	if rem, err := strconv.Atoi(header.Get("X-RateLimit-Remaining")); err == nil {
		b := l.buckets[key]
		if b == nil {
			b = &bucket{}
			l.buckets[key] = b
		}
		b.remaining = rem
		if after, err := strconv.ParseFloat(header.Get("X-RateLimit-Reset-After"), 64); err == nil {
			b.reset = now.Add(time.Duration(after * float64(time.Second)))
		}
	}
	if status != http.StatusTooManyRequests {
		return
	}
	wait := defaultRetryAfter
	if apiErr != nil && apiErr.RetryAfter > 0 {
		wait = apiErr.RetryAfter
	}
	if apiErr != nil && apiErr.Global {
		l.global = maxTime(l.global, now.Add(wait))
		return
	}
	b := l.buckets[key]
	if b == nil {
		b = &bucket{}
		l.buckets[key] = b
	}
	b.remaining = 0
	b.reset = maxTime(b.reset, now.Add(wait))
}

func maxTime(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}
