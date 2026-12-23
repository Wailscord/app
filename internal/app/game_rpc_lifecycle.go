package app

import (
	"encoding/json"
	"time"
)

func (client *gameRPCClient) revokeOAuth() {
	client.cancel()
	go func() {
		if client.webSocket != nil {
			_ = client.webSocket.Close(4003, "Token revoked")
		} else if client.conn != nil {
			_ = client.write(2, map[string]any{"code": 4003, "message": "Token revoked"})
			client.close()
		}
	}()
}

func (client *gameRPCClient) clearAuthenticationLocked() {
	client.authentication++
	client.authenticated, client.subscribed, client.token = false, false, ""
	client.joinID, client.joining = "", false
	client.expires = time.Time{}
	if client.stopOAuth != nil {
		client.stopOAuth()
		client.stopOAuth = nil
	}
	if client.expiration != nil {
		client.expiration.Stop()
		client.expiration = nil
	}
}

func (client *gameRPCClient) close() {
	if client.webSocket != nil {
		client.webSocket.CloseNow()
	} else if client.conn != nil {
		client.conn.Close()
	}
}

func (client *gameRPCClient) cleanup() {
	client.cancel()
	client.close()
	client.server.mu.Lock()
	delete(client.server.clients, client)
	client.clearAuthenticationLocked()
	client.server.mu.Unlock()
	client.server.core.emit("app:game-applications", nil)
}

func (client *gameRPCClient) queue(raw []byte) bool {
	var request gameRPCRequest
	if json.Unmarshal(raw, &request) != nil || len(request.Nonce) > 256 || len(request.Command) > 80 || len(request.Event) > 128 || len(request.Args.AccessToken) > 8192 {
		return false
	}
	select {
	case client.requests <- request:
		return true
	default:
		return false
	}
}

func (client *gameRPCClient) expireAt(expires time.Time) {
	client.authentication++
	generation := client.authentication
	client.expiration = time.AfterFunc(time.Until(expires), func() {
		client.server.mu.Lock()
		if generation != client.authentication {
			client.server.mu.Unlock()
			return
		}
		client.clearAuthenticationLocked()
		client.server.mu.Unlock()
		client.server.core.emit("app:game-applications", nil)
	})
}
