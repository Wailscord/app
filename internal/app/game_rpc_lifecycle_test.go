package app

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net"
	"testing"
	"testing/synctest"
	"time"
)

func TestGameRPCRevokedClose(t *testing.T) {
	local, remote := net.Pipe()
	defer remote.Close()
	defer local.Close()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	client := &gameRPCClient{ctx: ctx, cancel: cancel, conn: local}
	if err := remote.SetReadDeadline(time.Now().Add(2 * time.Second)); err != nil {
		t.Fatal(err)
	}
	client.revokeOAuth()
	if ctx.Err() == nil {
		t.Fatal("an in-flight command remained live while the peer was not reading")
	}
	var header [8]byte
	if _, err := io.ReadFull(remote, header[:]); err != nil {
		t.Fatal(err)
	}
	length := binary.LittleEndian.Uint32(header[4:])
	if binary.LittleEndian.Uint32(header[:4]) != 2 || length > 128 {
		t.Fatal("expected an IPC CLOSE frame")
	}
	body := make([]byte, length)
	if _, err := io.ReadFull(remote, body); err != nil {
		t.Fatal(err)
	}
	var close struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	}
	if json.Unmarshal(body, &close) != nil || close.Code != 4003 || close.Message != "Token revoked" {
		t.Fatal("wrong revocation reason")
	}
	if err := client.write(1, "stale"); !errors.Is(err, context.Canceled) {
		t.Fatal("a pending response could still reach a revoked socket")
	}
	if _, err := remote.Read(header[:]); !errors.Is(err, io.EOF) {
		t.Fatal("revoked transport stayed open")
	}
}

func TestGameRPCPlayingIdentity(t *testing.T) {
	server := &gameRPCServer{clients: map[*gameRPCClient]struct{}{}}
	client := joinSubscriber(t, server)
	client.joinID = ""
	if !client.authenticatedForLocked(42) || client.authenticatedForLocked(43) {
		t.Fatal("running status must match the authenticated game, even without subscriptions")
	}
	client.clearAuthenticationLocked()
	if client.authenticatedForLocked(42) {
		t.Fatal("the public handshake outlived its credential")
	}
	client = joinSubscriber(t, server)
	client.expires = time.Now()
	if client.authenticatedForLocked(42) {
		t.Fatal("expired credential still marked a game as running")
	}
	client = joinSubscriber(t, server)
	client.cancel()
	if client.authenticatedForLocked(42) {
		t.Fatal("revoked connection still marked a game as running")
	}
}

func TestGameRPCAuthenticationLifetime(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		client := &gameRPCClient{server: &gameRPCServer{core: &Core{}}}
		retired := 0
		authenticate := func(token string, d time.Duration) {
			client.token, client.authenticated, client.subscribed = token, true, true
			client.stopOAuth = func() { retired++ }
			client.expires = time.Now().Add(d)
			client.expireAt(client.expires)
		}
		client.server.mu.Lock()
		authenticate("old", time.Minute)
		client.clearAuthenticationLocked()
		if client.subscribed || client.token != "" || retired != 1 {
			t.Fatal("reauthentication retained an old subscription")
		}
		authenticate("new", 2*time.Minute)
		client.server.mu.Unlock()
		time.Sleep(90 * time.Second)
		synctest.Wait()
		client.server.mu.Lock()
		live := client.authenticated && client.subscribed && client.token == "new"
		client.server.mu.Unlock()
		if !live {
			t.Fatal("old expiry invalidated the replacement login")
		}
		time.Sleep(time.Minute)
		synctest.Wait()
		client.server.mu.Lock()
		defer client.server.mu.Unlock()
		if client.authenticated || client.subscribed || client.token != "" || retired != 2 {
			t.Fatal("expired credential kept a subscription or revocation callback")
		}
	})
}
