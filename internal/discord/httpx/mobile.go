package httpx

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Wailscord/app/internal/androidhost"
)

const closeNormal = 1000

type mobile struct{ network *androidhost.Network }

func (m *mobile) headers(s headerSpec) []field {
	fields := make([]field, 0, len(s.author)+2)
	for _, f := range s.author {
		name := strings.ToLower(f.name)
		if name != "accept-language" && !slices.Contains(browserControlled, name) {
			fields = append(fields, f)
		}
	}
	if s.cookie != "" {
		fields = append(fields, field{"Cookie", s.cookie})
	}
	if s.rangeHeader != "" {
		fields = append(fields, field{"Range", s.rangeHeader})
	}
	return fields
}

func (m *mobile) roundTrip(ctx context.Context, method string, u *url.URL, fields []field, body io.Reader) (*http.Response, error) {
	r := androidhost.NetworkRequest{
		Method: method, URL: u.String(), Body: body, Headers: make([][2]string, len(fields)),
		Cache:  u.Host == "discord.com",
		Upload: body != nil || method == http.MethodPost || method == http.MethodPut || method == http.MethodPatch,
	}
	for i, f := range fields {
		r.Headers[i] = [2]string{f.name, f.value}
		r.Cache = r.Cache && f.name != "Range"
	}
	switch b := body.(type) {
	case nil:
	case *io.LimitedReader:
		r.Length = b.N
	case interface{ Len() int }:
		r.Length = int64(b.Len())
	default:
		r.Length = -1
	}
	resp, err := m.network.Do(ctx, r)
	if err != nil {
		return nil, err
	}
	resp.Request = &http.Request{Method: method, URL: u}
	return resp, nil
}

func (m *mobile) plain(Options) http.RoundTripper { return mobilePlain{m} }

type mobilePlain struct{ *mobile }

func (m mobilePlain) RoundTrip(r *http.Request) (*http.Response, error) {
	fields := m.headers(headerSpec{rangeHeader: r.Header.Get("Range")})
	return m.roundTrip(r.Context(), r.Method, r.URL, fields, r.Body)
}

func (m *mobile) dial(ctx context.Context, u *url.URL, cookie string) (socket, http.Header, error) {
	target := *u
	target.Scheme = "https"
	var headers [][2]string
	if cookie != "" {
		headers = append(headers, [2]string{"Cookie", cookie})
	}
	if strings.HasSuffix(u.Hostname(), ".discord.gg") {
		headers = append(headers, [2]string{"Origin", "https://discord.com"})
	} else {
		headers = append(headers, [2]string{"origin", "https://" + u.Host})
	}
	s, status, header, err := m.network.Dial(ctx, target.String(), headers)
	if err != nil {
		return nil, nil, fmt.Errorf("httpx: websocket handshake: %w", err)
	}
	if status != http.StatusSwitchingProtocols {
		_ = s.Abort()
		return nil, header, fmt.Errorf("httpx: websocket handshake: unexpected status %d", status)
	}
	return &mobileSocket{Socket: s}, header, nil
}

type mobileSocket struct {
	*androidhost.Socket
	closeOnce sync.Once
}

func (s *mobileSocket) ReadMessage() (data []byte, binary bool, err error) {
	data, binary, err = s.Socket.ReadMessage()
	if closed, ok := errors.AsType[*androidhost.SocketClosed](err); ok {
		err = &CloseError{Code: closed.Code, Reason: closed.Reason}
	}
	return data, binary, err
}

func (s *mobileSocket) Close(code int, reason string) error {
	var err error
	s.closeOnce.Do(func() {
		if code == 0 {
			code = closeNormal
		}
		err = s.Shut(code, reason)
		time.AfterFunc(closeTimeout, func() { _ = s.Abort() })
	})
	return err
}
