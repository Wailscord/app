package app

import (
	"maps"

	"github.com/wailsapp/wails/v3/pkg/services/notifications"

	"github.com/Wailscord/app/internal/updates"
	"github.com/Wailscord/app/sdk/snowflake"
)

const releaseNoticePrefix = "wailscord-update-"

type releaseAlerts struct {
	account  snowflake.ID
	flash    bool
	noticeID string

	hostRequired, webRequired bool

	host, digest  string
	native        int
	modules       map[string]updates.Module
	localHost     string
	localModules  map[string]int
	localArchives map[string]string
	localRuntime  updates.RuntimeVersions
	web, local    webRelease
}

type webRelease struct {
	hash  string
	build int
}

func (w webRelease) matches(other webRelease) bool {
	if w.hash == "" || other.hash == "" {
		return w.build != 0 && w.build == other.build
	}
	return w.hash == other.hash && (w.build == 0 || other.build == 0 || w.build == other.build)
}

func (a *releaseAlerts) observe(s *updates.Status) bool {
	changed := a.observeModules(s)
	if s.LatestHost != "" {
		published := s.LatestHost != a.host
		installedFirst := s.HostOutdated && published && s.LatestHost == a.localHost
		required := s.HostRequired && (s.HostOutdated || s.HostRepacked || s.NativeOutdated || s.ModulesOutdated)
		if required && !a.hostRequired {
			changed = true
		}
		a.hostRequired = required
		if !installedFirst && (s.HostOutdated && published ||
			s.HostRepacked && s.LatestHostSHA256 != a.digest ||
			s.NativeOutdated && s.LatestNativeBuild != a.native) {
			changed = true
		}
		if published || s.LatestHostSHA256 != "" {
			a.digest = s.LatestHostSHA256
		}
		if s.LatestNativeBuild != 0 {
			a.native = s.LatestNativeBuild
		}
		a.host = s.LatestHost
	}
	if s.LatestWebVersionHash != "" {
		web := webRelease{s.LatestWebVersionHash, s.LatestWebBuild}
		if s.WebOutdated && (s.WebRequired && !a.webRequired || !web.matches(a.web) && !web.matches(a.local)) {
			changed = true
		}
		a.webRequired = s.WebOutdated && s.WebRequired
		if web.hash != a.web.hash || web.build != 0 {
			a.web = web
		}
	}
	if in := s.Installed; in != nil && in.HostVersion != "" {
		if s.LocalHostAhead && in.HostVersion != a.localHost && in.HostVersion != a.host {
			changed = true
		}
		a.localHost = in.HostVersion
		if in.HostVersion == s.Pinned.HostVersion {
			delta := s.RuntimeChanges
			if delta.Electron != "" && delta.Electron != a.localRuntime.Electron ||
				delta.Chromium != "" && delta.Chromium != a.localRuntime.Chromium {
				changed = true
			}
			if in.ElectronVersion != "" {
				a.localRuntime.Electron = in.ElectronVersion
			}
			if in.ChromeVersion != "" {
				a.localRuntime.Chromium = in.ChromeVersion
			}
			for _, name := range s.ArchiveChanges {
				if in.Archives[name] != a.localArchives[name] {
					changed = true
				}
			}
			if len(in.Archives) != 0 {
				if a.localArchives == nil {
					a.localArchives = make(map[string]string, len(in.Archives))
				}
				maps.Copy(a.localArchives, in.Archives)
			}
		}
		if in.WebBuildNumber != 0 {
			local := webRelease{in.WebVersionHash, in.WebBuildNumber}
			if (s.LocalWebAhead || s.LocalWebRepacked) && !local.matches(a.local) && !local.matches(a.web) {
				changed = true
			}
			a.local = local
		}
	}
	return changed
}

func (a *releaseAlerts) observeModules(s *updates.Status) bool {
	published := s.LatestHost == s.Pinned.HostVersion && s.LatestModules != nil
	changed := false
	for _, name := range s.ModuleChanges {
		pinned, latest := s.Pinned.Modules[name], s.LatestModules[name]
		previous := a.modules[name]
		if a.modules == nil {
			previous = pinned
		}
		installedFirst := latest.Version > pinned.Version && latest.Version == a.localModules[name] && latest.Version != previous.Version
		if published && latest != pinned && latest != previous && !installedFirst {
			changed = true
		}
		local := installedRevision(s, name)
		if local > pinned.Version && local != a.localModules[name] && local != previous.Version {
			changed = true
		}
	}
	if published {
		a.modules = s.LatestModules
	}
	if in := s.Installed; in != nil && in.HostVersion == s.Pinned.HostVersion && in.Modules != nil {
		a.localModules = in.Modules
	}
	return changed
}

func (s *AppService) SetReleaseAlerts(account snowflake.ID, enabled, flash bool) {
	c := s.c
	c.mu.Lock()
	me, ok := c.sess.State().Me()
	if !ok || me.ID != account {
		c.mu.Unlock()
		return
	}
	var remove string
	if !enabled || c.alerts.account != account {
		remove, c.alerts.noticeID = c.alerts.noticeID, ""
	}
	c.alerts.account = account
	if !enabled {
		c.alerts.account = 0
	}
	c.alerts.flash = flash
	c.mu.Unlock()
	if remove != "" {
		c.removeReleaseNotice(remove)
	}
}

func (c *Core) releaseClick(r notifications.NotificationResponse) *updates.Status {
	c.mu.Lock()
	defer c.mu.Unlock()
	if r.ActionIdentifier != notifications.DefaultActionIdentifier || !c.currentReleaseLocked(r.ID) {
		return nil
	}
	c.alerts.noticeID = ""
	return c.update
}

func (c *Core) currentReleaseLocked(id string) bool {
	if id == "" || c.alerts.noticeID != id || c.alerts.account == 0 || c.loginAllowed {
		return false
	}
	me, ok := c.sess.State().Me()
	return ok && me.ID == c.alerts.account
}

func (c *Core) removeReleaseNotice(id string) {
	if notes := c.desktop.notes; notes != nil {
		if err := notes.RemoveDeliveredNotification(id); err != nil {
			c.log.Warn("clear Discord update notification", "err", err)
		}
	}
}

func (c *Core) notifyRelease(id string) error {
	delivered := false
	defer func() {
		c.mu.Lock()
		stale := !c.currentReleaseLocked(id)
		if (!delivered || stale) && c.alerts.noticeID == id {
			c.alerts.noticeID = ""
		}
		c.mu.Unlock()
		if delivered && stale {
			c.removeReleaseNotice(id)
		}
	}()

	c.mu.Lock()
	flash, current := c.alerts.flash, c.currentReleaseLocked(id)
	c.mu.Unlock()
	if !current || c.sess.Focused() {
		return nil
	}
	if flash {
		c.flash(true)
	}
	notes := c.desktop.notes
	if notes == nil {
		return nil
	}
	ok, err := notes.CheckNotificationAuthorization()
	if err != nil || !ok {
		return err
	}
	c.mu.Lock()
	current = c.currentReleaseLocked(id)
	title := "Discord update available"
	if current {
		desktop := c.update.HostRequired && c.alerts.hostRequired
		web := c.update.WebRequired && c.alerts.webRequired
		switch {
		case desktop && web:
			title = "Discord requires desktop and web updates"
		case desktop:
			title = "Discord requires a desktop update"
		case web:
			title = "Discord requires a web update"
		case len(c.update.ArchiveChanges) > 0:
			title = "Installed Discord files differ"
		case c.update.RuntimeChanges != (updates.RuntimeVersions{}):
			title = "Installed Discord runtime differs"
		}
	}
	c.mu.Unlock()
	if !current || c.sess.Focused() {
		return nil
	}
	err = notes.SendNotification(notifications.NotificationOptions{
		ID:    id,
		Title: title,
		Body:  "Check which versions Wailscord supports before signing in again.",
		Sound: &notifications.NotificationSound{Silent: true},
	})
	delivered = err == nil
	return err
}
