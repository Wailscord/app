package app

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf16"
	"uuid"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/sdk/snowflake"
)

type MainActivityBounds struct {
	Left    float64 `json:"left"`
	Top     float64 `json:"top"`
	Width   float64 `json:"width"`
	Height  float64 `json:"height"`
	Visible bool    `json:"visible"`
	PiP     bool    `json:"pip,omitempty"`
	Muted   bool    `json:"muted,omitempty"`
	PopOut  bool    `json:"popOut,omitempty"`
	passive bool
}

func (b MainActivityBounds) valid() bool {
	return b.Left >= 0 && b.Top >= 0 && b.Width >= 0 && b.Height >= 0 && b.Left+b.Width <= 1.000001 && b.Top+b.Height <= 1.000001 &&
		(!b.Visible || b.Width > 0 && b.Height > 0)
}

type MainActivityPreferences struct {
	TestModeOrigin          string  `json:"testModeOrigin,omitempty"`
	FrameRefresh            bool    `json:"frameRefresh,omitempty"`
	ShimV2                  bool    `json:"shimV2,omitempty"`
	Theme                   string  `json:"theme"`
	Density                 string  `json:"density"`
	FontScale               float64 `json:"fontScale"`
	Compact                 bool    `json:"compact"`
	ReducedMotion           bool    `json:"reducedMotion"`
	HighContrast            bool    `json:"highContrast"`
	ForcedColors            bool    `json:"forcedColors"`
	UnderlineLinks          bool    `json:"underlineLinks"`
	HidePersonalInformation bool    `json:"hidePersonalInformation"`
}

type MainActivityLink struct {
	CustomID   string          `json:"customId,omitempty"`
	ReferrerID string          `json:"referrerId,omitempty"`
	FrameLink  *AppChannelLink `json:"frameLink,omitempty"`
}

func (l MainActivityLink) valid() bool {
	if link := l.FrameLink; link != nil {
		return l.CustomID == "" && l.ReferrerID == "" && validFrameHash(link.Hash) && link.current()
	}
	units := 0
	for _, r := range l.CustomID {
		units += utf16.RuneLen(r)
		if units > 64 || r < 0x20 || r == 0x7f || r == '\ufffd' || r == '\ufeff' ||
			r >= '\u200b' && r <= '\u200f' || r >= '\u202a' && r <= '\u202e' || r >= '\u2060' && r <= '\u206f' {
			return false
		}
	}
	if l.ReferrerID == "" {
		return true
	}
	if len(l.ReferrerID) > 20 || l.ReferrerID[0] == '0' {
		return false
	}
	_, err := snowflake.Parse(l.ReferrerID)
	return err == nil
}

func activityShimVersion(v2 bool) string {
	if v2 {
		return "2"
	}
	return "1"
}

func (p MainActivityPreferences) query(frameID string, link MainActivityLink) (url.Values, error) {
	if !slices.Contains([]string{"light", "dark", "darker", "midnight"}, p.Theme) || !slices.Contains([]string{"cozy", "compact", "default"}, p.Density) || !(p.FontScale > 0 && p.FontScale <= 500) {
		return nil, errors.New("invalid activity appearance")
	}
	if !link.valid() {
		return nil, errors.New("invalid activity link")
	}
	q := url.Values{
		"frame_id": {frameID}, "surface": {"0"}, "instance_id": {"example-cl-instance"}, "platform": {activityPlatform}, "discord_shim": {activityShimVersion(p.ShimV2)},
		"theme": {p.Theme}, "ui_density": {p.Density}, "font_scale": {strconv.FormatFloat(math.Round(p.FontScale*100)/100, 'f', -1, 64)},
		"message_display_compact": {strconv.FormatBool(p.Compact)}, "reduced_motion": {strconv.FormatBool(p.ReducedMotion)},
		"high_contrast": {strconv.FormatBool(p.HighContrast)}, "forced_colors": {strconv.FormatBool(p.ForcedColors)},
		"underline_links": {strconv.FormatBool(p.UnderlineLinks)}, "hide_personal_information": {strconv.FormatBool(p.HidePersonalInformation)},
	}
	if p.FrameRefresh && p.TestModeOrigin == "" {
		q.Set("discord_frame_refresh", "true")
	}
	if link.CustomID != "" {
		q.Set("custom_id", link.CustomID)
	}
	if link.ReferrerID != "" {
		q.Set("referrer_id", link.ReferrerID)
	}
	return q, nil
}

type mainActivityApplication struct {
	ID           snowflake.ID               `json:"id"`
	Name         string                     `json:"name"`
	ProjectID    string                     `json:"conjure_project_id"`
	Surfaces     []int                      `json:"embedded_surfaces"`
	Flags        json.Number                `json:"flags"`
	FlagsNew     *json.Number               `json:"flags_new"`
	Integrations map[string]json.RawMessage `json:"integration_types_config"`
	Config       struct {
		AgeGate   bool     `json:"requires_age_gate"`
		Platforms []string `json:"supported_platforms"`
	} `json:"embedded_activity_config"`
	Classification state.ActivityClassification `json:"content_classification"`
	Bot            struct {
		ID snowflake.ID `json:"id"`
	} `json:"bot"`
}

func (a *mainActivityApplication) flagMask() (uint64, error) {
	flags := a.Flags
	if a.FlagsNew != nil {
		flags = *a.FlagsNew
	}
	return strconv.ParseUint(flags.String(), 10, 64)
}

func (a *mainActivityApplication) eligible(allowed *bool, ageConfirmed bool) bool {
	mask, err := a.flagMask()
	return err == nil && mask&(1<<9) != 0 && a.supported(allowed, ageConfirmed)
}

func (a *mainActivityApplication) sharedTarget(target session.ChannelActivityTarget) bool {
	if target.InstanceID != "" && target.BotID == 0 {
		return true
	}
	if a.ProjectID != "" && (slices.Contains(a.Surfaces, appChannelSurface) || slices.Contains(a.Surfaces, voiceChannelSurface)) {
		return false
	}
	if a.FlagsNew == nil && a.Flags == "" {
		return true
	}
	mask, err := a.flagMask()
	return err == nil && mask&(1<<9) == 0
}

func (a *mainActivityApplication) supported(allowed *bool, ageConfirmed bool) bool {
	return a.supportsSurface(0, allowed, ageConfirmed)
}

func (a *mainActivityApplication) supportsSurface(surface int, allowed *bool, ageConfirmed bool) bool {
	if a.ID == 0 || a.Name == "" || !slices.Contains(a.Surfaces, surface) || a.Config.Platforms != nil && !slices.Contains(a.Config.Platforms, "web") {
		return false
	}
	if allowed != nil && *allowed {
		return true
	}
	return !a.Classification.Restricted() && (!a.Config.AgeGate || allowed == nil && ageConfirmed)
}

type MainActivityEvent struct {
	Type          string                         `json:"type"`
	Room          *session.ChannelActivityTarget `json:"room,omitempty"`
	Consent       *MainActivityConsent           `json:"consent,omitempty"`
	RequestID     string                         `json:"requestId,omitempty"`
	URL           string                         `json:"url,omitempty"`
	Message       string                         `json:"message,omitempty"`
	Failure       *MainActivityFailure           `json:"failure,omitempty"`
	Content       *MainActivityContent           `json:"content,omitempty"`
	Command       *MainActivityCommandShare      `json:"command,omitempty"`
	Dialog        *MainActivityDialog            `json:"dialog,omitempty"`
	Menu          *MainActivityMenu              `json:"menu,omitempty"`
	Media         *MainActivityMedia             `json:"media,omitempty"`
	UserID        string                         `json:"userId,omitempty"`
	Popout        *MainActivityPoint             `json:"popout,omitempty"`
	GameID        string                         `json:"gameId,omitempty"`
	QuestID       string                         `json:"questId,omitempty"`
	ApplicationID string                         `json:"applicationId,omitempty"`
	SKUID         string                         `json:"skuId"`
	TestMode      bool                           `json:"testMode"`
}

const (
	mainActivityRequestLimit = 64 << 10
	mainActivityReplyLimit   = 4 << 20
)

type mainActivityFrame interface {
	layout(context.Context, MainActivityBounds) error
	post(context.Context, uint64, []byte) error
	tooltip(context.Context, *activityTooltip) error
}

type mainActivityHost struct {
	lease            *paymentSDKLease
	ctx              context.Context
	cancel           context.CancelFunc
	view             mainActivityFrame
	openLink         func(context.Context, string) error
	account          snowflake.ID
	sessionID        string
	app              mainActivityApplication
	rest             *rest.Client
	bus              *bus.Bus
	session          *session.Session
	frameID          string
	link             MainActivityLink
	channel          *session.ChannelActivity
	appRoom          *session.AppChannelWatch
	joins            *activityJoins
	source           struct{ channelID, guildID snowflake.ID }
	location         mainActivityLocation
	query            url.Values
	standaloneHello  bool
	testOrigin       string
	inbox            chan string
	staged           atomic.Pointer[activityContentInput]
	events           chan MainActivityEvent
	toasts           chan MainActivityToast
	layoutMu         sync.Mutex
	bounds           MainActivityBounds
	layoutChanged    chan struct{}
	canFloat         bool
	interactivePIP   bool
	pending          *mainActivityDecision
	profileAfter     time.Time
	gameProfileAfter time.Time
	mediaAfter       time.Time
	menuAfter        time.Time
	momentAfter      time.Time
	claimed          chan struct{}
}

func (h *mainActivityHost) receive(epoch uint64, packet string) {
	if epoch == 1 && packet != "failed" && len(packet) <= mainActivityRequestLimit {
		if strings.HasPrefix(packet, "[2,") {
			h.layoutMu.Lock()
			pending := h.pending != nil
			h.layoutMu.Unlock()
			if pending {
				h.lease.revoke()
				return
			}
		}
		select {
		case h.inbox <- packet:
			return
		default:
		}
	}
	h.lease.revoke()
}

func (h *mainActivityHost) prepare(ctx context.Context, id snowflake.ID, ageConfirmed bool, target *session.ChannelActivityTarget) error {
	raw, err := h.rest.Do(ctx, http.MethodGet, "/applications/public", url.Values{"application_ids": {id.String()}}, nil)
	var apps []mainActivityApplication
	if err != nil || json.Unmarshal(raw, &apps) != nil || len(apps) != 1 || apps[0].ID != id {
		return errors.New("activity application unavailable")
	}
	h.app = apps[0]
	if h.link.FrameLink != nil && (target == nil || !target.AppChannel || h.testOrigin != "" || h.app.ProjectID == "" || !h.link.valid()) {
		return errors.New("app channel link is unavailable")
	}
	user, ok := h.session.State().Me()
	var eligible bool
	switch {
	case target != nil && target.GuildSource:
		eligible = h.testOrigin == "" && h.link == (MainActivityLink{}) && h.app.eligible(user.NSFWAllowed, ageConfirmed)
	case target != nil && target.VoiceCallID != "":
		eligible = !target.AppChannel && h.testOrigin == "" && h.link == (MainActivityLink{}) &&
			h.app.supportsSurface(voiceChannelSurface, user.NSFWAllowed, ageConfirmed)
	case target != nil && target.AppChannel:
		eligible = h.app.supportsSurface(appChannelSurface, user.NSFWAllowed, ageConfirmed)
	case target != nil:
		eligible = h.app.supported(user.NSFWAllowed, ageConfirmed) && h.app.sharedTarget(*target)
	case h.testOrigin != "":
		eligible = h.app.supported(user.NSFWAllowed, ageConfirmed)
	default:
		eligible = h.app.eligible(user.NSFWAllowed, ageConfirmed)
	}
	if !ok || user.ID != h.account || !eligible || !h.lease.valid() {
		return errors.New("activity is not available for this account on desktop")
	}
	origin, err := h.resolveOrigin(ctx, id)
	if err != nil {
		return err
	}
	if target != nil && !target.Frame() {
		if err := h.join(ctx, *target); err != nil {
			return err
		}
	} else {
		if target != nil {
			if err := h.bindChannelFrame(*target); err != nil {
				return err
			}
		}
		ticket, err := h.frameTicket(ctx)
		if err != nil {
			return err
		}
		h.query.Set("discord_proxy_ticket", ticket)
	}
	if !h.lease.valid() {
		return session.ErrNotLoggedIn
	}
	guest := &url.URL{Scheme: "https", Host: id.String() + ".discordsays.com", Path: "/"}
	if h.location.testURL != "" {
		guest, _ = url.Parse(h.location.testURL)
	}
	query := guest.Query()
	for key := range query {
		if mainActivityQueryKey(key) {
			query.Del(key)
		}
	}
	for key, values := range h.query {
		query[key] = values
	}
	guest.RawQuery = query.Encode()
	view, err := newMainActivityView(ctx, h.lease, origin, guest.String(), h.receive)
	if err != nil {
		return err
	}
	h.view = view
	if !h.lease.attachNative(view.close, nil) {
		return session.ErrNotLoggedIn
	}
	return ctx.Err()
}

func mainActivityQueryKey(key string) bool {
	switch key {
	case "custom_id", "referrer_id", "discord_proxy_ticket", "discord_frame_refresh", "frame_id", "instance_id", "platform", "surface", "discord_shim",
		"channel_id", "guild_id", "location_id", "launch_id", "theme", "ui_density", "message_display_compact", "font_scale",
		"reduced_motion", "high_contrast", "forced_colors", "underline_links", "hide_personal_information":
		return true
	default:
		return false
	}
}

func (h *mainActivityHost) resolveOrigin(ctx context.Context, id snowflake.ID) (string, error) {
	canonical := "https://" + id.String() + ".discordsays.com"
	if h.testOrigin == "" {
		return canonical, nil
	}
	origin, err := url.Parse(h.testOrigin)
	if err != nil || origin.Hostname() == "" || origin.User != nil ||
		origin.Scheme != "https" && !(origin.Scheme == "http" && slices.Contains([]string{"localhost", "127.0.0.1", "::1"}, origin.Hostname())) ||
		strings.ContainsAny(h.testOrigin, "\"'<>\\ \r\n\t") {
		return "", errors.New("invalid activity test origin")
	}
	if h.app.ID != id || len(h.app.Surfaces) == 0 || !h.lease.valid() {
		return "", errors.New("activity test origin is not available")
	}
	if allowed, err := h.rest.ApplicationTestMode(ctx, id); err != nil || !allowed {
		return "", errors.New("activity test mode access denied")
	}
	if !h.lease.valid() || ctx.Err() != nil {
		return "", session.ErrNotLoggedIn
	}
	if origin.Path == "" {
		origin.Path = "/"
	}
	origin.Host = strings.ToLower(origin.Host)
	if origin.Port() == "443" && origin.Scheme == "https" || origin.Port() == "80" && origin.Scheme == "http" {
		origin.Host = origin.Hostname()
		if strings.Contains(origin.Host, ":") {
			origin.Host = "[" + origin.Host + "]"
		}
	}
	h.location.testURL = origin.String()
	h.location.testOrigin = origin.Scheme + "://" + origin.Host
	return h.location.testOrigin, nil
}

func (s *AppService) StartMainActivity(ctx context.Context, account snowflake.ID, sessionID string, id snowflake.ID, preferences MainActivityPreferences, ageConfirmed bool, link MainActivityLink, target *session.ChannelActivityTarget, document string) (string, error) {
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return "", err
	}
	if !mainActivityViewAvailable {
		return "", errors.New("isolated activity frames are unavailable in this runtime")
	}
	lease, err := s.newSDKLease(window, account, sessionID, document)
	if err != nil {
		return "", err
	}
	h := &mainActivityHost{
		lease: lease, account: account, sessionID: sessionID, session: s.c.sess, bus: s.c.opts.Bus, joins: &s.c.activityJoins,
		location: mainActivityLocation{shimV2: preferences.ShimV2},
		frameID:  uuid.New().String(), link: link, testOrigin: preferences.TestModeOrigin, inbox: make(chan string, 32),
		events: make(chan MainActivityEvent), claimed: make(chan struct{}), layoutChanged: make(chan struct{}, 1),
	}
	h.openLink = func(ctx context.Context, destination string) error {
		a := s.c.app.Load()
		if a == nil || paymentSDKDocumentValid(ctx, lease.document) != nil || !lease.valid() || ctx.Err() != nil {
			return context.Canceled
		}
		return openURL(a, destination)
	}
	h.query, err = preferences.query(h.frameID, h.link)
	if err != nil {
		return "", err
	}
	h.rest, _ = h.session.LoginREST()
	if id == 0 || h.rest == nil || !lease.valid() {
		return "", session.ErrNotLoggedIn
	}
	h.ctx, h.cancel = context.WithCancel(s.c.app.Load().Context())
	lease.info.ID, lease.main, lease.cancelStartup = rand.Text(), h, h.cancel
	if !lease.owner.track(lease) {
		h.cancel()
		return "", errors.New("another activity is open or the session has changed")
	}
	timeout := paymentSDKStartupTimeout
	if target != nil && !target.Frame() {
		timeout += 30 * time.Second
	}
	startup, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	stop := context.AfterFunc(h.ctx, cancel)
	defer stop()
	err = paymentSDKDocumentValid(startup, lease.document)
	if err == nil {
		err = h.prepare(startup, id, ageConfirmed, target)
	}
	if err != nil || startup.Err() != nil || !lease.valid() || !lease.owner.add(lease) {
		lease.revoke()
		if err != nil {
			return "", err
		}
		return "", session.ErrNotLoggedIn
	}
	go h.run()
	return lease.info.ID, nil
}

func (s *AppService) guestLease(ctx context.Context, id, document string) (*paymentSDKLease, error) {
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return nil, err
	}
	lease := s.paymentSDK.get(id)
	if lease == nil || lease.window != window || lease.document.id != document || !lease.valid() {
		return nil, session.ErrNotLoggedIn
	}
	return lease, nil
}

func (s *AppService) mainActivity(ctx context.Context, id, document string) (*mainActivityHost, error) {
	lease, err := s.guestLease(ctx, id, document)
	if err != nil {
		return nil, err
	}
	if lease.main == nil {
		return nil, session.ErrNotLoggedIn
	}
	return lease.main, nil
}

func (s *AppService) StopMainActivity(ctx context.Context, id, document string) error {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return err
	}
	h.lease.revoke()
	return nil
}

func (s *AppService) LayoutMainActivity(ctx context.Context, id string, bounds MainActivityBounds, document string) error {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return err
	}
	return h.applyLayout(ctx, bounds)
}

func (s *AppService) NextMainActivityEvent(ctx context.Context, id, document string) (MainActivityEvent, error) {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return MainActivityEvent{}, err
	}
	select {
	case event := <-h.events:
		return event, nil
	case <-h.ctx.Done():
		return MainActivityEvent{}, session.ErrNotLoggedIn
	case <-ctx.Done():
		return MainActivityEvent{}, ctx.Err()
	}
}
