package androidhost

import (
	"context"
	"net"
	"net/http"
	"strconv"
)

type SocketClosed struct {
	Code   int
	Reason string
}

func (e *SocketClosed) Error() string {
	return "socket closed with " + strconv.Itoa(e.Code) + " " + strconv.Quote(e.Reason)
}

type Socket struct{ call *networkCall }

func (n *Network) Dial(ctx context.Context, url string, headers [][2]string) (*Socket, int, http.Header, error) {
	c, head, err := n.start(ctx, NetworkRequest{Socket: true, URL: url, Headers: headers})
	if err != nil {
		return nil, 0, nil, err
	}
	return &Socket{c}, head.Status, head.header(), nil
}

func (s *Socket) ReadMessage() (data []byte, binary bool, err error) {
	select {
	case m := <-s.call.messages:
		return m.data, m.binary, nil
	case <-s.call.ended:
		return nil, false, s.call.err
	}
}

func (s *Socket) WriteMessage(data []byte, binary bool) error {
	if !s.call.network.host.Send(s.call.id, data, binary) {
		return net.ErrClosed
	}
	return nil
}

func (s *Socket) Shut(code int, reason string) error {
	return s.call.network.host.Shut(s.call.id, code, reason)
}

func (s *Socket) Abort() error {
	s.call.cancel(net.ErrClosed)
	return nil
}

func (n *Network) Message(id int64, data []byte, binary bool) {
	c := n.lookup(id)
	if c == nil {
		return
	}
	select {
	case c.messages <- networkMessage{data, binary}:
	case <-c.ended:
	}
}
