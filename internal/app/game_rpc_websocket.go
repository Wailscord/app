package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/coder/websocket"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

func fetchGameRPCApplication(ctx context.Context, rc *rest.Client, id snowflake.ID) (*gameApplicationMetadata, error) {
	raw, err := rc.Do(ctx, http.MethodGet, "/oauth2/applications/"+id.String()+"/rpc", nil, nil)
	if err != nil {
		return nil, err
	}
	var application gameApplicationMetadata
	if json.Unmarshal(raw, &application) != nil || application.ID != id || application.Name == "" {
		return nil, errors.New("invalid RPC application")
	}
	return &application, nil
}

func validGameRPCOrigin(origin string, allowed []string) bool {
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.Scheme != "https" && u.Scheme != "http" {
		return false
	}
	for _, candidate := range allowed {
		if origin == candidate {
			return true
		}
	}
	return false
}

func (server *gameRPCServer) startWebSocket() error {
	var listener net.Listener
	var err error
	for port := 6463; port < 6473; port++ {
		listener, err = net.Listen("tcp4", "127.0.0.1:"+strconv.Itoa(port))
		if err == nil {
			server.port = port
			break
		}
	}
	if listener == nil {
		return fmt.Errorf("listen for game RPC WebSocket: %w", err)
	}
	server.http = &http.Server{Handler: server, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 2 * time.Minute, MaxHeaderBytes: 16 * 1024}
	context.AfterFunc(server.ctx, func() { server.http.Close() })
	go func() {
		if err := server.http.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			server.core.log.Warn("game RPC WebSocket stopped", "err", err)
		}
	}()
	return nil
}

func (server *gameRPCServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/rpc" {
		server.serveBrowserLogin(w, r)
		return
	}
	if r.Method != http.MethodGet || r.URL.Path != "/" || r.URL.Query().Get("v") != "1" || r.URL.Query().Get("encoding") != "" && r.URL.Query().Get("encoding") != "json" {
		http.Error(w, "unsupported RPC transport request", http.StatusBadRequest)
		return
	}
	origins := r.Header.Values("Origin")
	if len(origins) != 1 {
		http.Error(w, "RPC origin required", http.StatusForbidden)
		return
	}
	private := isPrivateRPCOrigin(origins[0]) && !r.URL.Query().Has("client_id")
	id, err := snowflake.Parse(r.URL.Query().Get("client_id"))
	if !private && (err != nil || id == 0) {
		http.Error(w, "invalid RPC application", http.StatusBadRequest)
		return
	}
	select {
	case server.admissions <- struct{}{}:
		defer func() { <-server.admissions }()
	default:
		http.Error(w, "RPC capacity exceeded", http.StatusServiceUnavailable)
		return
	}
	rc, conn := server.core.sess.LoginREST()
	if rc == nil || conn == nil || !server.core.sess.Connected() {
		http.Error(w, "Discord is not connected", http.StatusServiceUnavailable)
		return
	}
	server.mu.Lock()
	generation, capacity := server.generation, len(server.clients) < 100
	server.mu.Unlock()
	if !capacity {
		http.Error(w, "RPC capacity exceeded", http.StatusServiceUnavailable)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	if !private {
		application, err := fetchGameRPCApplication(ctx, rc, id)
		if err != nil {
			http.Error(w, "invalid RPC application", http.StatusForbidden)
			return
		}
		if !validGameRPCOrigin(origins[0], application.RPCOrigins) {
			http.Error(w, "invalid RPC origin", http.StatusForbidden)
			return
		}
	}
	if server.core.sess.Conn() != conn {
		http.Error(w, "Discord session changed", http.StatusConflict)
		return
	}
	socket, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return
	}
	socket.SetReadLimit(3 * 1024 * 1024)
	lifetime, stop := context.WithCancel(server.ctx)
	client := &gameRPCClient{server: server, webSocket: socket, ctx: lifetime, cancel: stop, generation: generation, applicationID: id, transport: "websocket", private: private}
	server.mu.Lock()
	if server.ctx.Err() != nil || generation != server.generation || len(server.clients) >= 100 || !server.core.sess.Connected() {
		server.mu.Unlock()
		stop()
		socket.CloseNow()
		return
	}
	server.clients[client] = struct{}{}
	server.mu.Unlock()
	if err := client.write(1, map[string]any{"cmd": "DISPATCH", "evt": "READY", "nonce": nil, "data": map[string]any{"v": 1, "config": map[string]any{"cdn_host": "cdn.discordapp.com", "api_endpoint": "//discord.com/api", "environment": "production"}}}); err != nil {
		client.cleanup()
		return
	}
	server.core.emit("app:game-applications", nil)
	go client.run()
}
