package app

import (
	"bytes"
	"cmp"
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/sdk/snowflake"
)

type gameRPCServer struct {
	core       *Core
	listener   net.Listener
	http       *http.Server
	ctx        context.Context
	mu         sync.Mutex
	generation uint64
	clients    map[*gameRPCClient]struct{}
	consents   map[string]*gameRPCConsent
	admissions chan struct{}

	authorizations map[string]*rpcAuthorization
	port           int
	login          atomic.Pointer[browserLogin]
}

type gameRPCClient struct {
	server         *gameRPCServer
	conn           net.Conn
	webSocket      *websocket.Conn
	ctx            context.Context
	cancel         context.CancelFunc
	generation     uint64
	applicationID  snowflake.ID
	authenticated  bool
	subscribed     bool
	joinID         string
	joining        bool
	token          string
	stopOAuth      func()
	expires        time.Time
	writeMu        sync.Mutex
	transport      string
	private        bool
	requests       chan gameRPCRequest
	expiration     *time.Timer
	authentication uint64
}

type gameRPCRequest struct {
	Command string      `json:"cmd"`
	Event   string      `json:"evt"`
	Nonce   string      `json:"nonce"`
	Args    gameRPCArgs `json:"args"`
}

type gameRPCArgs struct {
	AccessToken string
	raw         json.RawMessage
}

func (args *gameRPCArgs) UnmarshalJSON(raw []byte) error {
	var token struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.Unmarshal(raw, &token); err != nil {
		return err
	}
	args.AccessToken, args.raw = token.AccessToken, bytes.Clone(raw)
	return nil
}

type gameRPCAuthorization struct {
	Application struct {
		ID          snowflake.ID `json:"id"`
		Name        string       `json:"name"`
		Description string       `json:"description"`
		Icon        *string      `json:"icon"`
		RPCOrigins  []string     `json:"rpc_origins,omitempty"`
	} `json:"application"`
	User        gameRPCUser `json:"user"`
	Scopes      []string    `json:"scopes"`
	Expires     string      `json:"expires"`
	AccessToken string      `json:"access_token"`
}

type gameRPCUser struct {
	ID            snowflake.ID `json:"id"`
	Username      string       `json:"username"`
	Discriminator string       `json:"discriminator"`
	GlobalName    *string      `json:"global_name"`
	Avatar        *string      `json:"avatar"`
	PublicFlags   int64        `json:"public_flags"`
}

func startGameRPC(ctx context.Context, core *Core) (*gameRPCServer, error) {
	var listener net.Listener
	var err error
	dir := os.TempDir()
	if runtime.GOOS == "linux" {
		dir = cmp.Or(os.Getenv("XDG_RUNTIME_DIR"), dir)
	}
	for index := range 10 {
		path := filepath.Join(dir, fmt.Sprintf("discord-ipc-%d", index))
		listener, err = net.Listen("unix", path)
		if err != nil {
			continue
		}
		if err = os.Chmod(path, 0600); err != nil {
			listener.Close()
			return nil, err
		}
		break
	}
	if listener == nil {
		return nil, fmt.Errorf("listen for game RPC: %w", err)
	}
	server := &gameRPCServer{core: core, listener: listener, ctx: ctx, clients: make(map[*gameRPCClient]struct{}), admissions: make(chan struct{}, 100)}
	if err := server.startWebSocket(); err != nil {
		listener.Close()
		return nil, err
	}
	unsubscribe := core.opts.Bus.Subscribe(session.TopicConnection, func(event bus.Event) {
		connection, ok := event.Payload.(session.ConnectionEvent)
		if ok && connection.State != "resumed" {
			server.reset()
		}
	})
	context.AfterFunc(ctx, func() { unsubscribe(); listener.Close(); server.reset() })
	go server.accept()
	return server, nil
}

func (server *gameRPCServer) reset() {
	server.mu.Lock()
	server.generation++
	for client := range server.clients {
		client.cancel()
		client.close()
		client.clearAuthenticationLocked()
	}
	clear(server.clients)
	server.mu.Unlock()
	server.core.emit("app:game-applications", nil)
}

func (server *gameRPCServer) accept() {
	for {
		conn, err := server.listener.Accept()
		if err != nil {
			return
		}
		server.mu.Lock()
		if len(server.clients) >= 100 || server.ctx.Err() != nil {
			server.mu.Unlock()
			conn.Close()
			continue
		}
		ctx, cancel := context.WithCancel(server.ctx)
		client := &gameRPCClient{server: server, conn: conn, ctx: ctx, cancel: cancel, generation: server.generation}
		server.clients[client] = struct{}{}
		server.mu.Unlock()
		go client.run()
	}
}

func (client *gameRPCClient) currentLocked() bool {
	_, present := client.server.clients[client]
	return present && client.ctx.Err() == nil && client.generation == client.server.generation && client.server.core.sess.Connected()
}

func (client *gameRPCClient) authenticatedForLocked(id snowflake.ID) bool {
	return client.applicationID == id && client.generation == client.server.generation && client.ctx.Err() == nil &&
		client.authenticated && client.token != "" && time.Now().Before(client.expires)
}

func (server *gameRPCServer) status(id snowflake.ID) (connected, subscribed bool) {
	server.mu.Lock()
	defer server.mu.Unlock()
	if !server.core.sess.Connected() {
		return false, false
	}
	for client := range server.clients {
		if client.authenticatedForLocked(id) {
			if client.subscribed {
				return true, true
			}
			connected = true
		}
	}
	return connected, false
}

func (server *gameRPCServer) applications() []snowflake.ID {
	server.mu.Lock()
	defer server.mu.Unlock()
	ids := []snowflake.ID{}
	for client := range server.clients {
		if client.applicationID != 0 && client.generation == server.generation && client.ctx.Err() == nil {
			ids = append(ids, client.applicationID)
		}
	}
	slices.Sort(ids)
	return slices.Compact(ids)
}

func (client *gameRPCClient) write(opcode uint32, value any) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	var header [8]byte
	binary.LittleEndian.PutUint32(header[:4], opcode)
	binary.LittleEndian.PutUint32(header[4:], uint32(len(raw)))
	client.writeMu.Lock()
	defer client.writeMu.Unlock()
	if opcode != 2 && client.ctx.Err() != nil {
		return context.Canceled
	}
	if client.webSocket != nil {
		ctx, cancel := context.WithTimeout(client.ctx, 100*time.Millisecond)
		defer cancel()
		return client.webSocket.Write(ctx, websocket.MessageText, raw)
	}
	if err := client.conn.SetWriteDeadline(time.Now().Add(100 * time.Millisecond)); err != nil {
		return err
	}
	buffers := net.Buffers{header[:], raw}
	_, err = buffers.WriteTo(client.conn)
	return err
}

func (client *gameRPCClient) reply(request gameRPCRequest, event any, data any) error {
	return client.write(1, struct {
		Command string `json:"cmd"`
		Event   any    `json:"evt"`
		Nonce   any    `json:"nonce"`
		Data    any    `json:"data"`
	}{Command: request.Command, Event: event, Nonce: request.Nonce, Data: data})
}

func (client *gameRPCClient) run() {
	client.requests = make(chan gameRPCRequest, 8)
	go func() {
		for {
			select {
			case <-client.ctx.Done():
				return
			case request := <-client.requests:
				if err := client.handle(request); err != nil {
					if client.ctx.Err() == nil {
						client.cancel()
						client.close()
					}
					return
				}
			}
		}
	}()
	defer client.cleanup()
	if client.webSocket != nil {
		for {
			kind, raw, err := client.webSocket.Read(client.server.ctx)
			if err != nil || kind != websocket.MessageText {
				return
			}
			if !client.queue(raw) {
				return
			}
		}
	}
	if err := client.conn.SetReadDeadline(time.Now().Add(10 * time.Second)); err != nil {
		return
	}
	for {
		var header [8]byte
		if _, err := io.ReadFull(client.conn, header[:]); err != nil {
			return
		}
		opcode, length := binary.LittleEndian.Uint32(header[:4]), binary.LittleEndian.Uint32(header[4:])
		if length > 3*1024*1024 || opcode > 4 {
			return
		}
		raw := make([]byte, length)
		if _, err := io.ReadFull(client.conn, raw); err != nil {
			return
		}
		if !json.Valid(raw) {
			return
		}
		switch opcode {
		case 0:
			if client.applicationID != 0 || client.handshake(raw) != nil {
				return
			}
			if err := client.conn.SetReadDeadline(time.Time{}); err != nil {
				return
			}
		case 1:
			if client.applicationID == 0 {
				return
			}
			if !client.queue(raw) {
				return
			}
		case 2:
			return
		case 3:
			if client.write(4, json.RawMessage(raw)) != nil {
				return
			}
		case 4:
		}
	}
}

func (client *gameRPCClient) handshake(raw []byte) error {
	var handshake struct {
		Version  int          `json:"v"`
		ClientID snowflake.ID `json:"client_id"`
	}
	if json.Unmarshal(raw, &handshake) != nil || handshake.Version != 1 || handshake.ClientID == 0 {
		return errors.New("invalid RPC handshake")
	}
	rc, conn := client.server.core.sess.LoginREST()
	if rc == nil || conn == nil || !client.server.core.sess.Connected() {
		return errors.New("discord is not connected")
	}
	ctx, cancel := context.WithTimeout(client.ctx, 10*time.Second)
	defer cancel()
	if _, err := fetchGameRPCApplication(ctx, rc, handshake.ClientID); err != nil {
		return err
	}
	if client.server.core.sess.Conn() != conn {
		return context.Canceled
	}
	client.server.mu.Lock()
	current := client.currentLocked()
	if current {
		client.applicationID = handshake.ClientID
	}
	client.server.mu.Unlock()
	if !current {
		return context.Canceled
	}
	user, ok := client.server.core.sess.State().Me()
	if !ok {
		return errors.New("discord account unavailable")
	}
	publicUser := gameRPCUser{ID: user.ID, Username: user.Username, Discriminator: user.Discriminator, GlobalName: user.GlobalName, Avatar: user.Avatar, PublicFlags: int64(user.PublicFlags)}
	err := client.write(1, map[string]any{"cmd": "DISPATCH", "evt": "READY", "nonce": nil, "data": map[string]any{"v": 1, "config": map[string]any{"cdn_host": "cdn.discordapp.com", "api_endpoint": "//discord.com/api", "environment": "production"}, "user": publicUser}})
	if err == nil {
		client.server.core.emit("app:game-applications", nil)
	}
	return err
}

func validateGameRPCAuth(raw json.RawMessage, applicationID, account snowflake.ID, now time.Time) (gameRPCAuthorization, time.Time, error) {
	var authorization gameRPCAuthorization
	if json.Unmarshal(raw, &authorization) != nil || applicationID == 0 || account == 0 || authorization.Application.ID != applicationID || authorization.User.ID != account {
		return gameRPCAuthorization{}, time.Time{}, errors.New("RPC authorization application or account does not match")
	}
	expires, err := time.Parse(time.RFC3339Nano, authorization.Expires)
	if err != nil || !expires.After(now) {
		return gameRPCAuthorization{}, time.Time{}, errors.New("RPC authorization expired")
	}
	authorization.AccessToken = ""
	return authorization, expires, nil
}

func (client *gameRPCClient) verifyCredential(ctx context.Context, token string) (gameRPCAuthorization, time.Time, error) {
	sess := client.server.core.sess
	rc, conn := sess.LoginREST()
	if rc == nil || conn == nil {
		return gameRPCAuthorization{}, time.Time{}, errors.New("discord is not connected")
	}
	user, ok := sess.State().Me()
	if !ok {
		return gameRPCAuthorization{}, time.Time{}, errors.New("discord account unavailable")
	}
	raw, err := rc.EmbeddedActivityAuthorization(ctx, token)
	if err != nil {
		return gameRPCAuthorization{}, time.Time{}, errors.New("RPC credential could not be verified")
	}
	if ctx.Err() != nil || client.ctx.Err() != nil || sess.Conn() != conn || !sess.MatchesLogin(user.ID.String()) {
		return gameRPCAuthorization{}, time.Time{}, context.Canceled
	}
	return validateGameRPCAuth(raw, client.applicationID, user.ID, time.Now())
}

func (client *gameRPCClient) authenticate(ctx context.Context, token, requiredScope string) (gameRPCAuthorization, error) {
	if token == "" || len(token) > 8192 || strings.ContainsAny(token, "\r\n") {
		return gameRPCAuthorization{}, errors.New("an OAuth access token is required")
	}
	stop := client.server.core.sess.WatchOAuthToken(token, client.revokeOAuth)
	authorization, expires, err := client.verifyCredential(ctx, token)
	if err != nil {
		stop()
		return gameRPCAuthorization{}, err
	}
	if requiredScope != "" && !slices.Contains(authorization.Scopes, requiredScope) {
		stop()
		return gameRPCAuthorization{}, errors.New("RPC authorization is missing the approved scope")
	}
	client.server.mu.Lock()
	defer client.server.mu.Unlock()
	if ctx.Err() != nil || !client.currentLocked() {
		stop()
		return gameRPCAuthorization{}, context.Canceled
	}
	client.authenticated, client.token, client.expires, client.stopOAuth = true, token, expires, stop
	client.expireAt(expires)
	authorization.AccessToken = token
	return authorization, nil
}

func (client *gameRPCClient) handle(request gameRPCRequest) error {
	fail := func(code int, message string) error {
		return client.reply(request, "ERROR", map[string]any{"code": code, "message": message})
	}
	if request.Nonce == "" {
		return fail(4000, "Payload requires a nonce")
	}
	switch request.Command {
	case "AUTHORIZE":
		return client.authorize(request, fail)
	case "DEEP_LINK":
		if client.private {
			return client.deepLink(request, fail)
		}
		return fail(4006, "Not authenticated or invalid scope")
	}
	if client.private {
		return fail(4002, "Command is not supported by this RPC service")
	}
	switch request.Command {
	case "VALIDATE_APPLICATION", "GET_ENTITLEMENT_TICKET":
		return client.entitlement(request, fail)
	case "SET_CERTIFIED_DEVICES":
		return client.certifyDevices(request, fail)
	case "AUTHENTICATE":
		client.server.mu.Lock()
		client.clearAuthenticationLocked()
		client.server.mu.Unlock()
		client.server.core.emit("app:game-applications", nil)
		ctx, cancel := context.WithTimeout(client.ctx, 10*time.Second)
		defer cancel()
		var authorization gameRPCAuthorization
		var err error
		if request.Args.AccessToken == "" && client.transport != "websocket" {
			if err := client.requestConsent(request); err != nil {
				return fail(5000, "Native OAuth authorization was canceled or failed")
			}
			client.server.core.emit("app:game-applications", nil)
			return nil
		}
		authorization, err = client.authenticate(ctx, request.Args.AccessToken, "")
		if err != nil {
			return fail(4009, "Invalid or unavailable OAuth access token")
		}
		if err := client.reply(request, nil, authorization); err != nil {
			return err
		}
		client.server.core.emit("app:game-applications", nil)
		return nil
	case "SUBSCRIBE", "UNSUBSCRIBE":
		if request.Event != "AUTHORIZE_REQUEST" && request.Event != "ACTIVITY_JOIN" {
			return fail(4004, "Event is not supported by this game RPC service")
		}
		client.server.mu.Lock()
		if !client.currentLocked() || !client.authenticated || !time.Now().Before(client.expires) {
			client.server.mu.Unlock()
			return fail(4006, "Authentication required")
		}
		subscribe := request.Command == "SUBSCRIBE"
		if request.Event == "AUTHORIZE_REQUEST" {
			client.subscribed = subscribe
		} else if !subscribe {
			client.joinID, client.joining = "", false
		} else if client.joinID == "" {
			client.joinID = rand.Text()
		}
		client.server.mu.Unlock()
		if err := client.reply(request, nil, map[string]string{"evt": request.Event}); err != nil {
			return err
		}
		client.server.core.emit("app:game-applications", nil)
		return nil
	default:
		return fail(4002, "Command is not supported by this game RPC service")
	}
}

func (server *gameRPCServer) authorize(ctx context.Context, id snowflake.ID, valid func() error, commit func(func() error) error) error {
	server.mu.Lock()
	var clients []*gameRPCClient
	for client := range server.clients {
		if client.applicationID == id && client.currentLocked() && client.authenticated && client.subscribed && time.Now().Before(client.expires) {
			clients = append(clients, client)
		}
	}
	server.mu.Unlock()
	if len(clients) == 0 {
		return errors.New("no authenticated AUTHORIZE_REQUEST subscription")
	}
	dispatched := false
	for _, client := range clients {
		if err := valid(); err != nil {
			return err
		}
		server.mu.Lock()
		token, generation := client.token, client.authentication
		server.mu.Unlock()
		if token == "" || client.ctx.Err() != nil {
			continue
		}
		check, cancel := context.WithCancel(ctx)
		stop := context.AfterFunc(client.ctx, cancel)
		_, _, err := client.verifyCredential(check, token)
		stop()
		cancel()
		if err != nil {
			server.mu.Lock()
			if generation == client.authentication {
				client.clearAuthenticationLocked()
			}
			server.mu.Unlock()
			server.core.emit("app:game-applications", nil)
			continue
		}
		if err := valid(); err != nil {
			return err
		}
		err = commit(func() error {
			server.mu.Lock()
			defer server.mu.Unlock()
			if !client.currentLocked() || client.authentication != generation || !client.subscribed || !time.Now().Before(client.expires) {
				return context.Canceled
			}
			return client.write(1, map[string]any{"cmd": "DISPATCH", "evt": "AUTHORIZE_REQUEST", "nonce": nil, "data": map[string]any{}})
		})
		if err == nil {
			dispatched = true
		}
	}
	if !dispatched {
		return errors.New("game RPC disconnected before authorization dispatch")
	}
	return nil
}
