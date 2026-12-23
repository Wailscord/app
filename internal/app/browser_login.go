package app

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"time"
	"uuid"
)

const browserLoginTime = 30 * time.Second

type browserLogin struct {
	key    string
	tokens chan string
	cancel context.CancelFunc
}

func (s *AppService) LoginWithBrowser(ctx context.Context) (LoginResult, error) {
	c := s.c
	attempt, err := c.beginLogin("", "")
	if err != nil {
		return LoginResult{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, browserLoginTime)
	defer cancel()
	a, server := c.app.Load(), c.loginServer(ctx)
	if a == nil || server == nil {
		return LoginResult{Error: "Wailscord cannot receive an answer from your browser."}, nil
	}
	login := &browserLogin{key: uuid.NewV4().String(), tokens: make(chan string, 1), cancel: cancel}
	if previous := server.login.Swap(login); previous != nil {
		previous.cancel()
	}
	defer server.login.CompareAndSwap(login, nil)
	page := url.URL{Scheme: "https", Host: "discord.com", Path: "/handoff", RawQuery: url.Values{"rpc": {strconv.Itoa(server.port)}, "key": {login.key}}.Encode()}
	if err := openURL(a, page.String()); err != nil {
		return LoginResult{}, err
	}
	var token string
	select {
	case <-ctx.Done():
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return LoginResult{Error: "Your browser did not answer. Try again, or log in here."}, nil
		}
		return LoginResult{}, nil
	case token = <-login.tokens:
	}
	c.ShowMainWindow()
	if token == "" {
		return LoginResult{Error: "Your browser is not logged in to Discord."}, nil
	}
	result, err := c.sess.ExchangeHandoff(ctx, login.key, token)
	if err != nil {
		return LoginResult{}, err
	}
	return c.finishLogin(ctx, attempt, result)
}

func (s *AppService) CancelBrowserLogin() {
	if server := s.c.gameRPC.Load(); server != nil {
		if login := server.login.Swap(nil); login != nil {
			login.cancel()
		}
	}
}

func (server *gameRPCServer) receiveBrowserLogin(raw []byte) (map[string]any, int) {
	var request struct {
		Command string `json:"cmd"`
		Nonce   string `json:"nonce"`
		Args    struct {
			Token string `json:"handoffToken"`
		} `json:"args"`
	}
	if json.Unmarshal(raw, &request) != nil || request.Nonce == "" {
		return map[string]any{"code": 4000, "message": "Invalid request"}, http.StatusBadRequest
	}
	reply := map[string]any{"cmd": request.Command, "nonce": request.Nonce, "evt": nil, "data": nil}
	login := server.login.Load()
	if request.Command != "BROWSER_HANDOFF" || login == nil {
		reply["evt"], reply["data"] = "ERROR", map[string]any{"code": 4002, "message": "Command is not supported by this RPC service"}
		return reply, http.StatusOK
	}
	select {
	case login.tokens <- request.Args.Token:
	default:
	}
	return reply, http.StatusOK
}

func (server *gameRPCServer) serveBrowserLogin(w http.ResponseWriter, r *http.Request) {
	if host, _, err := net.SplitHostPort(r.Host); err != nil || host != "127.0.0.1" {
		http.Error(w, "unsupported RPC host", http.StatusForbidden)
		return
	}
	if r.Method == http.MethodGet {
		server.receiveBrowserLogin([]byte(r.URL.Query().Get("payload")))
		target := r.URL.Query().Get("callback")
		if u, err := url.Parse(target); err != nil || u.User != nil || !isPrivateRPCOrigin(u.Scheme+"://"+u.Host) {
			target = "https://discord.com"
		}
		http.Redirect(w, r, target, http.StatusFound)
		return
	}
	origin := r.Header.Get("Origin")
	if !isPrivateRPCOrigin(origin) {
		http.Error(w, "invalid RPC origin", http.StatusForbidden)
		return
	}
	header := w.Header()
	header.Set("Access-Control-Allow-Origin", origin)
	header.Set("Access-Control-Allow-Credentials", "true")
	header.Set("Access-Control-Allow-Methods", "POST")
	header.Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
	switch r.Method {
	case http.MethodOptions:
		w.WriteHeader(http.StatusNoContent)
	case http.MethodPost:
		raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64*1024))
		if err != nil {
			http.Error(w, "request too large", http.StatusRequestEntityTooLarge)
			return
		}
		reply, status := server.receiveBrowserLogin(raw)
		header.Set("Content-Type", "application/json")
		w.WriteHeader(status)
		if err := json.NewEncoder(w).Encode(reply); err != nil {
			server.core.log.Debug("answer browser login", "err", err)
		}
	default:
		http.Error(w, "unsupported RPC method", http.StatusMethodNotAllowed)
	}
}
