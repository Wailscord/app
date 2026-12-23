package session

import (
	"cmp"
	"context"
	"crypto/ecdsa"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
	"sync"
	"sync/atomic"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/identity"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/games"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	TopicDispatchPrefix    = "discord.dispatch."
	TopicConnection        = "discord.connection"
	TopicCredentialChanged = "discord.credential_changed"
	TopicDesktopIdle       = "desktop.idle"
)

var ErrNotLoggedIn = errors.New("not logged in")

type ConnectionEvent struct {
	State     string `json:"state"`
	Error     string `json:"error,omitempty"`
	Fatal     bool   `json:"fatal,omitempty"`
	Switching bool   `json:"switching,omitempty"`
}

type Options struct {
	DataDir string
	Bus     *bus.Bus
	Logger  *slog.Logger
	Secrets storage.Secrets
}

type Session struct {
	opts Options
	log  *slog.Logger
	bus  *bus.Bus
	id   *identity.Identity
	http *httpx.Client
	rest *rest.Client
	file *storage.File

	voiceMu       sync.Mutex
	call          *voiceCall
	voiceKeys     map[snowflake.ID]*ecdsa.PrivateKey
	voicePriority bool
	oauth         oauthWatches

	clipMu sync.Mutex

	accountsMu              sync.Mutex
	prepareMu               sync.Mutex
	installationExperiments json.RawMessage

	mu                  sync.Mutex
	st                  *state.State
	stored              bool
	opening             bool
	conn                *gateway.Conn
	cancel              context.CancelFunc
	done                <-chan struct{}
	token               string
	savedToken          string
	pushToken           string
	userID              string
	loginGeneration     uint64
	premiumClips        context.Context
	cancelClips         context.CancelFunc
	delegation          delegationWindow
	completedRemoval    *accountRemovalConfirmation
	providerLinks       map[string]*providerLink
	spotify             *spotifyLink
	spotifyChanged      func()
	streamRequests      map[snowflake.ID]*streamRequest
	inventoryChanged    func()
	factsChanged        func()
	runCtx              context.Context
	startupOnce         *sync.Once
	games               *games.Library
	automaticGames      bool
	gamesErr            error
	activity            desktopActivity
	options             ClientOptions
	extensionActivities map[string]json.RawMessage
	embeddedActivities  embeddedActivityState
	productFile         *productFile

	settingsWriter chan struct{}
	consentMu      sync.Mutex
	consentRev     uint64
	usageOptOut    bool
	analyticsToken string
	stopTracking   context.CancelFunc
	trackUsage     func(event string, p props)

	identifyInstallation string
	resuming             bool

	ready   atomic.Bool
	focused atomic.Bool
}

type persisted struct {
	QoSTokens       map[string]string                        `json:"qosTokens"`
	LibraryBranches map[string]map[snowflake.ID]snowflake.ID `json:"libraryBranches,omitempty"`
}

func New(o Options) (*Session, error) {
	if o.Bus == nil {
		o.Bus = &bus.Bus{}
	}
	log := cmp.Or(o.Logger, slog.Default()).With("component", "session")
	id, err := identity.New(identity.Pinned, identity.Options{StatePath: filepath.Join(o.DataDir, "identity.json")})
	if err != nil {
		return nil, fmt.Errorf("identity: %w", err)
	}
	hc, err := httpx.New(id, httpx.Options{DataDir: o.DataDir})
	if err != nil {
		return nil, fmt.Errorf("http client: %w", err)
	}
	rc := rest.New(hc)
	rc.SetBus(o.Bus)
	s := &Session{
		opts: o,
		log:  log,
		bus:  o.Bus,
		id:   id,
		http: hc,
		rest: rc,
		file: storage.NewFile(filepath.Join(o.DataDir, "session.json")),
		st:   state.New(),
	}
	s.focused.Store(true)
	return s, nil
}

func (s *Session) Identity() *identity.Identity { return s.id }

func (s *Session) HTTP() *httpx.Client { return s.http }

func (s *Session) REST() *rest.Client { return s.rest }

func (s *Session) State() *state.State {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.st
}

func (s *Session) dispatchState(event string) *state.State {
	s.mu.Lock()
	defer s.mu.Unlock()
	if event == "READY" || event == "AUTH_SESSION_CHANGE" {
		s.retireAuthorizationsLocked()
	}
	return s.st
}

func (s *Session) retireAuthorizationsLocked() {
	s.loginGeneration++
	s.providerLinks = nil
	for _, request := range s.streamRequests {
		if request.cancel != nil {
			request.cancel()
		}
	}
	s.retireClipsLocked()
	s.embeddedActivities.cancelAppChannels()
}

func (s *Session) GameLibrary(account snowflake.ID) (*games.Library, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if account == 0 || s.conn == nil || !s.ready.Load() || account.String() != s.userID {
		return nil, ErrNotLoggedIn
	}
	if s.gamesErr != nil {
		return nil, s.gamesErr
	}
	if s.games == nil || s.runCtx.Err() != nil {
		return nil, ErrNotLoggedIn
	}
	return s.games, nil
}

func (s *Session) SetAutomaticGames(on bool) {
	s.mu.Lock()
	s.automaticGames = on
	library := s.games
	s.mu.Unlock()
	if library != nil {
		library.SetAutomatic(on)
	}
}

func (s *Session) Conn() *gateway.Conn {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.conn
}

func (s *Session) Connected() bool { return s.ready.Load() }

func (s *Session) LoggedIn() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.conn != nil
}

func (s *Session) identifyProperties(fast bool) json.RawMessage {
	var props json.RawMessage
	if fast {
		props, s.identifyInstallation = s.id.IdentifyProperties()
	} else {
		props, s.identifyInstallation = s.id.GatewayIdentifyProperties()
	}
	return props
}

func (s *Session) Start(login LoginChoice, coldStart bool) error {
	token := login.Token
	if token == "" {
		return errors.New("empty token")
	}
	s.Stop()

	s.id.SetLocale(s.id.SystemLocale())
	s.id.SetAuthToken(token)
	s.http.SetToken(token)
	if err := s.id.SetFingerprint(""); err != nil {
		s.log.Warn("clear fingerprint", "err", err)
	}

	var p persisted
	if err := s.file.Load(&p); err != nil {
		s.log.Warn("load session state", "err", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	invalidReady := false
	opts := gateway.Options{
		Token:          token,
		Mobile:         s.id.Mobile(),
		PropertiesFunc: func() json.RawMessage { return s.identifyProperties(false) },
		Dial: func(ctx context.Context, url string) (gateway.Socket, error) {
			return s.http.DialWebSocket(ctx, url)
		},
		Logger:  s.log.With("component", "gateway"),
		OnState: s.onState,
		OnDispatch: func(d gateway.Dispatch) {
			if ctx.Err() != nil || d.Type == "READY" && !s.claimLogin(ctx) {
				return
			}
			if !s.onDispatch(d) && d.Type == "READY" {
				invalidReady = true
				cancel()
			}
		},
	}
	if coldStart {
		opts.FastConnectProperties = s.identifyProperties(true)
	}
	uid := login.account.ID
	if uid == "" {
		uid = userIDFromToken(token)
	}
	if uid != "" {
		opts.QoSToken = p.QoSTokens[uid]
	}
	conn := gateway.New(opts)
	st := state.NewForAccount(uid)
	done := make(chan struct{})

	s.mu.Lock()
	s.st, s.conn, s.cancel, s.done, s.token, s.savedToken = st, conn, cancel, done, token, token
	s.userID, s.stored, s.opening = uid, login.stored, true
	s.runCtx, s.startupOnce = ctx, &sync.Once{}
	s.activity.begin()
	s.games, s.gamesErr = nil, nil
	s.settingsWriter = make(chan struct{}, 1)
	s.analyticsToken, s.stopTracking, s.trackUsage, s.usageOptOut = "", nil, nil, false
	s.mu.Unlock()
	conn.SetActivity(s.qos())

	go func() {
		defer close(done)
		err := conn.Run(ctx)
		if invalidReady || s.claimLogin(ctx) {
			s.gatewayStopped(err, invalidReady)
		}
	}()
	return nil
}

func (s *Session) claimLogin(ctx context.Context) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if ctx.Err() != nil {
		return false
	}
	s.opening = false
	return true
}

func (s *Session) InterruptLogin() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.opening {
		return
	}
	s.cancel()
	s.clearLoginLocked()
}

func (s *Session) gatewayStopped(err error, invalidReady bool) {
	s.ready.Store(false)
	s.mu.Lock()
	s.delegation.stop()
	s.embeddedActivities.cancelAppChannels()
	s.mu.Unlock()
	s.resetVoice()
	if errors.Is(err, gateway.ErrAuthenticationFailed) {
		s.mu.Lock()
		id, token, stored := s.userID, s.token, s.stored
		s.mu.Unlock()
		if stored {
			if err := s.expireLogin(id, id, token); err != nil {
				s.log.Warn("remove expired login", "err", err)
			}
		}
	}
	switch {
	case invalidReady:
		s.endSession()
		s.bus.Publish(TopicConnection, ConnectionEvent{State: "logged-out", Error: "Wailscord couldn't load your Discord account.", Fatal: true})
	case errors.Is(err, gateway.ErrAuthenticationFailed):
		s.log.Warn("gateway rejected the token")
		s.endSession()
		s.bus.Publish(TopicConnection, ConnectionEvent{State: "logged-out", Error: "Your session has expired. Please log in again.", Fatal: true})
	case err != nil && !errors.Is(err, context.Canceled):
		s.log.Error("gateway stopped", "err", err)
		s.bus.Publish(TopicConnection, ConnectionEvent{State: "disconnected", Error: err.Error(), Fatal: true})
	}
}

func (s *Session) Stop() {
	s.mu.Lock()
	cancel, done := s.cancel, s.done
	s.retireClipsLocked()
	s.embeddedActivities.cancelAppChannels()
	s.conn, s.opening = nil, false
	s.ready.Store(false)
	s.delegation.stop()
	s.activity.end()
	s.mu.Unlock()
	s.resetVoice()
	if cancel != nil {
		cancel()
		<-done
	}
}

func (s *Session) endSession() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cancel != nil {
		s.cancel()
	}
	s.cancel, s.done = nil, nil
	s.clearLoginLocked()
}

func (s *Session) clearLoginLocked() {
	s.retireClipsLocked()
	s.conn, s.token, s.savedToken, s.userID = nil, "", "", ""
	s.completedRemoval = nil
	s.providerLinks = nil
	s.streamRequests = nil
	s.stored, s.opening = false, false
	s.ready.Store(false)
	s.delegation.stop()
	s.activity.end()
	s.clearEmbeddedActivitiesLocked()
	s.analyticsToken, s.stopTracking, s.trackUsage = "", nil, nil
	s.games, s.gamesErr = nil, nil
	s.st = state.New()
	s.id.SetAuthToken("")
	s.id.SetLocale(s.id.SystemLocale())
	s.id.SetLocation("/channels/@me")
	s.http.SetToken("")
}

func (s *Session) Focused() bool { return s.focused.Load() }

func (s *Session) SetFocused(focused bool) {
	if wasFocused := s.focused.Swap(focused); focused && !wasFocused {
		s.RecordActivity()
	}
	s.id.SetAppFocused(focused)
	if c := s.Conn(); c != nil {
		c.SetActivity(s.qos())
	}
}

func (s *Session) qos() gateway.QoS {
	if s.focused.Load() {
		return gateway.QoS{Active: true, Reasons: []string{"foregrounded"}}
	}
	return gateway.QoS{Active: false, Reasons: []string{}}
}

func (s *Session) onState(c gateway.StateChange) {
	ev := ConnectionEvent{State: stateName(c.State)}
	s.resuming = c.State == gateway.StateResuming
	switch c.State {
	case gateway.StateResumed:
		s.ready.Store(true)
		s.refreshDelegation()
	default:
		if s.ready.Swap(false) {
			s.mu.Lock()
			s.delegation.stop()
			s.retireAuthorizationsLocked()
			s.mu.Unlock()
		}
		if c.State == gateway.StateReady {
			return
		}
	}
	if c.State == gateway.StateDisconnected {
		s.resetVoice()
		s.State().ClearCalls()
	}
	if c.Err != nil {
		ev.Error = c.Err.Error()
	}
	s.bus.Publish(TopicConnection, ev)
}

func stateName(st gateway.State) string {
	switch st {
	case gateway.StateConnecting:
		return "connecting"
	case gateway.StateIdentifying:
		return "identifying"
	case gateway.StateResuming:
		return "resuming"
	case gateway.StateReady:
		return "ready"
	case gateway.StateResumed:
		return "resumed"
	default:
		return "disconnected"
	}
}
