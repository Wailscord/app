package app

import (
	"context"
	"slices"
	"time"

	"github.com/Wailscord/app/internal/updates"
)

const releaseTimeout = 4 * time.Second

func (c *Core) findRelease(ctx context.Context) {
	if !c.checksForUpdates() {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, releaseTimeout)
	defer cancel()
	release, err := c.opts.Releases.Find(ctx)
	if err != nil {
		c.log.Warn("check for a new Wailscord release", "err", err)
	}
	c.mu.Lock()
	c.release = release
	c.mu.Unlock()
}

func (c *Core) checksForUpdates() bool {
	c.preferencesMu.Lock()
	defer c.preferencesMu.Unlock()
	p, err := c.loadPreferences()
	return err == nil && p.CheckForUpdates
}

func (c *Core) loadIgnoredRelease() {
	if c.opts.IgnoredUpdate == nil {
		return
	}
	if err := c.opts.IgnoredUpdate.Load(&c.ignored); err != nil {
		c.log.Warn("load the ignored Discord update", "err", err)
	}
}

func (c *Core) ignoresLocked(st *updates.Status) bool {
	return st.Level != updates.LevelNone && len(c.ignored) > 0 &&
		!slices.ContainsFunc(st.Changes(), func(change string) bool { return !slices.Contains(c.ignored, change) })
}

func (c *Core) ignoreRelease(since time.Time) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.update == nil || c.update.Level == updates.LevelNone || !since.Equal(c.update.ReleaseSince) {
		return nil
	}
	ignored := slices.Clone(c.ignored)
	for _, change := range c.update.Changes() {
		if !slices.Contains(ignored, change) {
			ignored = append(ignored, change)
		}
	}
	if err := c.opts.IgnoredUpdate.Save(ignored); err != nil {
		return err
	}
	st := *c.update
	st.Ignored = true
	c.ignored, c.update = ignored, &st
	return nil
}
