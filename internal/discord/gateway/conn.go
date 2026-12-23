package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/discord/etf"
	"github.com/Wailscord/app/internal/discord/retry"
)

const (
	helloTimeout     = 30 * time.Second
	resumeWindow     = 3 * time.Minute
	heartbeatGrace   = 5 * time.Second
	closeReconnect   = 4000
	closeNoStatus    = 0
	closeAbnormal    = 1006
	gatewayCompress  = "zstd-stream"
	reasonOpenError  = "An error with the websocket occurred"
	reasonDecompress = "A decompression error occurred"
)

type frameKind int

const (
	frameMessage frameKind = iota
	frameReadError
	frameDecompressError
	frameParseError
)

type frame struct {
	kind   frameKind
	err    error
	op     int
	seq    int64
	hasSeq bool
	typ    string
	data   json.RawMessage
}

type closeCoder interface {
	error
	CloseCode() int
	CloseReason() string
}

type dialResult struct {
	sock Socket
	err  error
}

type loop struct {
	c       *Conn
	ctx     context.Context
	backoff retry.Backoff
	pending []func()
	fatal   error

	dialC       chan dialResult
	dialCancel  context.CancelFunc
	sockCancel  context.CancelFunc
	frames      chan frame
	readerStop  chan struct{}
	readers     sync.WaitGroup
	abandonedMu sync.Mutex
	abandoned   map[Socket]context.CancelFunc

	connectStart  time.Time
	receivedHello bool
	failedConnect int
	nextImmediate bool
	interval      time.Duration
	beating       bool
	ack           bool

	hello, beat, expedited, reconnect *time.Timer
}

func (c *Conn) Run(ctx context.Context) error {
	c.mu.Lock()
	if c.running {
		c.mu.Unlock()
		return errors.New("gateway: already running")
	}
	if c.opts.Dial == nil {
		c.mu.Unlock()
		return errors.New("gateway: no Dial function")
	}
	c.running = true
	if c.qosCur == nil {
		c.setActivityLocked(QoS{})
	}
	c.state = stWillReconnect
	l := &loop{c: c, ctx: ctx, backoff: retry.NewBackoff(time.Second, time.Minute, c.rand), ack: true, abandoned: map[Socket]context.CancelFunc{}}
	l.connect()
	c.mu.Unlock()
	defer l.finish()
	return l.run()
}

func (l *loop) run() error {
	c := l.c
	for {
		l.flush()
		if l.fatal != nil {
			return l.fatal
		}
		select {
		case <-l.ctx.Done():
			c.mu.Lock()
			l.shutdown()
			c.mu.Unlock()
			l.flush()
			return l.ctx.Err()
		case r := <-l.dialC:
			c.mu.Lock()
			l.dialed(r)
			c.mu.Unlock()
		case f := <-l.frames:
			c.mu.Lock()
			l.handleFrame(f)
			c.mu.Unlock()
		case <-timerC(l.hello):
			c.mu.Lock()
			l.helloTimedOut()
			c.mu.Unlock()
		case <-timerC(l.beat):
			c.mu.Lock()
			l.beatFired()
			c.mu.Unlock()
		case <-timerC(l.expedited):
			c.mu.Lock()
			l.expedited = nil
			if !l.ack {
				l.heartbeatTimeout()
			}
			c.mu.Unlock()
		case <-timerC(l.reconnect):
			c.mu.Lock()
			l.reconnect = nil
			l.connect()
			c.mu.Unlock()
		case fn := <-c.cmds:
			c.mu.Lock()
			fn(l)
			c.mu.Unlock()
		}
	}
}

func timerC(t *time.Timer) <-chan time.Time {
	if t == nil {
		return nil
	}
	return t.C
}

func stopTimer(t **time.Timer) {
	if *t != nil {
		(*t).Stop()
		*t = nil
	}
}

func (l *loop) flush() {
	for len(l.pending) > 0 {
		fn := l.pending[0]
		l.pending = l.pending[1:]
		fn()
	}
	l.pending = l.pending[:0]
}

func (l *loop) emit(sc StateChange) {
	if fn := l.c.opts.OnState; fn != nil {
		l.pending = append(l.pending, func() { fn(sc) })
	}
}

func (l *loop) finish() {
	l.c.mu.Lock()
	l.c.running = false
	l.c.state = stClosed
	l.c.mu.Unlock()
	l.abandonedMu.Lock()
	for s, cancel := range l.abandoned {
		_ = s.Close(closeNoStatus, "")
		cancel()
	}
	clear(l.abandoned)
	l.abandonedMu.Unlock()
	l.readers.Wait()
	for {
		select {
		case <-l.c.cmds:
		default:
			return
		}
	}
}

func (c *Conn) gatewayURL() (string, error) {
	base := c.resumeURL
	if base == "" {
		base = c.opts.URL
	}
	u, err := url.Parse(base)
	if err != nil {
		return "", fmt.Errorf("gateway: bad URL %q: %w", base, err)
	}
	if u.Path == "" {
		u.Path = "/"
	}
	encoding := "etf"
	if c.opts.Mobile {
		encoding = "json"
	}
	q := "encoding=" + encoding + "&v=" + strconv.Itoa(APIVersion) + "&compress=" + gatewayCompress
	if u.RawQuery != "" {
		q = u.RawQuery + "&" + q
	}
	u.RawQuery = q
	return u.String(), nil
}

func (c *Conn) setResumeURL(s string) {
	if len(s) > 0 && s[len(s)-1] == '/' {
		s = s[:len(s)-1]
	}
	c.resumeURL = s
}

func (l *loop) connect() {
	c := l.c
	if c.state != stWillReconnect {
		return
	}
	c.state = stConnecting
	l.nextImmediate = false
	target, err := c.gatewayURL()
	if err != nil {
		c.state = stClosed
		l.fatal = err
		return
	}
	l.receivedHello = false
	if c.sock != nil {
		l.cleanup(closeReconnect, true)
	}
	l.connectStart = time.Now()
	l.hello = time.NewTimer(helloTimeout)
	ctx, cancel := context.WithCancel(l.ctx)
	ch := make(chan dialResult, 1)
	l.dialC, l.dialCancel = ch, cancel
	dial := c.opts.Dial
	go func() {
		s, err := dial(ctx, target)
		ch <- dialResult{s, err}
	}()
	c.log.Info("gateway connect", "url", target)
	l.emit(StateChange{State: StateConnecting})
}

func (l *loop) dialed(r dialResult) {
	c := l.c
	l.dialC = nil
	if r.err != nil {
		l.dialCancel()
		l.dialCancel = nil
		c.log.Warn("gateway dial failed", "err", r.err)
		c.resumeURL = ""
		l.handleClose(false, closeNoStatus, reasonOpenError)
		return
	}
	inf, err := newInflater()
	if err != nil {
		_ = r.sock.Close(closeNoStatus, "")
		l.dialCancel()
		l.dialCancel = nil
		l.handleClose(false, closeNoStatus, reasonDecompress)
		return
	}
	c.sock = r.sock
	l.sockCancel, l.dialCancel = l.dialCancel, nil
	l.frames = make(chan frame)
	l.readerStop = make(chan struct{})
	l.readers.Add(1)
	go l.read(r.sock, inf, l.frames, l.readerStop)
	c.log.Info("gateway connected", "took", time.Since(l.connectStart))
	if c.fastConnect {
		c.fastConnect = false
		l.fastConnectIdentify()
		return
	}
	l.resumeOrIdentify()
}

func (l *loop) read(sock Socket, inf *inflater, out chan<- frame, stop <-chan struct{}) {
	defer l.readers.Done()
	defer inf.close()
	defer func() {
		l.abandonedMu.Lock()
		if cancel, ok := l.abandoned[sock]; ok {
			cancel()
			delete(l.abandoned, sock)
		}
		l.abandonedMu.Unlock()
	}()
	detached := false
	for {
		data, binary, err := sock.ReadMessage()
		if detached {
			if err != nil {
				return
			}
			continue
		}
		var f frame
		if err != nil {
			f = frame{kind: frameReadError, err: err}
		} else {
			f = decodeFrame(inf, data, binary)
		}
		select {
		case out <- f:
		case <-stop:
			detached = true
		}
		if err != nil {
			return
		}
	}
}

func decodeFrame(inf *inflater, data []byte, binary bool) frame {
	if !binary {
		return frame{kind: frameDecompressError, err: errors.New("gateway: text message on a zstd-stream connection")}
	}
	payload, err := inf.inflate(data)
	if err != nil {
		return frame{kind: frameDecompressError, err: err}
	}
	if len(payload) > 0 && payload[0] == '{' {
		return decodeJSON(payload)
	}
	fields, err := etf.TranscodeFields(payload)
	if err != nil {
		return frame{kind: frameParseError, err: err}
	}
	f := frame{kind: frameMessage}
	for _, fl := range fields {
		switch fl.Key {
		case "op":
			if err := json.Unmarshal(fl.Value, &f.op); err != nil {
				return frame{kind: frameParseError, err: fmt.Errorf("gateway: op: %w", err)}
			}
		case "s":
			var s *int64
			if json.Unmarshal(fl.Value, &s) == nil && s != nil {
				f.seq, f.hasSeq = *s, true
			}
		case "t":
			var t *string
			if json.Unmarshal(fl.Value, &t) == nil && t != nil {
				f.typ = *t
			}
		case "d":
			f.data = fl.Value
		}
	}
	return f
}

func decodeJSON(payload []byte) frame {
	var message struct {
		Op   int             `json:"op"`
		Seq  *int64          `json:"s"`
		Type string          `json:"t"`
		Data json.RawMessage `json:"d"`
	}
	if err := json.Unmarshal(payload, &message); err != nil {
		return frame{kind: frameParseError, err: err}
	}
	f := frame{kind: frameMessage, op: message.Op, typ: message.Type, data: message.Data}
	if message.Seq != nil {
		f.seq, f.hasSeq = *message.Seq, true
	}
	return f
}

func (l *loop) handleFrame(f frame) {
	c := l.c
	switch f.kind {
	case frameReadError:
		if ce, ok := errors.AsType[closeCoder](f.err); ok {
			l.handleClose(true, ce.CloseCode(), ce.CloseReason())
			return
		}
		c.log.Info("gateway read failed", "err", f.err)
		l.handleClose(false, closeAbnormal, "")
		return
	case frameDecompressError:
		c.log.Warn("gateway decompression failed", "err", f.err)
		l.handleClose(false, closeNoStatus, reasonDecompress)
		return
	case frameParseError:
		c.log.Warn("gateway unpack failed", "err", f.err)
		return
	}
	if f.hasSeq {
		c.seq = f.seq
	}
	switch f.op {
	case OpHello:
		stopTimer(&l.hello)
		l.handleHello(f.data)
	case OpReconnect:
		l.handleReconnect()
	case OpInvalidSession:
		var resumable bool
		_ = json.Unmarshal(f.data, &resumable)
		c.log.Info("gateway invalid session", "resumable", resumable)
		if resumable {
			l.resumeOrIdentify()
		} else {
			l.identify()
		}
	case OpHeartbeat:
		c.sendHeartbeatLocked()
		if l.beating {
			l.beat.Reset(l.interval)
		}
	case OpHeartbeatAck:
		c.lastAck = time.Now()
		l.ack = true
		stopTimer(&l.expedited)
	case OpDispatch:
		l.handleDispatch(f)
	default:
		c.log.Info("gateway unhandled op", "op", f.op)
	}
	if c.sock != nil {
		l.sendHeartbeatIfDue()
	}
}

func (l *loop) handleHello(data json.RawMessage) {
	c := l.c
	if c.state == stClosed || c.sock == nil {
		return
	}
	var hello struct {
		HeartbeatInterval float64 `json:"heartbeat_interval"`
	}
	_ = json.Unmarshal(data, &hello)
	l.interval = time.Duration(hello.HeartbeatInterval * float64(time.Millisecond))
	c.log.Info("gateway hello", "interval", l.interval, "took", time.Since(l.connectStart))
	l.receivedHello = true
	l.failedConnect = 0
	l.startHeartbeater()
}

func (l *loop) handleReconnect() {
	c := l.c
	c.log.Info("gateway reconnect requested")
	l.cleanup(closeReconnect, true)
	c.state = stWillReconnect
	l.emit(StateChange{State: StateDisconnected, Err: ErrReconnectRequested})
	l.connect()
}

func (l *loop) handleDispatch(f frame) {
	c := l.c
	switch f.typ {
	case "READY":
		var ready struct {
			SessionID        string  `json:"session_id"`
			ResumeGatewayURL string  `json:"resume_gateway_url"`
			QoSToken         *string `json:"qos_token"`
		}
		_ = json.Unmarshal(f.data, &ready)
		c.sessionID = ready.SessionID
		c.state = stEstablished
		l.backoff.Succeed()
		c.setResumeURL(ready.ResumeGatewayURL)
		c.qosToken = ""
		if ready.QoSToken != nil {
			c.qosToken = *ready.QoSToken
		}
		c.log.Info("gateway ready", "session", ready.SessionID, "took", time.Since(l.connectStart))
		l.emit(StateChange{State: StateReady})
	case "READY_SUPPLEMENTAL":
		c.state = stEstablished
		l.backoff.Succeed()
	case "RESUMED":
		c.state = stEstablished
		l.backoff.Succeed()
		c.log.Info("gateway resumed", "seq", c.seq, "took", time.Since(l.connectStart))
		l.emit(StateChange{State: StateResumed})
	}
	if fn := c.opts.OnDispatch; fn != nil {
		d := Dispatch{Type: f.typ, Seq: c.seq, Data: f.data}
		l.pending = append(l.pending, func() { fn(d) })
	}
}

func (l *loop) helloTimedOut() {
	l.hello = nil
	reason := fmt.Sprintf("The connection timed out after %d ms - did not receive OP_HELLO in time.", time.Since(l.connectStart).Milliseconds())
	l.handleClose(false, closeNoStatus, reason)
	l.c.resumeURL = ""
}

func (l *loop) handleClose(clean bool, code int, reason string) {
	c := l.c
	l.cleanup(0, false)
	cerr := CloseError{Code: code, Reason: reason, Clean: clean}
	if code == CloseAuthenticationFailed {
		c.state = stClosed
		c.log.Warn("gateway closed, authentication failed", "reason", reason)
		l.resetSession()
		l.fatal = cerr
		l.emit(StateChange{State: StateDisconnected, Err: cerr, SessionReset: true})
		return
	}
	c.state = stWillReconnect
	if !l.receivedHello {
		l.failedConnect++
	}
	if l.nextImmediate {
		c.log.Info("gateway closed, retrying immediately", "code", code, "reason", reason)
		l.emit(StateChange{State: StateDisconnected, Err: cerr})
		l.connect()
		return
	}
	delay := l.backoff.Fail()
	l.reconnect = time.NewTimer(delay)
	reset := l.backoff.Failures() > 4
	if reset {
		l.resetSession()
	}
	c.log.Info("gateway closed", "code", code, "reason", reason, "retry_in", delay)
	l.emit(StateChange{State: StateDisconnected, Err: cerr, RetryIn: delay, SessionReset: reset})
}

func (l *loop) resetSession() {
	l.c.sessionID = ""
	l.c.seq = 0
}

func (l *loop) heartbeatTimeout() {
	c := l.c
	l.cleanup(closeReconnect, true)
	c.state = stWillReconnect
	delay := l.backoff.Fail()
	l.reconnect = time.NewTimer(delay)
	c.log.Warn("gateway heartbeat ack timeout", "retry_in", delay)
	l.emit(StateChange{State: StateDisconnected, Err: ErrHeartbeatTimeout, RetryIn: delay})
}

func (l *loop) cleanup(code int, doClose bool) {
	c := l.c
	l.stopHeartbeater()
	stopTimer(&l.hello)
	stopTimer(&l.reconnect)
	if l.dialC != nil {
		l.dialCancel()
		l.readers.Add(1)
		go func(ch <-chan dialResult) {
			defer l.readers.Done()
			if r := <-ch; r.err == nil {
				_ = r.sock.Close(closeNoStatus, "")
			}
		}(l.dialC)
		l.dialC, l.dialCancel = nil, nil
	}
	if c.sock == nil {
		return
	}
	sock, cancel := c.sock, l.sockCancel
	c.sock, l.sockCancel = nil, nil
	close(l.readerStop)
	l.frames, l.readerStop = nil, nil
	if doClose {
		_ = sock.Close(code, "")
		cancel()
		return
	}
	l.abandonedMu.Lock()
	l.abandoned[sock] = cancel
	l.abandonedMu.Unlock()
}

func (l *loop) shutdown() {
	c := l.c
	if c.sock != nil || l.dialC != nil {
		l.cleanup(closeNoStatus, true)
	} else {
		l.stopHeartbeater()
		stopTimer(&l.hello)
		stopTimer(&l.reconnect)
	}
	c.state = stClosed
	l.resetSession()
	l.emit(StateChange{State: StateDisconnected, Err: l.ctx.Err(), SessionReset: true})
}

func (l *loop) startHeartbeater() {
	l.stopHeartbeater()
	jitter := time.Duration(float64(l.interval.Milliseconds())*l.c.rand()) * time.Millisecond
	l.beat = time.NewTimer(jitter)
}

func (l *loop) stopHeartbeater() {
	stopTimer(&l.beat)
	l.beating = false
	stopTimer(&l.expedited)
}

func (l *loop) beatFired() {
	if !l.beating {
		l.beating = true
		l.ack = true
	}
	l.beat.Reset(l.interval)
	l.heartbeatInterval()
}

func (l *loop) heartbeatInterval() {
	if l.ack {
		l.ack = false
		l.c.sendHeartbeatLocked()
		return
	}
	if l.expedited == nil {
		l.heartbeatTimeout()
	}
}

func (l *loop) sendHeartbeatIfDue() {
	c := l.c
	if l.interval == 0 || !l.beating || c.lastBeat.IsZero() {
		return
	}
	if time.Since(c.lastBeat) > l.interval+heartbeatGrace {
		c.sendHeartbeatLocked()
	}
}

func (l *loop) resumeOrIdentify() {
	c := l.c
	now := time.Now()
	if c.sessionID != "" && (c.lastAck.IsZero() || now.Sub(c.lastAck) <= resumeWindow) {
		l.resume()
	} else {
		l.identify()
	}
	c.lastAck = now
}

func (l *loop) resume() {
	c := l.c
	c.state = stResuming
	c.log.Info("gateway resume", "session", c.sessionID, "seq", c.seq)
	c.writeLocked(OpResume, etf.Object{{Key: "token", Value: c.opts.Token}, {Key: "session_id", Value: c.sessionID}, {Key: "seq", Value: c.seq}})
	l.emit(StateChange{State: StateResuming})
}

func (l *loop) identify() {
	c := l.c
	c.seq = 0
	c.sessionID = ""
	if c.opts.Token == "" {
		l.handleClose(true, CloseAuthenticationFailed, "No connection info provided")
		return
	}
	c.state = stIdentifying
	c.log.Info("gateway identify")
	c.writeLocked(OpIdentify, c.identifyPayload())
	l.emit(StateChange{State: StateIdentifying})
}

func (l *loop) fastConnectIdentify() {
	c := l.c
	c.seq = 0
	c.sessionID = ""
	if c.opts.Token == "" {
		l.handleClose(true, CloseAuthenticationFailed, "No connection info provided")
		return
	}
	c.state = stIdentifying
	c.lastAck = time.Now()
	c.log.Info("gateway identify, fast-connect")
	c.writeLocked(OpIdentify, c.fastConnectPayload())
	l.emit(StateChange{State: StateIdentifying})
}

func (l *loop) expeditedHeartbeat(timeout time.Duration, reason string, reconnectImmediately, closeIfNotEstablished bool) {
	c := l.c
	switch c.state {
	case stClosed:
		return
	case stIdentifying, stResuming, stEstablished:
		c.log.Info("gateway expedited heartbeat", "reason", reason)
		l.ack = false
		c.sendHeartbeatLocked()
		stopTimer(&l.expedited)
		l.expedited = time.NewTimer(timeout)
		return
	}
	if reconnectImmediately {
		l.resetBackoff(reason, closeIfNotEstablished)
	}
}

func (l *loop) resetBackoff(reason string, closeIfNotEstablished bool) {
	c := l.c
	c.log.Info("gateway backoff reset", "reason", reason)
	l.backoff.Succeed()
	stopTimer(&l.reconnect)
	l.nextImmediate = true
	switch {
	case c.state == stWillReconnect:
		l.connect()
	case closeIfNotEstablished && c.state != stEstablished && c.state != stClosed:
		l.handleClose(true, closeNoStatus, reason)
	}
}

func (c *Conn) consumeQoS() *QoS {
	q := c.qosCur
	if c.qosNext != nil {
		c.qosCur = c.qosNext
	}
	c.qosNext = nil
	return q
}

func (c *Conn) sendHeartbeatLocked() {
	var qos any
	if q := c.consumeQoS(); q != nil {
		qos = etf.Object{{Key: "active", Value: q.Active}, {Key: "ver", Value: QoSVersion}, {Key: "reasons", Value: stringList(q.Reasons)}}
	}
	c.writeLocked(OpQoSHeartbeat, etf.Object{{Key: "seq", Value: c.seq}, {Key: "qos", Value: qos}})
	c.lastBeat = time.Now()
}

func (c *Conn) writeLocked(op int, d any) {
	if err := c.sendLocked(op, d); err != nil {
		c.log.Debug("gateway send failed", "op", op, "err", err)
	}
}

func (c *Conn) sendLocked(op int, d any) error {
	if c.sock == nil {
		return ErrNotConnected
	}
	message := etf.Object{{Key: "op", Value: op}, {Key: "d", Value: d}}
	if c.opts.Mobile {
		b, err := etf.AppendJSON(nil, message)
		if err != nil {
			return err
		}
		return c.sock.WriteMessage(b, false)
	}
	b, err := etf.Marshal(message)
	if err != nil {
		return err
	}
	return c.sock.WriteMessage(b, true)
}

func (c *Conn) Send(ctx context.Context, op int, d any) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.sendLocked(op, d)
}
