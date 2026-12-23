package session

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"regexp"
	"sync/atomic"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
)

const RemoteAuthURL = "wss://remote-auth-gateway.discord.gg/?v=2"

type RemoteAuthUser struct {
	ID            string  `json:"id"`
	Discriminator string  `json:"discriminator"`
	Avatar        *string `json:"avatar"`
	Username      string  `json:"username"`
}

type RemoteAuthEvent struct {
	Prompt string          `json:"prompt,omitempty"`
	Panel  string          `json:"panel"`
	Stage  string          `json:"stage"`
	URL    string          `json:"url,omitempty"`
	User   *RemoteAuthUser `json:"user,omitempty"`
}

var userRecord = regexp.MustCompile(`^(\d+):(\d{1,4}):([a-zA-Z0-9_]+):(.*)$`)

type remoteAuth struct {
	s            *Session
	ws           *httpx.WebSocket
	key          *rsa.PrivateKey
	spki         []byte
	publish      func(RemoteAuthEvent)
	authenticate func(string) error
}

func (s *Session) RunRemoteAuth(ctx context.Context, publish func(RemoteAuthEvent), authenticate func(string) error) error {
	ws, err := s.http.DialWebSocket(ctx, RemoteAuthURL)
	if err != nil {
		return fmt.Errorf("dial remote auth: %w", err)
	}
	defer ws.Close(1000, "")
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return err
	}
	spki, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	if err != nil {
		return err
	}
	ra := &remoteAuth{s: s, ws: ws, key: key, spki: spki, publish: publish, authenticate: authenticate}
	if err := ra.send(map[string]any{"op": "init", "encoded_public_key": base64.StdEncoding.EncodeToString(spki)}); err != nil {
		return err
	}
	stop := context.AfterFunc(ctx, func() { ws.Close(1000, "") })
	defer stop()
	return ra.loop(ctx)
}

func (ra *remoteAuth) send(v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return ra.ws.WriteMessage(b, false)
}

type remoteAuthMessage struct {
	Op                   string `json:"op"`
	HeartbeatInterval    int    `json:"heartbeat_interval"`
	EncryptedNonce       string `json:"encrypted_nonce"`
	Fingerprint          string `json:"fingerprint"`
	EncryptedUserPayload string `json:"encrypted_user_payload"`
	Ticket               string `json:"ticket"`
}

func (ra *remoteAuth) loop(ctx context.Context) error {
	var acked atomic.Bool
	acked.Store(true)
	hbCtx, stopHB := context.WithCancel(ctx)
	defer stopHB()
	for {
		data, _, err := ra.ws.ReadMessage()
		if err != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			return err
		}
		var m remoteAuthMessage
		if err := json.Unmarshal(data, &m); err != nil {
			ra.s.log.Debug("remote auth sent a malformed message", "err", err)
			continue
		}
		switch m.Op {
		case "hello":
			if interval := time.Duration(m.HeartbeatInterval) * time.Millisecond; interval > 0 {
				go ra.heartbeat(hbCtx, interval, &acked)
			}
		case "heartbeat_ack":
			acked.Store(true)
		default:
			done, err := ra.handle(ctx, m)
			if done || err != nil {
				return err
			}
		}
	}
}

func (ra *remoteAuth) heartbeat(ctx context.Context, interval time.Duration, acked *atomic.Bool) {
	jitter, err := rand.Int(rand.Reader, big.NewInt(int64(interval)))
	if err != nil {
		jitter = big.NewInt(0)
	}
	wait := time.Duration(jitter.Int64())
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = interval
		if !acked.Swap(false) {
			ra.ws.Close(1000, "")
			return
		}
		if err := ra.send(map[string]any{"op": "heartbeat"}); err != nil {
			ra.s.log.Debug("remote auth heartbeat", "err", err)
			return
		}
	}
}

func (ra *remoteAuth) handle(ctx context.Context, m remoteAuthMessage) (done bool, err error) {
	switch m.Op {
	case "nonce_proof":
		nonce, err := ra.decrypt(m.EncryptedNonce)
		if err != nil {
			return true, err
		}
		return false, ra.send(map[string]any{"op": "nonce_proof", "nonce": base64.RawURLEncoding.EncodeToString(nonce)})
	case "pending_remote_init":
		sum := sha256.Sum256(ra.spki)
		fp := base64.RawURLEncoding.EncodeToString(sum[:])
		if fp != m.Fingerprint {
			return true, errors.New("remote auth fingerprint mismatch")
		}
		ra.publish(RemoteAuthEvent{Stage: "qr", URL: "https://discord.com/ra/" + fp})
	case "pending_ticket":
		plain, err := ra.decrypt(m.EncryptedUserPayload)
		if err != nil {
			return true, err
		}
		g := userRecord.FindStringSubmatch(string(plain))
		if g == nil {
			return true, errors.New("invalid encoded user record")
		}
		u := &RemoteAuthUser{ID: g[1], Discriminator: g[2], Username: g[4]}
		if g[3] != "0" {
			u.Avatar = &g[3]
		}
		ra.publish(RemoteAuthEvent{Stage: "scanned", User: u})
	case "pending_login":
		return true, ra.login(ctx, m.Ticket)
	case "cancel":
		ra.publish(RemoteAuthEvent{Stage: "cancelled"})
		return true, nil
	}
	return false, nil
}

func (ra *remoteAuth) login(ctx context.Context, ticket string) error {
	raw, err := ra.s.rest.RemoteAuthLogin(ctx, ticket)
	if err != nil {
		return err
	}
	var body struct {
		EncryptedToken string `json:"encrypted_token"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		return err
	}
	token, err := ra.decrypt(body.EncryptedToken)
	if err != nil {
		return err
	}
	if err := ra.authenticate(string(token)); err != nil {
		return err
	}
	ra.publish(RemoteAuthEvent{Stage: "done"})
	return nil
}

func (ra *remoteAuth) decrypt(b64 string) ([]byte, error) {
	ct, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return nil, err
	}
	return rsa.DecryptOAEP(sha256.New(), nil, ra.key, ct, nil)
}
