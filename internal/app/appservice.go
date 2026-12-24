package app

import (
	"context"
	"encoding/json"
	"errors"
	"math/rand/v2"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/apprelease"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/retry"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/internal/updates"
	"github.com/Wailscord/app/internal/version"
)

const (
	StageUpdateGate = "update-gate"
	StageLogin      = "login"
	StageConnecting = "connecting"
	StageConnected  = "connected"
)

type BuildInfo struct {
	AppVersion        string `json:"appVersion"`
	HostVersion       string `json:"hostVersion"`
	ReleaseChannel    string `json:"releaseChannel"`
	ElectronVersion   string `json:"electronVersion"`
	ChromeVersion     string `json:"chromeVersion"`
	ClientBuildNumber int    `json:"clientBuildNumber"`
	WebVersionHash    string `json:"webVersionHash"`
	NativeBuildNumber int    `json:"nativeBuildNumber,omitzero"`
	OSVersion         string `json:"osVersion"`
	OSRelease         string `json:"osRelease"`
	Arch              string `json:"arch"`
	AppArch           string `json:"appArch"`
	ExtensionsDir     string `json:"extensionsDir"`
}

type BootInfo struct {
	Stage                string              `json:"stage"`
	Build                BuildInfo           `json:"build"`
	Release              *apprelease.Release `json:"release"`
	Update               *updates.Status     `json:"update"`
	Account              json.RawMessage     `json:"account"`
	DesktopNotifications bool                `json:"desktopNotifications"`
	StreamTools          StreamTools         `json:"streamTools"`
	PaymentSDKDocument   string              `json:"paymentSDKDocument,omitempty"`
}

type LoginResult struct {
	Done            bool                  `json:"done"`
	MFA             *session.MFAChallenge `json:"mfa"`
	Captcha         json.RawMessage       `json:"captcha"`
	Error           string                `json:"error,omitempty"`
	FieldErrors     map[string]string     `json:"fieldErrors,omitempty"`
	Status          string                `json:"status,omitempty"`
	RetryAfter      float64               `json:"retryAfter,omitempty"`
	UserID          string                `json:"userId,omitempty"`
	RequiredActions []string              `json:"requiredActions,omitempty"`
}

type CaptchaSolution struct {
	Key       string `json:"key"`
	RqToken   string `json:"rqtoken"`
	SessionID string `json:"sessionId"`
}

type AppService struct {
	c          *Core
	paymentSDK paymentSDKHosts
	inputs     attachmentInputs
	trayMu     sync.Mutex
	tray       callTray
}

func (c *Core) buildInfo() BuildInfo {
	b := c.sess.Identity().Build()
	h := c.sess.Identity().Host()
	info := BuildInfo{
		AppVersion:        version.Version,
		HostVersion:       b.HostVersion,
		ReleaseChannel:    b.ReleaseChannel,
		ElectronVersion:   b.ElectronVersion,
		ChromeVersion:     b.ChromeVersion,
		ClientBuildNumber: b.ClientBuildNumber,
		WebVersionHash:    b.WebVersionHash,
		OSVersion:         h.OSVersion,
		OSRelease:         h.KernelRelease,
		Arch:              h.Arch,
		AppArch:           h.AppArch,
		ExtensionsDir:     c.opts.ExtensionsDir,
	}
	if b.NativeBuildNumber != nil {
		info.NativeBuildNumber = *b.NativeBuildNumber
	}
	return info
}

func (s *AppService) Boot(ctx context.Context) (BootInfo, error) {
	document, err := preparePaymentSDKBridge(ctx, s)
	if err != nil {
		return BootInfo{}, err
	}
	info, err := s.advance(ctx, time.Time{})
	if err != nil {
		return info, err
	}
	if document != nil {
		if _, err := s.paymentMainWindow(ctx); err != nil {
			return BootInfo{}, err
		}
		if err := paymentSDKDocumentValid(ctx, document); err != nil {
			return BootInfo{}, err
		}
		info.PaymentSDKDocument = document.id
	}
	return info, nil
}

func (s *AppService) AcknowledgeUpdate(ctx context.Context, releaseSince time.Time, ignore bool) (BootInfo, error) {
	if ignore {
		if err := s.c.ignoreRelease(releaseSince); err != nil {
			return BootInfo{}, err
		}
	}
	return s.advance(ctx, releaseSince)
}

func (s *AppService) CheckUpdates(ctx context.Context) updates.Status {
	return s.c.checkUpdates(ctx)
}

func (s *AppService) advance(ctx context.Context, accept time.Time) (BootInfo, error) {
	c := s.c
	select {
	case <-c.initialUpdate:
	case <-ctx.Done():
		return BootInfo{}, ctx.Err()
	}
	c.extensions.Wait()

	c.bootMu.Lock()
	defer c.bootMu.Unlock()

	c.mu.Lock()
	status := c.update
	var remove string
	if !accept.IsZero() && accept.Equal(status.ReleaseSince) {
		c.loginAllowed = true
		remove, c.alerts.noticeID = c.alerts.noticeID, ""
	}
	gated := !c.loginAllowed
	tools, release := c.streamTools, c.release
	c.mu.Unlock()
	if remove != "" {
		c.removeReleaseNotice(remove)
	}
	if release != nil {
		go c.revealHiddenStart()
	}
	info := BootInfo{Build: c.buildInfo(), Release: release, Update: status, DesktopNotifications: c.desktop.notes != nil, StreamTools: tools}

	if gated {
		if status.Level != updates.LevelNone && !c.sess.LoggedIn() {
			go c.revealHiddenStart()
		}
		info.Stage = StageUpdateGate
		return info, nil
	}
	if me, ok := c.sess.State().Me(); ok {
		info.Account = raw(me)
	}
	switch {
	case c.sess.Connected():
		info.Stage = StageConnected
	case c.sess.LoggedIn():
		info.Stage = StageConnecting
	default:
		login, err := c.sess.StoredLogin()
		c.mu.Lock()
		defer c.mu.Unlock()
		info.Update = c.update
		info.StreamTools = c.streamTools
		if !c.loginAllowed {
			info.Stage = StageUpdateGate
			return info, nil
		}
		if err != nil {
			return info, err
		}
		if err := ctx.Err(); err != nil {
			return info, err
		}
		if login == nil {
			info.Stage = StageLogin
			go c.revealHiddenStart()
			go c.loadLoggedOut()
			return info, nil
		}
		if err := c.sess.Start(*login, true); err != nil {
			return info, err
		}
		c.invalidateLoginsLocked()
		info.Stage = StageConnecting
	}
	return info, nil
}

func (c *Core) loadLoggedOut() {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := c.sess.LoadLoggedOut(ctx); err != nil {
		c.log.Warn("load logged-out experiments", "err", err)
	}
}

func raw(v interface{ MarshalJSON() ([]byte, error) }) json.RawMessage {
	b, err := v.MarshalJSON()
	if err != nil {
		return nil
	}
	return b
}

var errUpdateGate = errors.New("review the Discord update before signing in")

func (c *Core) invalidateLoginsLocked() {
	c.loginEpoch++
	c.addPrompt, c.addAccount, c.challenge, c.suspended = "", "", nil, ""
	c.stopRemoteAuthLocked()
}

func (c *Core) stopRemoteAuthLocked() {
	if c.remoteCancel != nil {
		c.remoteCancel()
		c.remoteCancel = nil
		c.remotePanel = ""
	}
}

func (s *AppService) LoginWithToken(ctx context.Context, token, prompt string) (LoginResult, error) {
	attempt, err := s.c.beginLogin(prompt, "")
	if err != nil {
		return LoginResult{}, err
	}
	if token == "" {
		return LoginResult{Error: "Token is required."}, nil
	}
	if strings.ContainsFunc(token, func(r rune) bool { return r <= ' ' || r > '~' }) {
		return LoginResult{Error: "This isn't a Discord token."}, nil
	}
	result, err := s.c.finishLogin(ctx, attempt, session.LoginResult{Token: token})
	if errors.Is(err, session.ErrLoginRefused) {
		return LoginResult{Error: "Discord didn't accept this token."}, nil
	}
	return result, err
}

func (c *CaptchaSolution) headers() *rest.Captcha {
	if c == nil {
		return nil
	}
	return &rest.Captcha{Key: c.Key, RqToken: c.RqToken, SessionID: c.SessionID}
}

func (s *AppService) Login(ctx context.Context, login, password string, captcha *CaptchaSolution, prompt string, undelete bool) (LoginResult, error) {
	attempt, err := s.c.beginLogin(prompt, "")
	if err != nil {
		return LoginResult{}, err
	}
	r, err := s.c.sess.Login(ctx, login, password, undelete, captcha.headers())
	if err != nil {
		return LoginResult{}, err
	}
	return s.c.finishLogin(ctx, attempt, r)
}

func (s *AppService) CancelMFA(ticket, prompt string) {
	c := s.c
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.addPrompt == prompt && c.challenge != nil && c.challenge.Ticket == ticket {
		c.challenge = nil
	}
}

func (s *AppService) SubmitMFA(ctx context.Context, ticket, method, code, prompt string, captcha *CaptchaSolution) (LoginResult, error) {
	attempt, err := s.c.beginLogin(prompt, ticket)
	if err != nil {
		return LoginResult{}, err
	}
	if attempt.challenge == nil || !slices.Contains(attempt.challenge.Methods, method) {
		return LoginResult{}, errChallengeExpired
	}
	r, err := s.c.sess.SubmitMFA(ctx, *attempt.challenge, method, code, captcha.headers())
	if err != nil {
		return LoginResult{}, err
	}
	return s.c.finishLogin(ctx, attempt, r)
}

func (s *AppService) SendMFASMS(ctx context.Context, ticket, prompt string, captcha *CaptchaSolution) (session.SMSDelivery, error) {
	attempt, err := s.c.beginLogin(prompt, ticket)
	if err != nil {
		return session.SMSDelivery{}, err
	}
	if attempt.challenge == nil || !slices.Contains(attempt.challenge.Methods, rest.MFASMS) {
		return session.SMSDelivery{}, errChallengeExpired
	}
	result, err := s.c.sess.SendMFASMS(ctx, ticket, captcha.headers())
	s.c.mu.Lock()
	defer s.c.mu.Unlock()
	if !s.c.validLoginLocked(ctx, attempt) {
		return session.SMSDelivery{}, context.Canceled
	}
	return result, err
}

func (s *AppService) StartRemoteAuth(prompt, panel string) error {
	c := s.c
	c.mu.Lock()
	defer c.mu.Unlock()
	attempt, err := c.loginLocked(prompt, "")
	if err != nil {
		return err
	}
	if panel == "" || c.challenge != nil {
		return context.Canceled
	}
	c.stopRemoteAuthLocked()
	ctx, cancel := context.WithCancel(context.Background())
	c.remotePanel, c.remoteCancel = panel, cancel
	run := func(publish func(session.RemoteAuthEvent)) error {
		return c.sess.RunRemoteAuth(ctx, publish, func(token string) error {
			_, err := c.finishLogin(ctx, attempt, session.LoginResult{Token: token})
			return err
		})
	}
	go watchRemoteAuth(ctx, run, func(event session.RemoteAuthEvent) {
		event.Prompt, event.Panel = prompt, panel
		c.emit(EventRemoteAuth, event)
	}, rand.Float64)
	return nil
}

func watchRemoteAuth(ctx context.Context, run func(func(session.RemoteAuthEvent)) error, publish func(session.RemoteAuthEvent), random func() float64) {
	delay := retry.NewBackoff(1500*time.Millisecond, 30*time.Second, random)
	report := func(event session.RemoteAuthEvent) {
		if ctx.Err() != nil {
			return
		}
		if event.Stage == "qr" {
			delay.Succeed()
		}
		publish(event)
	}
	for ctx.Err() == nil {
		if err := run(report); err == nil {
			continue
		}
		if ctx.Err() != nil {
			return
		}
		report(session.RemoteAuthEvent{Stage: "error"})
		select {
		case <-ctx.Done():
			return
		case <-time.After(delay.Fail()):
		}
	}
}

func (s *AppService) CancelRemoteAuth(prompt, panel string) {
	s.c.mu.Lock()
	defer s.c.mu.Unlock()
	if s.c.addPrompt == prompt && s.c.remotePanel == panel {
		s.c.stopRemoteAuthLocked()
	}
}

func (s *AppService) Logout(ctx context.Context, current string) error {
	if current == "" {
		return session.ErrNotLoggedIn
	}
	return s.RemoveAccount(ctx, current, current)
}

func (s *AppService) Snapshot() (json.RawMessage, error) {
	st := s.c.sess.State()
	snap, err := st.Snapshot()
	if err != nil {
		return nil, err
	}
	data, err := s.c.withAccountSettings(snap)
	if st != s.c.sess.State() {
		return nil, session.ErrNotLoggedIn
	}
	return data, err
}

func orEmpty(b json.RawMessage) json.RawMessage {
	if len(b) == 0 {
		return json.RawMessage("{}")
	}
	return b
}

func (s *AppService) SetLocation(path string) {
	s.c.sess.Identity().SetLocation(path)
	s.c.sess.OnRouteView(path)
}

func (s *AppService) RecordActivity() {
	s.c.sess.RecordActivity()
}

func (s *AppService) SetFocused(focused bool) {
	s.c.updateCallAttention(func(a *callAttention) { a.focused = focused })
	s.c.sess.SetFocused(focused)
	if focused {
		s.c.flash(false)
	}
}

var errNoApp = errors.New("app is not running")

func (s *AppService) Quit() error {
	a := s.c.app.Load()
	if a == nil {
		return errNoApp
	}
	return quit(a)
}

func (s *AppService) SetViewport(width, height int) {
	s.c.sess.SetViewport(width, height)
}
