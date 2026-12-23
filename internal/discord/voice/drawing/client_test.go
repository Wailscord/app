package drawing

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"math/big"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/quic-go/quic-go/http3"
	"github.com/quic-go/webtransport-go"
)

func TestVoiceEndpoint(t *testing.T) {
	for _, addr := range []string{"192.0.2.1:50000", "[2001:db8::1]:50000"} {
		if !validAddress(netip.MustParseAddrPort(addr)) {
			t.Errorf("rejected endpoint %s", addr)
		}
	}
	for _, addr := range []string{
		"192.0.2.1:0", "0.0.0.0:80", "127.0.0.1:443", "169.254.169.254:80", "10.0.0.1:80", "224.0.0.1:443",
		"[::]:443", "[::1]:443", "[::ffff:127.0.0.1]:443", "[fc00::1]:443", "[fe80::1]:443", "[2001:db8::1%en0]:443",
	} {
		if validAddress(netip.MustParseAddrPort(addr)) {
			t.Errorf("accepted endpoint %s", addr)
		}
	}
}

func TestRejectGrant(t *testing.T) {
	const cert = `{"algorithm":"sha-256","hash":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="}`
	const grant = `{"token":"grant","certificates":[` + cert + `]}`
	for name, raw := range map[string]string{
		"malformed":       `{`,
		"no token":        `{"certificates":[` + cert + `]}`,
		"empty token":     strings.Replace(grant, "grant", "", 1),
		"control":         strings.Replace(grant, "grant", `x\r\n`, 1),
		"duplicate token": strings.Replace(grant, `"token":`, `"token":"x","token":`, 1),
		"long token":      strings.Replace(grant, "grant", strings.Repeat("x", 4097), 1),
		"too large":       strings.Repeat(" ", 16<<10) + grant,
		"no pins":         `{"token":"x"}`,
		"empty pins":      `{"token":"x","certificates":[]}`,
		"too many pins":   strings.Replace(grant, cert, strings.Repeat(cert+",", 16)+cert, 1),
		"mixed pins":      strings.Replace(grant, cert, cert+`,{}`, 1),
		"wrong algorithm": strings.Replace(grant, "sha-256", "sha-1", 1),
		"short hash":      strings.Replace(grant, "AAAA", "", 1),
		"long hash":       strings.Replace(grant, "=", "A", 1),
		"bad base64":      strings.Replace(grant, "AA", "!!", 1),
		"noncanonical":    strings.Replace(grant, "A=", "B=", 1),
	} {
		if _, ok := parseGrant(json.RawMessage(raw)); ok {
			t.Errorf("accepted %s", name)
		}
	}
}

func testCertificate(t *testing.T) tls.Certificate {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	template := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		NotBefore:    now.Add(-time.Hour),
		NotAfter:     now.Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	leaf, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key, Leaf: leaf}
}

func TestPinnedLeafOnly(t *testing.T) {
	leaf := testCertificate(t).Leaf
	other := testCertificate(t).Leaf
	allowed := pins{sha256.Sum256(other.Raw), sha256.Sum256(leaf.Raw)}
	state := tls.ConnectionState{PeerCertificates: []*x509.Certificate{leaf, other}}
	if allowed.verify(state) != nil {
		t.Fatal("rejected second matching pin")
	}
	if allowed[:1].verify(state) == nil || allowed.verify(tls.ConnectionState{}) == nil || pins(nil).verify(state) == nil {
		t.Fatal("accepted missing or unpinned leaf")
	}
	leaf.NotAfter = leaf.NotBefore.Add(14 * 24 * time.Hour)
	if allowed.verify(state) != nil {
		t.Fatal("rejected exactly fourteen days")
	}
	for name, change := range map[string]func(*x509.Certificate){
		"old version": func(c *x509.Certificate) { c.Version = 2 },
		"RSA":         func(c *x509.Certificate) { c.PublicKey = new(rsa.PublicKey) },
		"P-384":       func(c *x509.Certificate) { c.PublicKey = &ecdsa.PublicKey{Curve: elliptic.P384()} },
		"expired":     func(c *x509.Certificate) { c.NotAfter = time.Now().Add(-time.Minute) },
		"future":      func(c *x509.Certificate) { c.NotBefore = time.Now().Add(time.Minute) },
		"too long":    func(c *x509.Certificate) { c.NotAfter = c.NotAfter.Add(time.Second) },
	} {
		cert := *leaf
		change(&cert)
		state.PeerCertificates[0] = &cert
		if allowed.verify(state) == nil {
			t.Errorf("accepted %s leaf despite a matching pin", name)
		}
	}
}

const loopbackToken = "one+two&three=#four?"

func loopback(t *testing.T, handler func(*webtransport.Server, http.ResponseWriter, *http.Request)) (netip.AddrPort, approval) {
	t.Helper()
	cert := testCertificate(t)
	digest := sha256.Sum256(cert.Leaf.Raw)
	grant := `{"token":"` + loopbackToken + `","certificates":[{"algorithm":"sha-256","hash":"` + base64.StdEncoding.EncodeToString(digest[:]) + `"}]}`
	a, ok := parseGrant(json.RawMessage(grant))
	if !ok {
		t.Fatal("rejected loopback grant")
	}
	socket, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	server := &webtransport.Server{H3: &http3.Server{
		TLSConfig: &tls.Config{Certificates: []tls.Certificate{cert}, NextProtos: []string{http3.NextProtoH3}},
	}}
	server.H3.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handler(server, w, r)
	})
	done := make(chan struct{})
	go func() {
		defer close(done)
		server.Serve(socket)
	}()
	t.Cleanup(func() {
		server.Close()
		socket.Close()
		<-done
	})
	return socket.LocalAddr().(*net.UDPAddr).AddrPort(), a
}

func TestLoopbackDrawing(t *testing.T) {
	deadline, stop := context.WithTimeout(t.Context(), 5*time.Second)
	defer stop()
	ctx, cancel := context.WithCancel(deadline)
	defer cancel()
	peers := make(chan *webtransport.Session, 1)
	addr, a := loopback(t, func(s *webtransport.Server, w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if r.URL.Path != "/" || len(q) != 1 || q.Get("token") != loopbackToken || r.Header.Get("Origin") != "" {
			t.Error("invalid CONNECT request")
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		peer, err := s.Upgrade(w, r)
		if err != nil {
			t.Error("loopback upgrade failed")
			return
		}
		peers <- peer
		<-peer.Context().Done()
	})
	ready := make(chan struct{})
	send := make(chan Outgoing, 3)
	received := make(chan Event, 2)
	done := make(chan struct{})
	go func() {
		defer close(done)
		a.run(ctx, addr, senderID, func() { close(ready) }, send, func(k Key, event Event) {
			if k != share {
				t.Error("wrong share")
			}
			select {
			case received <- event:
			case <-ctx.Done():
			}
		})
	}()
	select {
	case <-ready:
	case <-done:
		t.Fatal("session failed before ready")
	case <-deadline.Done():
		t.Fatal("session did not connect")
	}
	var peer *webtransport.Session
	select {
	case peer = <-peers:
	case <-deadline.Done():
		t.Fatal("server did not accept session")
	}
	stale := growingStamp()
	stale.Sequence = 1
	send <- Outgoing{Key: share, Point: stale}
	send <- Outgoing{Key: share, Point: stale, Valid: func() bool { return false }}
	send <- Outgoing{Key: share, Point: growingStamp(), Valid: func() bool { return true }}
	b, err := peer.ReceiveDatagram(ctx)
	if err != nil || !bytes.Equal(b, stampPacket(t)) {
		t.Fatal("expected only the approved stamp, attributed to the local user")
	}
	binary.BigEndian.PutUint64(b[8:], uint64(peerID))
	b[16] = 0
	if err := peer.SendDatagram(b); err != nil {
		t.Fatal("failed to send non-drawing packet")
	}
	b[16] = 2
	if err := peer.SendDatagram(b); err != nil {
		t.Fatal("failed to send drawing")
	}
	select {
	case event := <-received:
		if event.SenderID != peerID || event.Sequence != growingStamp().Sequence || event.Emoji == nil || event.Emoji.ID != customID {
			t.Fatalf("unexpected drawing: %+v", event)
		}
	case <-deadline.Done():
		t.Fatal("drawing was not received")
	}
	cancel()
	select {
	case <-done:
	case <-deadline.Done():
		t.Fatal("session blocked after cancellation")
	}
	select {
	case <-peer.Context().Done():
	case <-deadline.Done():
		t.Fatal("server session left open")
	}
}

func TestCancelDuringConnect(t *testing.T) {
	deadline, stop := context.WithTimeout(t.Context(), 5*time.Second)
	defer stop()
	ctx, cancel := context.WithCancel(deadline)
	defer cancel()
	started := make(chan struct{})
	addr, a := loopback(t, func(_ *webtransport.Server, _ http.ResponseWriter, r *http.Request) {
		close(started)
		select {
		case <-r.Context().Done():
		case <-deadline.Done():
		}
	})
	done := make(chan struct{})
	go func() {
		defer close(done)
		a.run(ctx, addr, senderID, func() { t.Error("reported ready before CONNECT response") }, nil, nil)
	}()
	select {
	case <-started:
	case <-deadline.Done():
		t.Fatal("CONNECT request not received")
	}
	cancel()
	select {
	case <-done:
	case <-deadline.Done():
		t.Fatal("CONNECT read blocked after cancellation")
	}
}

func TestWrongPinPreventsConnect(t *testing.T) {
	addr, a := loopback(t, func(_ *webtransport.Server, w http.ResponseWriter, _ *http.Request) {
		t.Error("sent grant to server with the wrong leaf")
		w.WriteHeader(http.StatusForbidden)
	})
	a.pins[0][0] ^= 1
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	a.run(ctx, addr, senderID, func() { t.Error("accepted wrong certificate") }, nil, nil)
	if ctx.Err() != nil {
		t.Fatal("waited for timeout instead of rejecting certificate")
	}
}
