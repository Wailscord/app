package drawing

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"errors"
	"net/netip"
	"net/url"
	"slices"
	"sync"
	"time"

	"github.com/quic-go/quic-go"
	"github.com/quic-go/quic-go/http3"
	"github.com/quic-go/webtransport-go"

	"github.com/Wailscord/app/sdk/snowflake"
)

type pins [][sha256.Size]byte

type approval struct {
	token string
	pins  pins
}

func parseGrant(raw json.RawMessage) (approval, bool) {
	var grant struct {
		Token        string `json:"token"`
		Certificates []struct {
			Algorithm string `json:"algorithm"`
			Hash      string `json:"hash"`
		} `json:"certificates"`
	}
	if len(raw) > 16<<10 || jsonv2.Unmarshal(raw, &grant) != nil || len(grant.Certificates) == 0 || len(grant.Certificates) > 16 {
		return approval{}, false
	}
	if len(grant.Token) == 0 || len(grant.Token) > 4096 {
		return approval{}, false
	}
	for _, c := range grant.Token {
		if c < '!' || c > '~' {
			return approval{}, false
		}
	}
	hashes := make(pins, len(grant.Certificates))
	encoding := base64.StdEncoding.Strict()
	for i, cert := range grant.Certificates {
		if cert.Algorithm != "sha-256" || len(cert.Hash) != encoding.EncodedLen(sha256.Size) || cert.Hash[len(cert.Hash)-1] != '=' {
			return approval{}, false
		}
		n, err := encoding.Decode(hashes[i][:], []byte(cert.Hash))
		if err != nil || n != sha256.Size {
			return approval{}, false
		}
	}
	return approval{token: grant.Token, pins: hashes}, true
}

var errCertificate = errors.New("invalid drawing server certificate")

func (p pins) verify(state tls.ConnectionState) error {
	if len(state.PeerCertificates) == 0 {
		return errCertificate
	}
	leaf := state.PeerCertificates[0]
	key, ok := leaf.PublicKey.(*ecdsa.PublicKey)
	if leaf.Version != 3 || !ok || key.Curve != elliptic.P256() {
		return errCertificate
	}
	now := time.Now()
	if now.Before(leaf.NotBefore) || now.After(leaf.NotAfter) || leaf.NotAfter.Sub(leaf.NotBefore) > 14*24*time.Hour {
		return errCertificate
	}
	if !slices.Contains(p, sha256.Sum256(leaf.Raw)) {
		return errCertificate
	}
	return nil
}

func validAddress(address netip.AddrPort) bool {
	ip := address.Addr()
	return address.Port() != 0 && ip.Zone() == "" && ip.IsGlobalUnicast() && !ip.IsPrivate()
}

func Run(ctx context.Context, address netip.AddrPort, grant json.RawMessage, local snowflake.ID, ready func(), send <-chan Outgoing, receive func(Key, Event)) {
	if ctx.Err() != nil || !validAddress(address) || local == 0 || local == broadcast {
		return
	}
	a, ok := parseGrant(grant)
	if !ok {
		return
	}
	a.run(ctx, address, local, ready, send, receive)
}

func (a approval) run(ctx context.Context, address netip.AddrPort, local snowflake.ID, ready func(), send <-chan Outgoing, receive func(Key, Event)) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	transport := webtransport.Transport{
		TLSClientConfig: &tls.Config{
			NextProtos:         []string{http3.NextProtoH3},
			InsecureSkipVerify: true,
			VerifyConnection:   a.pins.verify,
		},
		QUICConfig: &quic.Config{
			EnableDatagrams:                  true,
			EnableStreamResetPartialDelivery: true,
			KeepAlivePeriod:                  10 * time.Second,
		},
		DialAddr: dial,
	}
	endpoint := "https://" + address.String() + "/?token=" + url.QueryEscape(a.token)
	_, session, err := transport.Dial(ctx, endpoint, nil)
	defer transport.Close()
	if err != nil {
		return
	}
	defer session.CloseWithError(0, "")
	if ctx.Err() != nil || session.Context().Err() != nil {
		return
	}
	ready()
	var wg sync.WaitGroup
	wg.Go(func() {
		defer cancel()
		writePoints(ctx, session, local, send)
	})
	for {
		b, err := session.ReceiveDatagram(ctx)
		if err != nil || ctx.Err() != nil {
			break
		}
		if key, event, ok := decode(b, local); ok {
			receive(key, event)
		}
	}
	cancel()
	wg.Wait()
}

func dial(ctx context.Context, addr string, tlsConfig *tls.Config, config *quic.Config) (*quic.Conn, error) {
	conn, err := quic.DialAddr(ctx, addr, tlsConfig, config)
	if err != nil {
		return nil, err
	}
	context.AfterFunc(ctx, func() {
		conn.CloseWithError(quic.ApplicationErrorCode(http3.ErrCodeNoError), "")
	})
	return conn, nil
}

func writePoints(ctx context.Context, session *webtransport.Session, local snowflake.ID, send <-chan Outgoing) {
	var buf [maxSize]byte
	for {
		select {
		case <-ctx.Done():
			return
		case <-session.Context().Done():
			return
		case out, ok := <-send:
			if !ok {
				return
			}
			b := encode(&buf, local, out.Key, out.Point)
			if b == nil || out.Valid == nil || !out.Valid() {
				continue
			}
			if ctx.Err() != nil || session.SendDatagram(b) != nil {
				return
			}
		}
	}
}
