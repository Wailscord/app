package app

import (
	"context"
	"crypto/rand"
	"errors"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/paymentsdk"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/sdk/snowflake"
)

type PaymentSDKHost struct {
	ID     string `json:"id"`
	URL    string `json:"url"`
	Origin string `json:"origin"`
}

type paymentSDKOriginResult struct {
	origin             string
	documentOrigin     string
	documentGeneration uint64
	unsupported        bool
	err                error
}

type paymentSDKCompilation struct {
	once sync.Once
	done chan struct{}
	err  error
}

func (c *paymentSDKCompilation) wait(ctx context.Context, start func(func(error))) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	c.once.Do(func() {
		c.done = make(chan struct{})
		start(func(err error) {
			c.err = err
			close(c.done)
		})
	})
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-c.done:
		if err := ctx.Err(); err != nil {
			return err
		}
		return c.err
	}
}

const paymentSDKStartupTimeout = 20 * time.Second

type paymentSDKDocument struct {
	id          string
	window      application.Window
	parent      paymentSDKOriginResult
	owner       *paymentSDKHosts
	lifetime    context.Context
	cancel      context.CancelFunc
	revoked     atomic.Bool
	mu          sync.Mutex
	closeNative func()
}

func (h *paymentSDKHosts) openDocument(window application.Window, parent paymentSDKOriginResult) (*paymentSDKDocument, error) {
	if existing := h.existingDocument(window, parent); existing != nil {
		return existing, nil
	}
	document := newPaymentSDKDocument(h, window, parent)
	bound, ok := h.bindDocument(document)
	if !ok {
		document.revoke()
		return nil, errors.New("payment SDK main document is no longer available")
	}
	return bound, nil
}

func newPaymentSDKDocument(owner *paymentSDKHosts, window application.Window, parent paymentSDKOriginResult) *paymentSDKDocument {
	lifetime, cancel := context.WithCancel(context.Background())
	return &paymentSDKDocument{id: rand.Text(), window: window, parent: parent, owner: owner, lifetime: lifetime, cancel: cancel}
}

func (d *paymentSDKDocument) attachNative(closeNative func()) {
	d.mu.Lock()
	if d.revoked.Load() {
		d.mu.Unlock()
		closeNative()
		return
	}
	d.closeNative = closeNative
	d.mu.Unlock()
}

func (d *paymentSDKDocument) revoke() {
	if d.revoked.Swap(true) {
		return
	}
	d.cancel()
	d.owner.forgetDocument(d)
	d.mu.Lock()
	closeNative := d.closeNative
	d.closeNative = nil
	d.mu.Unlock()
	if closeNative != nil {
		closeNative()
	}
}

type paymentSDKHosts struct {
	once         sync.Once
	mu           sync.Mutex
	generation   uint64
	closed       bool
	document     *paymentSDKDocument
	pending      map[*paymentSDKLease]struct{}
	leases       map[string]*paymentSDKLease
	mainActivity *paymentSDKLease
	frameBuilds  map[snowflake.ID]activityFrameBuild
	videoEmbed   *paymentSDKLease
}

func (h *paymentSDKHosts) bindDocument(document *paymentSDKDocument) (*paymentSDKDocument, bool) {
	h.mu.Lock()
	if h.closed || document.revoked.Load() {
		h.mu.Unlock()
		return nil, false
	}
	old := h.document
	if old != nil && !old.revoked.Load() && old.window == document.window &&
		old.parent.documentGeneration == document.parent.documentGeneration {
		h.mu.Unlock()
		document.revoke()
		return old, true
	}
	h.document = document
	h.generation++
	leases := h.invalidateLeasesLocked()
	h.mu.Unlock()
	if old != nil {
		old.revoke()
	}
	closePaymentSDKLeases(leases)
	return document, true
}

func (h *paymentSDKHosts) forgetDocument(document *paymentSDKDocument) {
	h.mu.Lock()
	if h.document != document {
		h.mu.Unlock()
		return
	}
	h.document = nil
	h.generation++
	leases := h.invalidateLeasesLocked()
	h.mu.Unlock()
	closePaymentSDKLeases(leases)
}

func (h *paymentSDKHosts) existingDocument(window application.Window, parent paymentSDKOriginResult) *paymentSDKDocument {
	h.mu.Lock()
	defer h.mu.Unlock()
	document := h.document
	if h.closed || document == nil || document.revoked.Load() || document.window != window ||
		document.parent.documentGeneration != parent.documentGeneration {
		return nil
	}
	return document
}

func (h *paymentSDKHosts) authorizeDocument(window application.Window, id string) (*paymentSDKDocument, uint64, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	document := h.document
	if h.closed || document == nil || document.revoked.Load() || document.window != window || id == "" || document.id != id {
		return nil, 0, false
	}
	return document, h.generation, true
}

func (h *paymentSDKHosts) current(lease *paymentSDKLease) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return !h.closed && h.generation == lease.generation && h.document == lease.document &&
		(lease.document == nil || !lease.document.revoked.Load())
}

func (h *paymentSDKHosts) track(lease *paymentSDKLease) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed || h.generation != lease.generation || h.document != lease.document || lease.revoked.Load() ||
		(lease.document != nil && lease.document.revoked.Load()) {
		return false
	}
	if lease.main != nil {
		if h.mainActivity != nil {
			return false
		}
		h.mainActivity = lease
	}
	if lease.videoEmbed != nil {
		if old := h.videoEmbed; old != nil {
			old.markRevoked()
			go old.revoke()
		}
		h.videoEmbed = lease
	}
	if h.pending == nil {
		h.pending = make(map[*paymentSDKLease]struct{})
	}
	h.pending[lease] = struct{}{}
	return true
}

type paymentSDKLease struct {
	info                 PaymentSDKHost
	sdk                  string
	window               application.Window
	parentOrigin         string
	parentDocumentOrigin string
	documentGeneration   uint64
	generation           uint64
	guard                func() bool
	owner                *paymentSDKHosts
	document             *paymentSDKDocument
	cancelStartup        context.CancelFunc
	main                 *mainActivityHost
	videoEmbed           *videoEmbedHost
	revoked              atomic.Bool
	mu                   sync.Mutex
	host                 *paymentsdk.Host
	closeNative          func() <-chan struct{}
	configureNative      func() error
}

func (s *AppService) paymentMainWindow(ctx context.Context) (application.Window, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	a := s.c.app.Load()
	if a == nil || a.Context().Err() != nil {
		return nil, errNoApp
	}
	window, exists := a.Window.GetByName(MainWindow)
	caller, calledFromWindow := ctx.Value(application.WindowKey).(application.Window)
	if !exists || !calledFromWindow || window != caller {
		return nil, errors.New("payment SDK requires the main web view")
	}
	return window, nil
}

func (s *AppService) watchPaymentSDKHosts() {
	s.paymentSDK.once.Do(func() {
		unsubscribe := s.c.opts.Bus.Subscribe(session.TopicConnection, func(event bus.Event) {
			connection, ok := event.Payload.(session.ConnectionEvent)
			if ok && connection.State != "resumed" {
				s.paymentSDK.invalidate(false)
			}
		})
		context.AfterFunc(s.c.app.Load().Context(), func() {
			unsubscribe()
			s.paymentSDK.invalidate(true)
		})
	})
}

func (h *paymentSDKHosts) epoch() (uint64, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.generation, !h.closed
}

func (h *paymentSDKHosts) add(lease *paymentSDKLease) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed || h.generation != lease.generation || h.document != lease.document || lease.revoked.Load() ||
		(lease.document != nil && lease.document.revoked.Load()) {
		return false
	}
	if h.leases == nil {
		h.leases = make(map[string]*paymentSDKLease)
	}
	delete(h.pending, lease)
	h.leases[lease.info.ID] = lease
	return true
}

func (h *paymentSDKHosts) get(id string) *paymentSDKLease {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.leases[id]
}

func (h *paymentSDKHosts) forget(lease *paymentSDKLease) {
	lease.mu.Lock()
	id := lease.info.ID
	lease.mu.Unlock()
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.pending, lease)
	if h.mainActivity == lease {
		h.mainActivity = nil
	}
	if h.videoEmbed == lease {
		h.videoEmbed = nil
	}
	if h.leases[id] == lease {
		delete(h.leases, id)
	}
}

type paymentSDKRevocations struct {
	pending map[*paymentSDKLease]struct{}
	active  map[string]*paymentSDKLease
}

func (h *paymentSDKHosts) invalidateLeasesLocked() paymentSDKRevocations {
	leases := paymentSDKRevocations{pending: h.pending, active: h.leases}
	h.pending, h.leases, h.mainActivity, h.videoEmbed = nil, nil, nil, nil
	h.frameBuilds = nil
	for lease := range leases.pending {
		lease.markRevoked()
	}
	for _, lease := range leases.active {
		lease.markRevoked()
	}
	return leases
}

func closePaymentSDKLeases(leases paymentSDKRevocations) {
	for lease := range leases.pending {
		go lease.closeResources()
	}
	for _, lease := range leases.active {
		go lease.closeResources()
	}
}

func (h *paymentSDKHosts) invalidate(shutdown bool) {
	h.mu.Lock()
	h.generation++
	h.closed = h.closed || shutdown
	leases := h.invalidateLeasesLocked()
	var document *paymentSDKDocument
	if shutdown {
		document, h.document = h.document, nil
	}
	h.mu.Unlock()
	if document != nil {
		document.revoke()
	}
	closePaymentSDKLeases(leases)
}

func (l *paymentSDKLease) markRevoked() {
	l.revoked.Store(true)
	if l.cancelStartup != nil {
		l.cancelStartup()
	}
}

func (l *paymentSDKLease) valid() bool {
	if l.revoked.Load() {
		return false
	}
	if !l.owner.current(l) || !l.guard() {
		l.markRevoked()
		l.owner.forget(l)
		go l.closeResources()
		return false
	}
	return !l.revoked.Load()
}

func (l *paymentSDKLease) closeResources() {
	l.mu.Lock()
	host, closeNative := l.host, l.closeNative
	l.host, l.closeNative, l.configureNative = nil, nil, nil
	l.mu.Unlock()
	if host != nil {
		host.Revoke()
	}
	if closeNative == nil {
		if host != nil {
			_ = host.Close()
		}
		return
	}
	done := closeNative()
	if host != nil {
		go func() { <-done; _ = host.Close() }()
	}
}

func (l *paymentSDKLease) revoke() {
	l.markRevoked()
	l.owner.forget(l)
	l.closeResources()
}

func (l *paymentSDKLease) attachHost(host *paymentsdk.Host) bool {
	l.mu.Lock()
	if l.revoked.Load() {
		l.mu.Unlock()
		_ = host.Close()
		return false
	}
	l.host = host
	l.info = PaymentSDKHost{ID: host.ID, URL: host.URL, Origin: host.Origin}
	l.mu.Unlock()
	return true
}

func (l *paymentSDKLease) attachNative(closeNative func() <-chan struct{}, configure func() error) bool {
	l.mu.Lock()
	if l.revoked.Load() {
		l.mu.Unlock()
		closeNative()
		return false
	}
	l.closeNative, l.configureNative = closeNative, configure
	l.mu.Unlock()
	return true
}

type paymentSDKStartup struct {
	prepare   func(context.Context, *paymentSDKLease) error
	install   func(context.Context, *paymentSDKLease) error
	challenge bool
}

func (p paymentSDKStartup) start(ctx context.Context, lease *paymentSDKLease) (info PaymentSDKHost, err error) {
	ctx, cancel := context.WithTimeout(ctx, paymentSDKStartupTimeout)
	lease.cancelStartup = cancel
	stopRevoke := context.AfterFunc(ctx, lease.revoke)
	defer func() {
		stopRevoke()
		cancel()
		if err != nil {
			lease.revoke()
		}
	}()
	check := func() error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if !lease.valid() {
			return session.ErrNotLoggedIn
		}
		return nil
	}
	if !lease.owner.track(lease) {
		return PaymentSDKHost{}, session.ErrNotLoggedIn
	}
	if err := check(); err != nil {
		return PaymentSDKHost{}, err
	}
	if err := p.prepare(ctx, lease); err != nil {
		return PaymentSDKHost{}, err
	}
	if err := check(); err != nil {
		return PaymentSDKHost{}, err
	}
	start := paymentsdk.Start
	if p.challenge {
		start = paymentsdk.StartChallenge
	}
	host, err := start(lease.sdk, lease.parentOrigin, lease.parentDocumentOrigin, lease.valid)
	if err != nil {
		return PaymentSDKHost{}, err
	}
	if !lease.attachHost(host) || !lease.owner.add(lease) {
		return PaymentSDKHost{}, session.ErrNotLoggedIn
	}
	if err := p.install(ctx, lease); err != nil {
		return PaymentSDKHost{}, err
	}
	if err := check(); err != nil {
		return PaymentSDKHost{}, err
	}
	stopRevoke()
	if err := check(); err != nil {
		return PaymentSDKHost{}, err
	}
	return lease.info, nil
}

func (s *AppService) StartPaymentSDKHost(ctx context.Context, account snowflake.ID, sessionID, sdk, document string) (PaymentSDKHost, error) {
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return PaymentSDKHost{}, err
	}
	if !paymentsdk.ValidSDK(sdk) {
		return PaymentSDKHost{}, errors.New("unsupported payment SDK")
	}
	lease, err := s.newSDKLease(window, account, sessionID, document)
	if err != nil {
		return PaymentSDKHost{}, err
	}
	lease.sdk = sdk
	return (paymentSDKStartup{prepare: preparePaymentSDKHost, install: installPaymentSDKHost}).start(ctx, lease)
}

func (s *AppService) StartCaptchaHost(ctx context.Context, provider, account, sessionID, prompt, ticket, document string) (PaymentSDKHost, error) {
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return PaymentSDKHost{}, err
	}
	var lease *paymentSDKLease
	if account != "" || sessionID != "" {
		id, parseErr := snowflake.Parse(account)
		if parseErr != nil || id == 0 || sessionID == "" || prompt != "" || ticket != "" {
			return PaymentSDKHost{}, session.ErrNotLoggedIn
		}
		lease, err = s.newSDKLease(window, id, sessionID, document)
	} else {
		guard, loginErr := s.c.loginCaptchaGuard(prompt, ticket)
		if loginErr != nil {
			return PaymentSDKHost{}, loginErr
		}
		lease, err = s.newDocumentLease(window, document, guard)
	}
	if err != nil {
		return PaymentSDKHost{}, err
	}
	lease.sdk = provider
	return (paymentSDKStartup{prepare: preparePaymentSDKHost, install: installPaymentSDKHost, challenge: true}).start(ctx, lease)
}

func (c *Core) loginCaptchaGuard(prompt, ticket string) (func() bool, error) {
	attempt, err := c.beginLogin(prompt, ticket)
	if err != nil {
		return nil, err
	}
	return func() bool {
		c.mu.Lock()
		defer c.mu.Unlock()
		return c.challenge == attempt.challenge && c.validLoginLocked(context.Background(), attempt)
	}, nil
}

func (s *AppService) newSDKLease(window application.Window, account snowflake.ID, sessionID, document string) (*paymentSDKLease, error) {
	conn := s.c.sess.Conn()
	return s.newDocumentLease(window, document, func() bool {
		return account != 0 && sessionID != "" && conn != nil && s.c.sess.Conn() == conn &&
			s.c.sess.Connected() && s.c.sess.MatchesLogin(account.String()) && conn.SessionID() == sessionID
	})
}

func (s *AppService) newDocumentLease(window application.Window, document string, authorized func() bool) (*paymentSDKLease, error) {
	original, generation, active := s.paymentSDK.authorizeDocument(window, document)
	if !active {
		return nil, errors.New("SDK requires the originating main document capability")
	}
	s.watchPaymentSDKHosts()
	a := s.c.app.Load()
	lease := &paymentSDKLease{
		window: window, generation: generation, owner: &s.paymentSDK, document: original,
		parentOrigin: original.parent.origin, parentDocumentOrigin: original.parent.documentOrigin,
		documentGeneration: original.parent.documentGeneration,
	}
	lease.guard = func() bool {
		current, exists := a.Window.GetByName(MainWindow)
		return s.c.app.Load() == a && a.Context().Err() == nil && exists && current == window && authorized()
	}
	return lease, nil
}

func (s *AppService) StopPaymentSDKHost(ctx context.Context, id string) error {
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return err
	}
	if lease := s.paymentSDK.get(id); lease != nil && lease.window == window && lease.main == nil && lease.videoEmbed == nil {
		lease.revoke()
	}
	return nil
}

func (s *AppService) ConfigurePaymentSDKPopup(ctx context.Context, id, mode string) error {
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return err
	}
	lease := s.paymentSDK.get(id)
	if mode != "venmo-web-login" || lease == nil || lease.window != window || lease.sdk != "braintree" || !lease.valid() {
		return errors.New("payment popup requires a live Braintree web-login lease")
	}
	lease.mu.Lock()
	configure := lease.configureNative
	lease.mu.Unlock()
	if configure == nil {
		return errors.New("payment SDK native lease is unavailable")
	}
	if err := configure(); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		lease.revoke()
		return err
	}
	if !lease.valid() {
		return session.ErrNotLoggedIn
	}
	return nil
}
