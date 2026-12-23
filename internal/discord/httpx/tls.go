//go:build !android

package httpx

import (
	"context"
	"fmt"
	"net"
	"time"

	tls "github.com/bogdanfinn/utls"
)

const dialTimeout = 30 * time.Second

func chromeHello(websocket bool) *tls.ClientHelloSpec {
	alpn := []string{"h2", "http/1.1"}
	if websocket {
		alpn = []string{"http/1.1"}
	}
	exts := []tls.TLSExtension{
		&tls.UtlsGREASEExtension{},
		&tls.SNIExtension{},
		&tls.ExtendedMasterSecretExtension{},
		&tls.RenegotiationInfoExtension{Renegotiation: tls.RenegotiateOnceAsClient},
		&tls.SupportedCurvesExtension{Curves: []tls.CurveID{
			tls.GREASE_PLACEHOLDER, tls.X25519MLKEM768, tls.X25519, tls.CurveP256, tls.CurveP384,
		}},
		&tls.SupportedPointsExtension{SupportedPoints: []byte{0}},
		&tls.SessionTicketExtension{},
		&tls.ALPNExtension{AlpnProtocols: alpn},
		&tls.StatusRequestExtension{},
		&tls.SignatureAlgorithmsExtension{SupportedSignatureAlgorithms: []tls.SignatureScheme{
			tls.GREASE_PLACEHOLDER,
			tls.MLDSA44, tls.MLDSA65, tls.MLDSA87,
			tls.ECDSAWithP256AndSHA256, tls.PSSWithSHA256, tls.PKCS1WithSHA256,
			tls.ECDSAWithP384AndSHA384, tls.PSSWithSHA384, tls.PKCS1WithSHA384,
			tls.PSSWithSHA512, tls.PKCS1WithSHA512,
		}},
		&tls.SCTExtension{},
		&tls.KeyShareExtension{KeyShares: []tls.KeyShare{
			{Group: tls.CurveID(tls.GREASE_PLACEHOLDER), Data: []byte{0}},
			{Group: tls.X25519MLKEM768},
			{Group: tls.X25519},
		}},
		&tls.PSKKeyExchangeModesExtension{Modes: []uint8{tls.PskModeDHE}},
		&tls.SupportedVersionsExtension{Versions: []uint16{tls.GREASE_PLACEHOLDER, tls.VersionTLS13, tls.VersionTLS12}},
		&tls.UtlsCompressCertExtension{Algorithms: []tls.CertCompressionAlgo{tls.CertCompressionBrotli}},
	}
	if !websocket {
		exts = append(exts, &tls.ApplicationSettingsExtensionNew{SupportedProtocols: []string{"h2"}})
	}
	exts = append(exts,
		tls.BoringGREASEECH(),
		&tls.UtlsGREASEExtension{},
		&tls.UtlsPreSharedKeyExtension{},
	)
	return &tls.ClientHelloSpec{
		CipherSuites: []uint16{
			tls.GREASE_PLACEHOLDER,
			tls.TLS_AES_128_GCM_SHA256,
			tls.TLS_AES_256_GCM_SHA384,
			tls.TLS_CHACHA20_POLY1305_SHA256,
			tls.TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256,
			tls.TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256,
			tls.TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384,
			tls.TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384,
			tls.TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305,
			tls.TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305,
			tls.TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA,
			tls.TLS_ECDHE_RSA_WITH_AES_256_CBC_SHA,
			tls.TLS_RSA_WITH_AES_128_GCM_SHA256,
			tls.TLS_RSA_WITH_AES_256_GCM_SHA384,
			tls.TLS_RSA_WITH_AES_128_CBC_SHA,
			tls.TLS_RSA_WITH_AES_256_CBC_SHA,
		},
		CompressionMethods: []byte{0},
		Extensions:         tls.ShuffleChromeTLSExtensions(exts),
	}
}

type tlsDialer struct {
	dial     func(ctx context.Context, network, addr string) (net.Conn, error)
	sessions tls.ClientSessionCache
	config   *tls.Config
}

func newTLSDialer(dial func(ctx context.Context, network, addr string) (net.Conn, error), base *tls.Config) *tlsDialer {
	if dial == nil {
		d := &net.Dialer{Timeout: dialTimeout, KeepAlive: 45 * time.Second}
		dial = d.DialContext
	}
	return &tlsDialer{dial: dial, sessions: tls.NewLRUClientSessionCache(64), config: base}
}

func (d *tlsDialer) dialTLS(ctx context.Context, addr string, websocket bool) (*tls.UConn, error) {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, fmt.Errorf("httpx: bad address %q: %w", addr, err)
	}
	ctx, cancel := context.WithTimeout(ctx, dialTimeout)
	defer cancel()
	raw, err := d.dial(ctx, "tcp", addr)
	if err != nil {
		return nil, err
	}
	cfg := &tls.Config{ServerName: host, ClientSessionCache: d.sessions, OmitEmptyPsk: true}
	if d.config != nil {
		cfg.RootCAs = d.config.RootCAs
		cfg.InsecureSkipVerify = d.config.InsecureSkipVerify
	}
	uc := tls.UClient(raw, cfg, tls.HelloCustom, false, false, true)
	if err := uc.ApplyPreset(chromeHello(websocket)); err != nil {
		raw.Close()
		return nil, fmt.Errorf("httpx: apply client hello: %w", err)
	}
	if err := uc.HandshakeContext(ctx); err != nil {
		raw.Close()
		return nil, fmt.Errorf("httpx: tls handshake with %s: %w", addr, err)
	}
	return uc, nil
}
