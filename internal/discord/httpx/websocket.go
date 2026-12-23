package httpx

import (
	"context"
	"fmt"
	"net/url"
	"time"
)

const closeTimeout = 2 * time.Second

type CloseError struct {
	Code   int
	Reason string
}

func (e *CloseError) Error() string {
	if e.Code == 0 {
		return "websocket: closed without status"
	}
	return fmt.Sprintf("websocket: closed with %d %q", e.Code, e.Reason)
}

func (e *CloseError) CloseCode() int { return e.Code }

func (e *CloseError) CloseReason() string { return e.Reason }

type socket interface {
	ReadMessage() (data []byte, binary bool, err error)
	WriteMessage(data []byte, binary bool) error
	Abort() error
	Close(code int, reason string) error
}

type WebSocket struct{ socket }

func (c *Client) DialWebSocket(ctx context.Context, rawURL string) (*WebSocket, error) {
	u, err := url.Parse(rawURL)
	if err != nil || u.Scheme != "wss" {
		return nil, fmt.Errorf("httpx: websocket url %q: need wss", rawURL)
	}
	s, header, err := c.transport.dial(ctx, u, c.jar.header(u, contextFor(u)))
	cookieErr := c.jar.setCookies(u, header.Values("Set-Cookie"), contextFor(u))
	if err != nil {
		return nil, err
	}
	if cookieErr != nil {
		_ = s.Abort()
		return nil, cookieErr
	}
	return &WebSocket{s}, nil
}
