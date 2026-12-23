package app

import (
	"cmp"
	"context"
	"encoding/json"
	"log/slog"
	"maps"
	"net/http"
	"path"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/catalog"
	"github.com/Wailscord/app/internal/desktopidle"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/extension"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/internal/streamtools"
	"github.com/Wailscord/app/internal/updates"
	"github.com/Wailscord/app/sdk/settingsproto"
)

const (
	EventDispatch          = "discord:dispatch"
	EventConnection        = "discord:connection"
	EventDesktopIdle       = "app:idle"
	EventDesktopLink       = "app:desktop-link"
	EventLaunchLink        = "app:launch-link"
	EventStreamTools       = "app:stream-tools"
	EventActivityInventory = "app:activity-inventory"
	EventStartupFacts      = "app:startup-facts"
	EventSpotify           = "app:spotify"
	EventUpdate            = "app:update"
	EventExtension         = "ext:event"
	EventRemoteAuth        = "auth:remote"
)

const TopicUpdate = "app.update"

type Options struct {
	Bus           *bus.Bus
	Session       *session.Session
	Updates       *updates.Checker
	Extensions    *extension.Registry
	Catalog       *catalog.Catalog
	MediaCache    string
	ExtensionsDir string
	Preferences   *storage.File
	WindowColor   *storage.File
	SaveFolder    *storage.File
	Logger        *slog.Logger
}

type Core struct {
	opts Options
	log  *slog.Logger
	sess *session.Session
	reg  *extension.Registry

	app     atomic.Pointer[application.App]
	gameRPC atomic.Pointer[gameRPCServer]
	desktop desktop

	push *pushRegistration

	activityJoins activityJoins
	preferencesMu sync.Mutex
	hidden        atomic.Bool

	bootMu        sync.Mutex
	initialUpdate chan struct{}

	mu           sync.Mutex
	update       *updates.Status
	alerts       releaseAlerts
	link         desktopLink
	clicked      *notifications.NotificationResponse
	streamTools  StreamTools
	loginAllowed bool
	loginEpoch   uint64
	addPrompt    string
	addAccount   string
	challenge    *session.MFAChallenge
	suspended    string
	remotePanel  string
	remoteCancel context.CancelFunc
}

func NewCore(o Options) *Core {
	c := &Core{
		opts:          o,
		log:           cmp.Or(o.Logger, slog.Default()).With("component", "app"),
		sess:          o.Session,
		reg:           o.Extensions,
		initialUpdate: make(chan struct{}),
	}
	o.Bus.Subscribe(session.TopicDispatchPrefix+"*", c.forwardDispatch)
	o.Bus.Subscribe(session.TopicConnection, func(e bus.Event) {
		event, ok := e.Payload.(session.ConnectionEvent)
		if ok {
			c.setCallConnected(event.State == "ready" || event.State == "resumed")
		}
		if ok && event.State == "logged-out" {
			c.mu.Lock()
			c.invalidateLoginsLocked()
			c.alerts.account = 0
			c.alerts.noticeID = ""
			c.clicked = nil
			if !event.Switching || c.link.account != 0 {
				c.link = desktopLink{}
			}
			allowed := c.loginAllowed
			c.mu.Unlock()
			if allowed && !event.Switching {
				go c.loadLoggedOut()
			}
			c.flash(false)
			if notes := c.desktop.notes; notes != nil {
				if err := notes.RemoveAllDeliveredNotifications(); err != nil {
					c.log.Warn("clear desktop notifications", "err", err)
				}
			}
		}
		c.emit(EventConnection, e.Payload)
	})
	o.Bus.Subscribe(session.TopicDesktopIdle, func(e bus.Event) { c.emit(EventDesktopIdle, e.Payload) })
	o.Bus.Subscribe(TopicUpdate, func(e bus.Event) { c.emit(EventUpdate, e.Payload) })
	return c
}

type StreamTools struct {
	Count    int    `json:"count"`
	Revision uint64 `json:"revision"`
}

func (c *Core) SetStreamToolCount(count int) {
	c.mu.Lock()
	c.streamTools = StreamTools{Count: count, Revision: c.streamTools.Revision + 1}
	sample := c.streamTools
	c.mu.Unlock()
	if sample.Revision > 1 {
		c.emit(EventStreamTools, sample)
	}
}

func (c *Core) Run(a *application.App) error {
	c.app.Store(a)
	c.sess.SetActivityInventoryNotifier(func() { c.emit(EventActivityInventory, nil) })
	c.sess.SetStartupFactsNotifier(func() { c.emit(EventStartupFacts, nil) })
	c.sess.SetSpotifyNotifier(func() { c.emit(EventSpotify, nil) })
	defer c.sess.SetActivityInventoryNotifier(nil)
	stopIdle := desktopidle.Observe(c.sess.SetPowerState)
	stopStreaming := streamtools.Observe(c.SetStreamToolCount)
	ctx, cancel := context.WithCancel(a.Context())
	c.startHost(ctx)
	shutdown := sync.OnceFunc(func() {
		cancel()
		stopIdle()
		if stopStreaming != nil {
			stopStreaming()
		}
		c.reg.StopAll(context.WithoutCancel(ctx))
		c.sess.Stop()
	})
	a.OnShutdown(shutdown)
	defer shutdown()
	c.reg.StartAll(ctx)
	go c.RunUpdateChecks(ctx)
	return a.Run()
}

func (c *Core) Services() []application.Service {
	return []application.Service{
		application.NewService(&AppService{c: c}),
		application.NewService(&DiscordService{c: c}),
		application.NewService(&ExtensionService{c: c}),
	}
}

func (c *Core) EmitExtension(ext, event string, payload any) {
	c.emit(EventExtension, map[string]any{"ext": ext, "event": event, "payload": payload})
}

func (c *Core) emit(name string, data any) {
	if a := c.app.Load(); a != nil && a.Context().Err() == nil {
		a.Event.Emit(name, data)
	}
}

type dispatchEvent struct {
	T string          `json:"t"`
	S int64           `json:"s"`
	D json.RawMessage `json:"d"`
}

func (c *Core) forwardDispatch(e bus.Event) {
	d, ok := e.Payload.(gateway.Dispatch)
	if !ok {
		return
	}
	data := d.Data
	switch d.Type {
	case "READY":
		c.setCallConnected(false)
		var err error
		data, err = c.withAccountSettings(data)
		if err != nil {
			c.log.Warn("decode account settings", "err", err)
			return
		}
	case "CALL_CREATE", "CALL_UPDATE", "CALL_DELETE", "CHANNEL_CREATE", "CHANNEL_UPDATE", "CHANNEL_DELETE",
		"VOICE_STATE_UPDATE", "VOICE_STATE_UPDATE_BATCH":
		c.updateCallAttention(nil)
	case "USER_SETTINGS_PROTO_UPDATE":
		data = c.withDecodedSettings(data)
	}
	c.emit(EventDispatch, dispatchEvent{T: d.Type, S: d.Seq, D: data})
}

func (c *Core) withAccountSettings(data json.RawMessage) (json.RawMessage, error) {
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, err
	}
	if doc["user"] == nil {
		return nil, session.ErrNotLoggedIn
	}
	preloaded, frecency, err := c.sess.SettingsJSON()
	if err != nil {
		return nil, err
	}
	idle, err := json.Marshal(c.sess.DesktopIdle())
	if err != nil {
		return nil, err
	}
	doc["desktop_idle"] = idle
	doc["user_settings"] = orEmpty(preloaded)
	doc["frecency_settings"] = orEmpty(frecency)
	return json.Marshal(doc)
}

func (c *Core) withDecodedSettings(data json.RawMessage) json.RawMessage {
	var obj map[string]json.RawMessage
	if err := json.Unmarshal(data, &obj); err != nil {
		return data
	}
	var meta struct {
		Settings struct {
			Type int `json:"type"`
		} `json:"settings"`
	}
	if err := json.Unmarshal(data, &meta); err != nil {
		return data
	}
	decoded, err := c.sess.SettingsJSONOf(cmp.Or(meta.Settings.Type, settingsproto.TypePreloadedUserSettings))
	if err != nil || len(decoded) == 0 {
		return data
	}
	obj["decoded"] = decoded
	out, err := json.Marshal(obj)
	if err != nil {
		return data
	}
	return out
}

func (c *Core) Middleware() application.Middleware {
	media := c.sess.HTTP().MediaHandler(c.opts.MediaCache)
	ext := c.reg.FrontendHandler()
	return func(next http.Handler) http.Handler {
		return canonicalRuntimeRequests(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch {
			case strings.HasPrefix(r.URL.Path, httpx.MediaPrefix):
				media.ServeHTTP(w, r)
			case strings.HasPrefix(r.URL.Path, "/extensions/"):
				ext.ServeHTTP(w, r)
			default:
				next.ServeHTTP(w, pageRequest(r))
			}
		}))
	}
}

func pageRequest(r *http.Request) *http.Request {
	if r.URL.Path == "/" || strings.HasPrefix(r.URL.Path, "/wails/") || strings.HasPrefix(r.URL.Path, "/@") || path.Ext(r.URL.Path) != "" {
		return r
	}
	root := r.Clone(r.Context())
	root.URL.Path, root.URL.RawPath = "/", ""
	return root
}

func (c *Core) checkUpdates(ctx context.Context) updates.Status {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	st, err := c.opts.Updates.Check(ctx)
	if err != nil {
		c.log.Warn("update check", "err", err)
	}
	return c.recordUpdate(st)
}

func (c *Core) recordUpdate(st updates.Status) updates.Status {
	c.mu.Lock()
	prior := c.update
	if prior != nil && !st.CheckedAt.After(prior.CheckedAt) {
		c.mu.Unlock()
		return *prior
	}
	var remove, notify string
	if prior != nil && sameRelease(prior, &st) {
		st.ReleaseSince = prior.ReleaseSince
	} else {
		st.ReleaseSince = st.CheckedAt
		remove, c.alerts.noticeID = c.alerts.noticeID, ""
		if c.alerts.observe(&st) && prior != nil && c.alerts.account != 0 && !c.sess.Focused() {
			notify = releaseNoticePrefix + st.ReleaseSince.UTC().Format(time.RFC3339Nano)
			c.alerts.noticeID = notify
		}
		c.loginAllowed = st.Level == updates.LevelNone && len(st.Errors) == 0
		if !c.loginAllowed {
			c.invalidateLoginsLocked()
			c.sess.InterruptLogin()
		}
	}
	c.update = &st
	c.mu.Unlock()
	if prior == nil {
		close(c.initialUpdate)
	} else {
		c.opts.Bus.Publish(TopicUpdate, st)
	}
	if remove != "" {
		c.removeReleaseNotice(remove)
	}
	c.attendGate(st)
	if notify != "" {
		if err := c.notifyRelease(notify); err != nil {
			c.log.Warn("Discord update notification", "err", err)
		}
	}
	return st
}

func sameRelease(a, b *updates.Status) bool {
	if a.Level != b.Level || a.LatestHost != b.LatestHost || a.LatestHostSHA256 != b.LatestHostSHA256 ||
		a.LatestNativeBuild != b.LatestNativeBuild ||
		a.LatestWebBuild != b.LatestWebBuild || a.LatestWebVersionHash != b.LatestWebVersionHash ||
		a.HostRequired != b.HostRequired || a.WebRequired != b.WebRequired ||
		!slices.Equal(a.Errors, b.Errors) ||
		a.LocalHostAhead != b.LocalHostAhead || a.LocalWebAhead != b.LocalWebAhead || a.LocalWebRepacked != b.LocalWebRepacked ||
		!maps.Equal(a.LatestModules, b.LatestModules) || !slices.Equal(a.ModuleChanges, b.ModuleChanges) ||
		!slices.Equal(a.ArchiveChanges, b.ArchiveChanges) || a.RuntimeChanges != b.RuntimeChanges {
		return false
	}
	for _, name := range a.ArchiveChanges {
		if a.Installed.Archives[name] != b.Installed.Archives[name] {
			return false
		}
	}
	for _, name := range a.ModuleChanges {
		if installedRevision(a, name) != installedRevision(b, name) {
			return false
		}
	}
	localWeb := a.LocalWebAhead || a.LocalWebRepacked
	if !a.LocalHostAhead && !localWeb {
		return true
	}
	return a.Installed != nil && b.Installed != nil &&
		(!a.LocalHostAhead || a.Installed.HostVersion == b.Installed.HostVersion && maps.Equal(a.Installed.Modules, b.Installed.Modules)) &&
		(!localWeb || a.Installed.WebBuildNumber == b.Installed.WebBuildNumber &&
			a.Installed.WebVersionHash == b.Installed.WebVersionHash)
}

func installedRevision(s *updates.Status, name string) int {
	if s.Installed == nil || s.Installed.HostVersion != s.Pinned.HostVersion {
		return 0
	}
	return s.Installed.Modules[name]
}

func (c *Core) RunUpdateChecks(ctx context.Context) {
	c.opts.Updates.Run(ctx, updates.DefaultInterval, func(st updates.Status) {
		c.recordUpdate(st)
	})
}
