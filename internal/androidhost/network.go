package androidhost

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"sync"
)

const (
	networkEOF    = -1
	networkFailed = -2
)

var DefaultNetwork = NewNetwork(javaNetwork{})

type NetworkHost interface {
	Open(r NetworkRequest) error
	Read(id int64, p []byte) int
	Send(id int64, data []byte, binary bool) bool
	Shut(id int64, code int, reason string) error
	Cancel(id int64)
}

type NetworkRequest struct {
	ID      int64       `json:"id"`
	Socket  bool        `json:"socket"`
	Method  string      `json:"method"`
	URL     string      `json:"url"`
	Headers [][2]string `json:"headers"`
	Cache   bool        `json:"cache"`
	Upload  bool        `json:"upload"`
	Length  int64       `json:"length"`
	Replay  bool        `json:"replay"`
	Body    io.Reader   `json:"-"`
}

type Network struct {
	host NetworkHost

	mu    sync.Mutex
	last  int64
	calls map[int64]*networkCall
}

func NewNetwork(host NetworkHost) *Network {
	return &Network{host: host, calls: map[int64]*networkCall{}}
}

type networkHead struct {
	Status  int         `json:"status"`
	Headers [][2]string `json:"headers"`
}

func (h networkHead) header() http.Header {
	header := make(http.Header, len(h.Headers))
	for _, f := range h.Headers {
		header.Add(f[0], f[1])
	}
	return header
}

type networkMessage struct {
	data   []byte
	binary bool
}

type networkCall struct {
	network *Network
	id      int64

	body       io.Reader
	offset     int64
	started    bool
	closeBody  func()
	head       chan networkHead
	messages   chan networkMessage
	ended      chan struct{}
	once       sync.Once
	err        error
	stopCancel func() bool
}

func (n *Network) lookup(id int64) *networkCall {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.calls[id]
}

func (n *Network) start(ctx context.Context, r NetworkRequest) (*networkCall, networkHead, error) {
	c := &networkCall{
		network: n, body: r.Body, closeBody: func() {},
		head: make(chan networkHead, 1), messages: make(chan networkMessage), ended: make(chan struct{}),
	}
	if closer, ok := r.Body.(io.Closer); ok {
		c.closeBody = sync.OnceFunc(func() { _ = closer.Close() })
	}
	if seeker, ok := r.Body.(io.Seeker); ok {
		offset, err := seeker.Seek(0, io.SeekCurrent)
		c.offset, r.Replay = offset, err == nil
	}
	n.mu.Lock()
	n.last++
	c.id, r.ID = n.last, n.last
	n.calls[c.id] = c
	n.mu.Unlock()
	err := ctx.Err()
	if err == nil {
		err = n.host.Open(r)
	}
	if err != nil {
		c.cancel(err)
		return nil, networkHead{}, err
	}
	head, err := c.wait(ctx)
	if err != nil {
		c.cancel(err)
	}
	c.closeBody()
	return c, head, err
}

func (c *networkCall) wait(ctx context.Context) (networkHead, error) {
	select {
	case head := <-c.head:
		return head, nil
	case <-ctx.Done():
		return networkHead{}, ctx.Err()
	case <-c.ended:
	}
	select {
	case head := <-c.head:
		return head, nil
	default:
		return networkHead{}, c.err
	}
}

func (c *networkCall) end(err error) bool {
	first := false
	c.once.Do(func() {
		first, c.err = true, err
		c.network.mu.Lock()
		delete(c.network.calls, c.id)
		c.network.mu.Unlock()
		close(c.ended)
		c.closeBody()
	})
	return first
}

func (c *networkCall) cancel(err error) {
	if c.end(err) {
		c.network.host.Cancel(c.id)
	}
}

func (n *Network) Do(ctx context.Context, r NetworkRequest) (*http.Response, error) {
	c, head, err := n.start(ctx, r)
	if err != nil {
		return nil, err
	}
	c.stopCancel = context.AfterFunc(ctx, func() { c.cancel(ctx.Err()) })
	header := head.header()
	length, err := strconv.ParseInt(header.Get("Content-Length"), 10, 64)
	if err != nil {
		length = -1
	}
	return &http.Response{
		Status:     strconv.Itoa(head.Status) + " " + http.StatusText(head.Status),
		StatusCode: head.Status, Header: header, ContentLength: length, Body: networkBody{c},
	}, nil
}

type networkBody struct{ call *networkCall }

func (b networkBody) Read(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	c := b.call
	select {
	case <-c.ended:
		return 0, c.err
	default:
	}
	n := c.network.host.Read(c.id, p)
	if n >= 0 {
		return n, nil
	}
	if n == networkEOF {
		c.end(io.EOF)
	} else {
		c.cancel(net.ErrClosed)
	}
	c.stopCancel()
	return 0, c.err
}

func (b networkBody) Close() error {
	b.call.stopCancel()
	b.call.cancel(net.ErrClosed)
	return nil
}

func (n *Network) Event(id int64, raw []byte) {
	c := n.lookup(id)
	if c == nil {
		return
	}
	var event struct {
		networkHead
		Error  string `json:"error"`
		Code   int    `json:"code"`
		Reason string `json:"reason"`
	}
	err := json.Unmarshal(raw, &event)
	switch {
	case err != nil:
		c.cancel(err)
	case event.Error != "":
		c.end(&net.OpError{Op: "okhttp", Err: errors.New(event.Error)})
	case event.Status != 0:
		c.head <- event.networkHead
	default:
		c.end(&SocketClosed{Code: event.Code, Reason: event.Reason})
	}
}

func (n *Network) Upload(id int64, p []byte, restart bool) int {
	c := n.lookup(id)
	if c == nil {
		return networkFailed
	}
	if c.body == nil {
		return networkEOF
	}
	if restart && c.started {
		if _, err := c.body.(io.Seeker).Seek(c.offset, io.SeekStart); err != nil {
			c.end(err)
			return networkFailed
		}
	}
	c.started = true
	for {
		got, err := c.body.Read(p)
		switch {
		case got > 0:
			return got
		case errors.Is(err, io.EOF):
			return networkEOF
		case err != nil:
			c.end(err)
			return networkFailed
		}
	}
}
