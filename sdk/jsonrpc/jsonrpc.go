// Package jsonrpc connects Wailscord with the backend of an extension. Each line of the stream is a JSON-RPC 2.0
// message, and both sides send requests and notifications.
package jsonrpc

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"sync"
	"time"
)

// Message is a request, a notification or a response.
type Message struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      *int64          `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *Error          `json:"error,omitempty"`
}

// Error is the error of a response.
type Error struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data,omitempty"`
}

func (e *Error) Error() string { return e.Message }

// MaxMessage is the largest message either side accepts, in bytes.
const MaxMessage = 64 << 20

// CancelMethod is the notification that cancels the request named by its "id" parameter.
const CancelMethod = "cancel"

// Marshal encodes v like [json.Marshal] but leaves "<", ">" and "&" as they are.
func Marshal(v any) (json.RawMessage, error) {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimSuffix(b.Bytes(), []byte("\n")), nil
}

// Options say what a connection does with incoming messages.
type Options struct {
	// Call answers a request. Requests run at the same time.
	Call func(ctx context.Context, method string, params json.RawMessage) (any, error)
	// Notify handles a notification. The next one waits until it returns, which keeps events in order.
	Notify func(ctx context.Context, method string, params json.RawMessage) error
	// Encode turns an error of Call into its form on the wire.
	Encode func(error) *Error
	// Decode turns the error of a response back into the error that the caller gets.
	Decode func(*Error) error
	Log    *slog.Logger
}

type outbound struct {
	line    []byte
	request *int64
}

// Conn is one side of a connection.
type Conn struct {
	o   Options
	out chan outbound

	mu      sync.Mutex
	nextID  int64
	queued  int
	pending map[int64]chan Message
	running map[int64]context.CancelFunc
	inbox   []Message
	wake    chan struct{}
	closed  error
	done    chan struct{}
}

const (
	writeQueue   = 4096
	writeTimeout = 10 * time.Second
)

// New returns a connection that writes to w. It reads once [Conn.Serve] runs.
func New(w io.Writer, o Options) *Conn {
	c := &Conn{
		o: o, out: make(chan outbound, writeQueue), pending: map[int64]chan Message{}, running: map[int64]context.CancelFunc{},
		wake: make(chan struct{}, 1), done: make(chan struct{}),
	}
	go c.writeLoop(w)
	return c
}

// Done is closed when the connection ends.
func (c *Conn) Done() <-chan struct{} { return c.done }

// Err returns why the connection ended, or nil while it is open.
func (c *Conn) Err() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.closed
}

// Serve reads messages until r ends and then closes the connection.
func (c *Conn) Serve(ctx context.Context, r io.Reader) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	go c.notifyLoop(ctx)
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64*1024), MaxMessage)
	for sc.Scan() {
		if c.Err() != nil {
			return
		}
		var msg Message
		if err := json.Unmarshal(sc.Bytes(), &msg); err != nil {
			c.o.Log.Warn("malformed extension message", "err", err)
			continue
		}
		c.receive(ctx, msg)
	}
	err := sc.Err()
	if err == nil {
		err = io.EOF
	}
	c.Close(err)
}

func (c *Conn) receive(ctx context.Context, msg Message) {
	switch {
	case msg.Method != "" && msg.ID != nil:
		ctx, cancel := context.WithCancel(ctx)
		c.mu.Lock()
		c.running[*msg.ID] = cancel
		c.mu.Unlock()
		go c.answer(ctx, cancel, msg)
	case msg.Method == CancelMethod:
		var in struct{ ID int64 }
		if json.Unmarshal(msg.Params, &in) == nil {
			c.mu.Lock()
			cancel := c.running[in.ID]
			c.mu.Unlock()
			if cancel != nil {
				cancel()
			}
		}
	case msg.Method != "":
		c.mu.Lock()
		c.inbox = append(c.inbox, msg)
		c.mu.Unlock()
		select {
		case c.wake <- struct{}{}:
		default:
		}
	case msg.ID != nil:
		c.mu.Lock()
		ch := c.pending[*msg.ID]
		delete(c.pending, *msg.ID)
		c.mu.Unlock()
		if ch != nil {
			ch <- msg
		}
	}
}

func (c *Conn) notifyLoop(ctx context.Context) {
	for {
		c.mu.Lock()
		batch := c.inbox
		c.inbox = nil
		c.mu.Unlock()
		for _, msg := range batch {
			if err := c.o.Notify(ctx, msg.Method, msg.Params); err != nil {
				c.o.Log.Warn("extension notification failed", "method", msg.Method, "err", err)
			}
		}
		if len(batch) > 0 {
			continue
		}
		select {
		case <-c.wake:
		case <-c.done:
			return
		}
	}
}

func (c *Conn) answer(ctx context.Context, cancel context.CancelFunc, req Message) {
	defer cancel()
	res, err := c.o.Call(ctx, req.Method, req.Params)
	c.mu.Lock()
	delete(c.running, *req.ID)
	c.mu.Unlock()
	out := Message{JSONRPC: "2.0", ID: req.ID}
	if err == nil {
		out.Result, err = Marshal(res)
	}
	if err != nil {
		out.Result, out.Error = nil, c.o.Encode(err)
	}
	if err := c.write(out); err != nil && ctx.Err() == nil {
		c.o.Log.Debug("reply to extension", "method", req.Method, "err", err)
	}
}

// Close ends the connection. The first error stays.
func (c *Conn) Close(err error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.closeLocked(err)
}

func (c *Conn) closeLocked(err error) {
	if c.closed != nil {
		return
	}
	c.closed = err
	for _, ch := range c.pending {
		close(ch)
	}
	clear(c.pending)
	for _, cancel := range c.running {
		cancel()
	}
	close(c.done)
}

func (c *Conn) write(msg Message) error {
	b, err := Marshal(msg)
	if err != nil {
		return err
	}
	frame := outbound{line: append(b, '\n')}
	if msg.Method != "" {
		frame.request = msg.ID
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed != nil {
		return c.closed
	}
	if len(c.out) == cap(c.out) || len(frame.line) > MaxMessage-c.queued {
		c.closeLocked(errors.New("the extension reads its messages too slowly"))
		return c.closed
	}
	c.queued += len(frame.line)
	c.out <- frame
	return nil
}

func (c *Conn) writeLoop(w io.Writer) {
	for {
		select {
		case <-c.done:
			return
		case frame := <-c.out:
			c.mu.Lock()
			c.queued -= len(frame.line)
			closed := c.closed != nil
			expired := frame.request != nil && c.pending[*frame.request] == nil
			c.mu.Unlock()
			if closed {
				return
			}
			if expired {
				continue
			}
			timer := time.AfterFunc(writeTimeout, func() { c.Close(errors.New("the extension stopped reading its messages")) })
			_, err := w.Write(frame.line)
			timer.Stop()
			if err != nil {
				c.Close(err)
				return
			}
		}
	}
}

// Call sends a request and waits for the answer. Cancelling ctx cancels the request on the other side too.
func (c *Conn) Call(ctx context.Context, method string, params any) (json.RawMessage, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	raw, err := Marshal(params)
	if err != nil {
		return nil, err
	}
	c.mu.Lock()
	if c.closed != nil {
		defer c.mu.Unlock()
		return nil, fmt.Errorf("extension connection closed: %w", c.closed)
	}
	c.nextID++
	id := c.nextID
	ch := make(chan Message, 1)
	c.pending[id] = ch
	c.mu.Unlock()
	if err := c.write(Message{JSONRPC: "2.0", ID: &id, Method: method, Params: raw}); err != nil {
		c.forget(id)
		return nil, err
	}
	select {
	case <-ctx.Done():
		if c.forget(id) {
			if err := c.Notify(CancelMethod, map[string]int64{"id": id}); err != nil {
				c.o.Log.Debug("cancel request", "method", method, "err", err)
			}
		}
		return nil, ctx.Err()
	case msg, ok := <-ch:
		if !ok {
			return nil, fmt.Errorf("extension connection closed: %w", c.Err())
		}
		if msg.Error != nil {
			return nil, c.o.Decode(msg.Error)
		}
		return msg.Result, nil
	}
}

func (c *Conn) forget(id int64) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	_, waiting := c.pending[id]
	delete(c.pending, id)
	return waiting
}

// Notify sends a notification.
func (c *Conn) Notify(method string, params any) error {
	raw, err := Marshal(params)
	if err != nil {
		return err
	}
	return c.write(Message{JSONRPC: "2.0", Method: method, Params: raw})
}
