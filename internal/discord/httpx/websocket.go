package httpx

import (
	"bufio"
	"bytes"
	"compress/flate"
	"context"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	stdhttp "net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gobwas/ws"
)

const maxMessageSize = 64 << 20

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

type WebSocket struct {
	conn net.Conn
	br   *bufio.Reader

	deflate         bool
	serverNoContext bool
	clientNoContext bool
	clientCompress  bool
	window          []byte
	deflater        *flate.Writer
	deflateBuf      *bytes.Buffer

	wmu       sync.Mutex
	closeOnce sync.Once
	closeSent bool
	timer     *time.Timer
}

func (c *Client) DialWebSocket(ctx context.Context, rawURL string) (*WebSocket, error) {
	u, err := url.Parse(rawURL)
	if err != nil || u.Scheme != "wss" {
		return nil, fmt.Errorf("httpx: websocket url %q: need wss", rawURL)
	}
	addr := u.Host
	if u.Port() == "" {
		addr = net.JoinHostPort(u.Hostname(), "443")
	}
	conn, err := c.dialer.dialTLS(ctx, addr, true)
	if err != nil {
		return nil, err
	}
	var nonce [16]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		conn.Close()
		return nil, fmt.Errorf("httpx: websocket key: %w", err)
	}
	key := base64.StdEncoding.EncodeToString(nonce[:])
	if dl, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(dl)
	}
	if _, err := conn.Write(c.handshake(u, key)); err != nil {
		conn.Close()
		return nil, fmt.Errorf("httpx: websocket handshake: %w", err)
	}
	br := bufio.NewReader(conn)
	resp, err := stdhttp.ReadResponse(br, nil)
	if err != nil {
		conn.Close()
		return nil, fmt.Errorf("httpx: websocket handshake: %w", err)
	}
	resp.Body.Close()
	if err := c.jar.setCookies(u, resp.Header.Values("Set-Cookie"), contextFor(u)); err != nil {
		conn.Close()
		return nil, err
	}
	if resp.StatusCode != stdhttp.StatusSwitchingProtocols {
		conn.Close()
		return nil, fmt.Errorf("httpx: websocket handshake: unexpected status %s", resp.Status)
	}
	sum := sha1.Sum([]byte(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	if resp.Header.Get("Sec-WebSocket-Accept") != base64.StdEncoding.EncodeToString(sum[:]) ||
		!strings.EqualFold(resp.Header.Get("Upgrade"), "websocket") {
		conn.Close()
		return nil, errors.New("httpx: websocket handshake: bad accept")
	}
	_ = conn.SetDeadline(time.Time{})
	w := &WebSocket{conn: conn, br: br}
	if err := w.negotiate(resp.Header.Values("Sec-WebSocket-Extensions")); err != nil {
		conn.Close()
		return nil, err
	}
	return w, nil
}

func (c *Client) handshake(u *url.URL, key string) []byte {
	path := u.RequestURI()
	var b strings.Builder
	b.WriteString("GET " + path + " HTTP/1.1\r\n")
	b.WriteString("Host: " + u.Host + "\r\n")
	b.WriteString("Connection: Upgrade\r\n")
	b.WriteString("Pragma: no-cache\r\n")
	b.WriteString("Cache-Control: no-cache\r\n")
	b.WriteString("User-Agent: " + c.id.UserAgent() + "\r\n")
	b.WriteString("Upgrade: websocket\r\n")
	b.WriteString("Origin: https://discord.com\r\n")
	b.WriteString("Sec-WebSocket-Version: 13\r\n")
	b.WriteString("Accept-Encoding: " + acceptEncoding + "\r\n")
	b.WriteString("Accept-Language: " + c.id.NetworkAcceptLanguage() + "\r\n")
	if ck := c.jar.header(u, contextFor(u)); ck != "" {
		b.WriteString("Cookie: " + ck + "\r\n")
	}
	b.WriteString("Sec-WebSocket-Key: " + key + "\r\n")
	b.WriteString("Sec-WebSocket-Extensions: permessage-deflate; client_max_window_bits\r\n")
	b.WriteString("\r\n")
	return []byte(b.String())
}

func (w *WebSocket) negotiate(exts []string) error {
	for _, line := range exts {
		for ext := range strings.SplitSeq(line, ",") {
			if err := w.applyExtension(ext); err != nil {
				return err
			}
		}
	}
	if !w.deflate {
		return nil
	}
	w.deflateBuf = new(bytes.Buffer)
	fw, err := flate.NewWriter(w.deflateBuf, flate.DefaultCompression)
	if err != nil {
		return fmt.Errorf("httpx: websocket deflate: %w", err)
	}
	w.deflater = fw
	return nil
}

func (w *WebSocket) applyExtension(ext string) error {
	params := strings.Split(ext, ";")
	if name := strings.TrimSpace(params[0]); name != "permessage-deflate" {
		return fmt.Errorf("httpx: websocket: server chose unoffered extension %q", name)
	}
	w.deflate = true
	w.clientCompress = true
	for _, p := range params[1:] {
		k, v, _ := strings.Cut(strings.TrimSpace(p), "=")
		switch k {
		case "server_no_context_takeover":
			w.serverNoContext = true
		case "client_no_context_takeover":
			w.clientNoContext = true
		case "client_max_window_bits":
			if n, err := strconv.Atoi(strings.Trim(v, `"`)); err == nil && n < 15 {
				w.clientCompress = false
			}
		}
	}
	return nil
}

func (w *WebSocket) ReadMessage() (data []byte, binary bool, err error) {
	var msg []byte
	var compressed bool
	var op ws.OpCode
	for {
		h, err := ws.ReadHeader(w.br)
		if err != nil {
			return nil, false, err
		}
		if h.Length > maxMessageSize || int64(len(msg))+h.Length > maxMessageSize {
			w.conn.Close()
			return nil, false, errors.New("httpx: websocket message too large")
		}
		payload := make([]byte, h.Length)
		if _, err := io.ReadFull(w.br, payload); err != nil {
			return nil, false, err
		}
		if h.Masked {
			ws.Cipher(payload, h.Mask, 0)
		}
		switch {
		case h.OpCode == ws.OpClose:
			return nil, false, w.handleClose(payload)
		case h.OpCode == ws.OpPing:
			if err := w.writeFrame(ws.OpPong, payload, false); err != nil {
				return nil, false, err
			}
			continue
		case h.OpCode == ws.OpPong:
			continue
		case h.OpCode != ws.OpContinuation:
			op = h.OpCode
			compressed = w.deflate && h.Rsv1()
			msg = payload
		default:
			msg = append(msg, payload...)
		}
		if !h.Fin {
			continue
		}
		if compressed {
			if msg, err = w.inflate(msg); err != nil {
				return nil, false, err
			}
		}
		return msg, op == ws.OpBinary, nil
	}
}

func (w *WebSocket) inflate(p []byte) ([]byte, error) {
	src := io.MultiReader(bytes.NewReader(p), bytes.NewReader([]byte{0x00, 0x00, 0xff, 0xff, 0x01, 0x00, 0x00, 0xff, 0xff}))
	r := flate.NewReaderDict(src, w.window)
	defer r.Close()
	out, err := io.ReadAll(io.LimitReader(r, maxMessageSize+1))
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return nil, fmt.Errorf("httpx: websocket inflate: %w", err)
	}
	if len(out) > maxMessageSize {
		return nil, errors.New("httpx: websocket message too large")
	}
	if !w.serverNoContext {
		w.window = append(w.window, out...)
		if len(w.window) > 32<<10 {
			w.window = append([]byte(nil), w.window[len(w.window)-32<<10:]...)
		}
	}
	return out, nil
}

func (w *WebSocket) handleClose(payload []byte) error {
	ce := &CloseError{}
	if len(payload) >= 2 {
		code, reason := ws.ParseCloseFrameData(payload)
		ce.Code, ce.Reason = int(code), reason
	}
	w.wmu.Lock()
	sent := w.closeSent
	w.wmu.Unlock()
	if !sent {
		var body []byte
		if ce.Code != 0 {
			body = ws.NewCloseFrameBody(ws.StatusCode(ce.Code), "")
		}
		_ = w.writeFrame(ws.OpClose, body, false)
	}
	w.conn.Close()
	return ce
}

func (w *WebSocket) WriteMessage(data []byte, binary bool) error {
	op := ws.OpText
	if binary {
		op = ws.OpBinary
	}
	return w.writeFrame(op, data, true)
}

func (w *WebSocket) writeFrame(op ws.OpCode, data []byte, compressible bool) error {
	w.wmu.Lock()
	defer w.wmu.Unlock()
	if w.closeSent {
		return net.ErrClosed
	}
	var rsv byte
	if compressible && w.deflate && w.clientCompress {
		w.deflateBuf.Reset()
		if w.clientNoContext {
			w.deflater.Reset(w.deflateBuf)
		}
		if _, err := w.deflater.Write(data); err != nil {
			return err
		}
		if err := w.deflater.Flush(); err != nil {
			return err
		}
		data = bytes.TrimSuffix(w.deflateBuf.Bytes(), []byte{0x00, 0x00, 0xff, 0xff})
		rsv = ws.Rsv(true, false, false)
	}
	payload := append([]byte(nil), data...)
	h := ws.Header{Fin: true, Rsv: rsv, OpCode: op, Masked: true, Mask: ws.NewMask(), Length: int64(len(payload))}
	ws.Cipher(payload, h.Mask, 0)
	var buf bytes.Buffer
	if err := ws.WriteHeader(&buf, h); err != nil {
		return err
	}
	buf.Write(payload)
	if op == ws.OpClose {
		w.closeSent = true
	}
	_, err := w.conn.Write(buf.Bytes())
	return err
}

func (w *WebSocket) Abort() error { return w.conn.Close() }

func (w *WebSocket) Close(code int, reason string) error {
	var err error
	w.closeOnce.Do(func() {
		var body []byte
		if code != 0 {
			body = ws.NewCloseFrameBody(ws.StatusCode(code), reason)
		}
		err = w.writeFrame(ws.OpClose, body, false)
		w.timer = time.AfterFunc(closeTimeout, func() { w.conn.Close() })
	})
	return err
}
