package identity

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"strings"
	"sync"
	"time"
)

const Origin = "https://discord.com"

type Options struct {
	Host      *Host
	StatePath string
	Now       func() time.Time
	Random    io.Reader
}

type Identity struct {
	build     Build
	host      Host
	languages []string
	userAgent string
	secCHUA   string
	now       func() time.Time
	random    io.Reader
	statePath string

	clientLaunchID      string
	fastConnectLaunchID string
	launchSignature     string
	fastConnect         props

	mu        sync.Mutex
	super     props
	location  string
	focused   bool
	authHash  [sha256.Size]byte
	authed    bool
	locale    string
	state     persisted
	lastBeat  time.Time
	lastSaved time.Time
}

func New(b Build, o Options) (*Identity, error) {
	var host Host
	if o.Host != nil {
		host = *o.Host
	} else {
		h, err := DetectHost()
		if err != nil {
			return nil, err
		}
		host = h
	}
	if err := errors.Join(host.validate(), b.validate(host.Phone != nil)); err != nil {
		return nil, err
	}
	if len(host.PreferredLanguages) == 0 {
		host.PreferredLanguages = []string{"en-US"}
	}
	if host.Timezone == "" {
		host.Timezone = "UTC"
	}
	st, err := loadState(o.StatePath)
	if err != nil {
		return nil, err
	}
	id := &Identity{
		build:     b,
		host:      host,
		now:       o.Now,
		random:    o.Random,
		statePath: o.StatePath,
		location:  "/channels/@me",
		focused:   true,
		state:     st,
	}
	if id.now == nil {
		id.now = time.Now
	}
	if id.random == nil {
		id.random = rand.Reader
	}
	start := id.startDesktop
	if id.Mobile() {
		start = id.startMobile
	}
	if err := start(b); err != nil {
		return nil, err
	}
	id.locale = discordLocale(id.languages[0])
	return id, nil
}

func (id *Identity) startDesktop(b Build) (err error) {
	id.languages, id.userAgent, id.secCHUA = navigatorLanguages(id.host.PreferredLanguages), b.userAgent(), b.secCHUA()
	if id.fastConnectLaunchID, err = newUUID(id.random); err != nil {
		return err
	}
	if id.clientLaunchID, err = newUUID(id.random); err != nil {
		return err
	}
	if id.launchSignature, err = newLaunchSignature(id.random); err != nil {
		return err
	}
	id.fastConnect = id.baseProps(id.fastConnectLaunchID)
	id.super = id.baseProps(id.clientLaunchID)
	id.super.set("launch_signature", id.launchSignature)
	return nil
}

func (id *Identity) baseProps(launchID string) props {
	p := newProps()
	p.set("os", "Mac OS X")
	p.set("browser", "Discord Client")
	p.set("release_channel", id.build.ReleaseChannel)
	p.set("client_version", id.build.HostVersion)
	p.set("os_version", id.host.OSVersion)
	p.set("os_version_is_release", true)
	p.set("os_sdk_version", id.host.sdkVersion())
	p.set("os_arch", id.host.Arch)
	p.set("app_arch", id.host.AppArch)
	p.set("system_locale", id.languages[0])
	p.set("has_client_mods", false)
	p.set("client_launch_id", launchID)
	p.set("browser_user_agent", id.userAgent)
	p.set("browser_version", id.build.ElectronVersion)
	p.set("release_channel", strings.SplitN(id.build.ReleaseChannel, "-", 2)[0])
	p.set("client_build_number", id.build.ClientBuildNumber)
	if id.build.NativeBuildNumber != nil {
		p.set("native_build_number", *id.build.NativeBuildNumber)
	}
	p.set("client_event_source", nil)
	p.set("has_client_mods", false)
	p.set("client_launch_id", launchID)
	return p
}

func (id *Identity) Build() Build { return id.build }

func (id *Identity) Host() Host { return id.host }

func (id *Identity) UserAgent() string { return id.userAgent }

func (id *Identity) SecCHUA() string { return id.secCHUA }

func (id *Identity) SecCHUAMobile() string { return "?0" }

func (id *Identity) SecCHUAPlatform() string { return `"macOS"` }

func (id *Identity) ClientLaunchID() string { return id.clientLaunchID }

func (id *Identity) LaunchSignature() string { return id.launchSignature }

func (id *Identity) Languages() []string { return append([]string(nil), id.languages...) }

func (id *Identity) SystemLocale() string { return id.languages[0] }

func (id *Identity) AcceptLanguage() string { return acceptLanguage(id.languages) }

func (id *Identity) NetworkAcceptLanguage() string { return id.languages[0] }

func (id *Identity) Timezone() string { return id.host.Timezone }

func (id *Identity) Locale() string {
	id.mu.Lock()
	defer id.mu.Unlock()
	return id.locale
}

func (id *Identity) SetLocale(locale string) {
	locale = discordLocale(locale)
	id.mu.Lock()
	defer id.mu.Unlock()
	id.locale = locale
}

func (id *Identity) SetLocation(path string) {
	if path == "" || path[0] != '/' {
		path = "/" + path
	}
	id.mu.Lock()
	defer id.mu.Unlock()
	id.location = path
	id.refreshHeartbeatLocked()
}

func (id *Identity) Location() string {
	id.mu.Lock()
	defer id.mu.Unlock()
	return id.location
}

func (id *Identity) Referer() string {
	return Origin + id.Location()
}

func (id *Identity) SetAppFocused(focused bool) {
	id.mu.Lock()
	defer id.mu.Unlock()
	id.focused = focused
	id.refreshHeartbeatLocked()
}

func (id *Identity) SetAuthToken(token string) {
	id.mu.Lock()
	defer id.mu.Unlock()
	h := sha256.Sum256([]byte(token))
	authed := token != ""
	if authed != id.authed || h != id.authHash {
		id.authed, id.authHash = authed, h
		id.state.HeartbeatSession = nil
		id.lastBeat = time.Time{}
		id.saveLocked(true)
	}
	id.refreshHeartbeatLocked()
}

func (id *Identity) InstallationID() string {
	id.mu.Lock()
	defer id.mu.Unlock()
	return id.state.InstallationID
}

func (id *Identity) SetInstallationID(previous, next string) error {
	if next == "" || next == previous {
		return nil
	}
	id.mu.Lock()
	defer id.mu.Unlock()
	if id.state.InstallationID != previous {
		return nil
	}
	id.state.InstallationID = next
	return saveState(id.statePath, id.state)
}

func (id *Identity) Fingerprint() string {
	id.mu.Lock()
	defer id.mu.Unlock()
	return id.state.Fingerprint
}

func (id *Identity) SetFingerprint(v string) error {
	id.mu.Lock()
	defer id.mu.Unlock()
	id.state.Fingerprint = v
	return saveState(id.statePath, id.state)
}

func (id *Identity) SuperProperties() []byte {
	id.mu.Lock()
	defer id.mu.Unlock()
	id.refreshHeartbeatLocked()
	var session any = undefined
	if s := id.state.HeartbeatSession; s != nil && !s.expired(id.now()) {
		session = s.UUID
	}
	if session != id.super.get("client_heartbeat_session_id") {
		id.super.set("client_heartbeat_session_id", session)
	}
	if st := id.appStateLocked(); st != id.super.get("client_app_state") {
		id.super.set("client_app_state", st)
	}
	return id.super.marshal()
}

func (id *Identity) SuperPropertiesBase64() string {
	return base64.StdEncoding.EncodeToString(id.SuperProperties())
}

func (id *Identity) IdentifyProperties() (json.RawMessage, string) {
	id.mu.Lock()
	defer id.mu.Unlock()
	if id.Mobile() {
		return id.mobileFastConnectLocked()
	}
	p := id.fastConnect.clone()
	p.set("is_fast_connect", true)
	return id.identifyLocked(&p)
}

func (id *Identity) GatewayIdentifyProperties() (json.RawMessage, string) {
	id.mu.Lock()
	defer id.mu.Unlock()
	p := id.super.clone()
	p.set("client_app_state", id.appStateLocked())
	p.set("is_fast_connect", false)
	p.set("gateway_connect_reasons", id.connectReasons())
	return id.identifyLocked(&p)
}

func (id *Identity) connectReasons() string {
	if id.Mobile() {
		return "executeRunnable:Discord"
	}
	return "AppSkeleton"
}

func (id *Identity) identifyLocked(p *props) (json.RawMessage, string) {
	installation := id.state.InstallationID
	if installation != "" {
		p.set("installation_id", installation)
	}
	return p.marshal(), installation
}

func (id *Identity) HeartbeatSession() (uuid string, createdAt time.Time, ok bool) {
	id.mu.Lock()
	defer id.mu.Unlock()
	s := id.state.HeartbeatSession
	if s == nil || s.expired(id.now()) {
		return "", time.Time{}, false
	}
	return s.UUID, time.UnixMilli(s.CreatedAtTimestamp), true
}

func (id *Identity) TouchHeartbeatSession() {
	id.mu.Lock()
	defer id.mu.Unlock()
	id.touchLocked()
}

func (id *Identity) AppState() string {
	id.mu.Lock()
	defer id.mu.Unlock()
	return id.appStateLocked()
}

func (id *Identity) appStateLocked() string {
	switch {
	case id.Mobile() && id.focused:
		return "active"
	case id.Mobile():
		return "background"
	case id.focused:
		return "focused"
	}
	return "unfocused"
}

func (id *Identity) activeLocked() bool {
	return id.authed && isSessionRoute(id.location) && id.focused
}

func (id *Identity) refreshHeartbeatLocked() {
	if !id.activeLocked() {
		return
	}
	now := id.now()
	if id.lastBeat.IsZero() || now.Sub(id.lastBeat) >= heartbeatInterval {
		id.lastBeat = now
		id.touchLocked()
	}
}

func (id *Identity) touchLocked() {
	now := id.now()
	s := id.state.HeartbeatSession
	if !id.activeLocked() {
		if s != nil && s.expired(now) {
			id.state.HeartbeatSession = nil
		}
		return
	}
	created := false
	if s == nil || s.expired(now) {
		u, err := newUUID(id.random)
		if err != nil {
			slog.Warn("identity: create heartbeat session", "err", err)
			return
		}
		s = &heartbeatSession{UUID: u, CreatedAtTimestamp: now.UnixMilli(), Version: 1}
		id.state.HeartbeatSession = s
		created = true
	}
	s.LastUsedTimestamp = now.UnixMilli()
	id.saveLocked(created)
}

func (id *Identity) saveLocked(force bool) {
	now := id.now()
	if !force && now.Sub(id.lastSaved) < heartbeatSaveThrottle {
		return
	}
	id.lastSaved = now
	if err := saveState(id.statePath, id.state); err != nil {
		slog.Warn("identity: save state", "err", err)
	}
}

var sessionRoutes = []string{
	"/app", "/channels", "/settings", "/guild-settings", "/library", "/activity", "/activities", "/store",
	"/message-requests", "/shop", "/guild-discovery", "/discovery", "/quest-home", "/quest-bar-preview", "/conjure",
	"/icymi", "/member-verification", "/feature", "/family-center", "/application-directory", "/events",
}

func isSessionRoute(path string) bool {
	path, _, _ = strings.Cut(path, "?")
	for _, r := range sessionRoutes {
		if rest, ok := strings.CutPrefix(path, r); ok && (rest == "" || rest[0] == '/') {
			return true
		}
	}
	return false
}

func (id *Identity) String() string {
	if id.Mobile() {
		return fmt.Sprintf("discord/%s on Android %s", id.build.HostVersion, id.host.OSVersion)
	}
	return fmt.Sprintf("discord/%s web %d on macOS %s %s", id.build.HostVersion, id.build.ClientBuildNumber, id.host.OSVersion, id.host.Arch)
}
