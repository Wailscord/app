package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"sync"
	"time"
)

const (
	DefaultURL                = "wss://gateway.discord.gg"
	APIVersion                = 9
	Capabilities              = 1767421
	MobileCapabilities        = 1767423
	QoSVersion                = 32
	CloseAuthenticationFailed = 4004
)

const (
	OpDispatch                           = 0
	OpHeartbeat                          = 1
	OpIdentify                           = 2
	OpPresenceUpdate                     = 3
	OpVoiceStateUpdate                   = 4
	OpVoiceServerPing                    = 5
	OpResume                             = 6
	OpReconnect                          = 7
	OpRequestGuildMembers                = 8
	OpInvalidSession                     = 9
	OpHello                              = 10
	OpHeartbeatAck                       = 11
	OpCallConnect                        = 13
	OpGuildSubscriptions                 = 14
	OpStreamCreate                       = 18
	OpStreamDelete                       = 19
	OpStreamWatch                        = 20
	OpStreamPing                         = 21
	OpStreamSetPaused                    = 22
	OpRequestGuildApplicationCommands    = 24
	OpRequestForumUnreads                = 28
	OpRemoteCommand                      = 29
	OpGetDeletedEntityIDsNotMatchingHash = 30
	OpRequestSoundboardSounds            = 31
	OpRequestLastMessages                = 34
	OpSearchRecentMembers                = 35
	OpGuildSubscriptionsBulk             = 37
	OpGuildChannelsResync                = 38
	OpRequestChannelMemberCount          = 39
	OpQoSHeartbeat                       = 40
	OpUpdateTimeSpentSessionID           = 41
	OpRequestChannelInfo                 = 43
)

var defaultPresence = json.RawMessage(`{"status":"unknown","since":0,"activities":[],"afk":false}`)

var (
	ErrAuthenticationFailed = errors.New("gateway: authentication failed")
	ErrHeartbeatTimeout     = errors.New("gateway: heartbeat not acknowledged")
	ErrReconnectRequested   = errors.New("gateway: server requested reconnect")
	ErrNotConnected         = errors.New("gateway: not connected")
)

type CloseError struct {
	Code   int
	Reason string
	Clean  bool
}

func (e CloseError) Error() string {
	if e.Reason == "" {
		return fmt.Sprintf("gateway: closed with code %d", e.Code)
	}
	return fmt.Sprintf("gateway: closed with code %d: %s", e.Code, e.Reason)
}

func (e CloseError) Is(target error) bool {
	return target == ErrAuthenticationFailed && e.Code == CloseAuthenticationFailed
}

type Dispatch struct {
	Type string          `json:"t"`
	Seq  int64           `json:"s"`
	Data json.RawMessage `json:"d"`
}

type Socket interface {
	ReadMessage() (data []byte, binary bool, err error)
	WriteMessage(data []byte, binary bool) error
	Close(code int, reason string) error
}

type State int

const (
	StateConnecting State = iota + 1
	StateIdentifying
	StateResuming
	StateReady
	StateResumed
	StateDisconnected
)

func (s State) String() string {
	switch s {
	case StateConnecting:
		return "connecting"
	case StateIdentifying:
		return "identifying"
	case StateResuming:
		return "resuming"
	case StateReady:
		return "ready"
	case StateResumed:
		return "resumed"
	case StateDisconnected:
		return "disconnected"
	}
	return fmt.Sprintf("State(%d)", int(s))
}

type StateChange struct {
	State        State
	Err          error
	RetryIn      time.Duration
	SessionReset bool
}

type Options struct {
	Token                 string
	Mobile                bool
	Properties            json.RawMessage
	PropertiesFunc        func() json.RawMessage
	FastConnectProperties json.RawMessage
	Presence              json.RawMessage
	QoSToken              string
	Dial                  func(ctx context.Context, url string) (Socket, error)
	URL                   string
	Logger                *slog.Logger
	OnDispatch            func(Dispatch)
	OnState               func(StateChange)
}

type QoS struct {
	Active  bool
	Reasons []string
}

type connState int

const (
	stClosed connState = iota
	stWillReconnect
	stConnecting
	stIdentifying
	stResuming
	stEstablished
)

type Conn struct {
	opts Options
	log  *slog.Logger
	rand func() float64
	cmds chan func(*loop)

	mu          sync.Mutex
	running     bool
	state       connState
	sock        Socket
	sessionID   string
	seq         int64
	resumeURL   string
	lastBeat    time.Time
	lastAck     time.Time
	qosCur      *QoS
	qosNext     *QoS
	qosToken    string
	presence    json.RawMessage
	fastConnect bool
}

func New(o Options) *Conn {
	if o.URL == "" {
		o.URL = DefaultURL
	}
	if o.Logger == nil {
		o.Logger = slog.New(slog.DiscardHandler)
	}
	presence := o.Presence
	if presence == nil {
		presence = defaultPresence
	}
	return &Conn{
		opts:        o,
		log:         o.Logger,
		rand:        rand.Float64,
		cmds:        make(chan func(*loop), 16),
		presence:    presence,
		qosToken:    o.QoSToken,
		fastConnect: o.FastConnectProperties != nil,
	}
}

func (c *Conn) SetAuthToken(token string) {
	c.mu.Lock()
	c.opts.Token = token
	c.mu.Unlock()
}

func (c *Conn) SessionID() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.sessionID
}

func (c *Conn) Seq() int64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.seq
}

func (c *Conn) ResumeURL() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.resumeURL
}

func (c *Conn) QoSToken() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.qosToken
}

func (c *Conn) SetActivity(q QoS) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.setActivityLocked(q)
}

func (c *Conn) setActivityLocked(q QoS) {
	e := &QoS{Active: q.Active, Reasons: append([]string{}, q.Reasons...)}
	wasInactive := c.qosCur == nil || !c.qosCur.Active
	if c.qosCur == nil {
		c.qosCur = e
	}
	if e.Active {
		n := c.qosCur
		n.Active = true
		n.Reasons = sortedUnion(n.Reasons, e.Reasons)
		if wasInactive && (c.state == stEstablished || c.state == stResuming) {
			c.sendHeartbeatLocked()
		}
	}
	c.qosNext = e
}

func (c *Conn) ExpeditedHeartbeat(timeout time.Duration, reason string) {
	c.command(func(l *loop) { l.expeditedHeartbeat(timeout, reason, true, true) })
}

func (c *Conn) NetworkStateChange(timeout time.Duration, reason string, reconnectImmediately bool) {
	c.command(func(l *loop) { l.expeditedHeartbeat(timeout, reason, reconnectImmediately, false) })
}

func (c *Conn) ResetBackoff(reason string) {
	c.command(func(l *loop) { l.resetBackoff(reason, true) })
}

func (c *Conn) command(fn func(*loop)) {
	c.mu.Lock()
	running := c.running
	c.mu.Unlock()
	if !running {
		return
	}
	select {
	case c.cmds <- fn:
	default:
		c.log.Warn("gateway command dropped, queue full")
	}
}
