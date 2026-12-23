package app

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

const rpcAuthorizationTime = 10 * time.Minute

var privateRPCOrigin = regexp.MustCompile(`^https://(?:[a-z]+\.)?discord(?:app)?\.com$`)

func isPrivateRPCOrigin(origin string) bool {
	return privateRPCOrigin.MatchString(origin) && !strings.Contains(origin, "staging")
}

type RPCAuthorization struct {
	ID        string       `json:"id"`
	AccountID snowflake.ID `json:"accountId"`
	SessionID string       `json:"sessionId"`
	Search    string       `json:"search"`
	Browser   bool         `json:"browser"`
	Answered  bool         `json:"answered"`
}

type rpcAuthorization struct {
	info   RPCAuthorization
	client *gameRPCClient
	page   rpcPage
	result chan string
}

type rpcAuthorizeArgs struct {
	ClientID            any `json:"client_id"`
	Scope               any `json:"scope"`
	Scopes              any `json:"scopes"`
	ResponseType        any `json:"response_type"`
	RedirectURI         any `json:"redirect_uri"`
	CodeChallenge       any `json:"code_challenge"`
	CodeChallengeMethod any `json:"code_challenge_method"`
	State               any `json:"state"`
	Nonce               any `json:"nonce"`
	Permissions         any `json:"permissions"`
	GuildID             any `json:"guild_id"`
	ChannelID           any `json:"channel_id"`
	DisableGuildSelect  any `json:"disable_guild_select"`
	IntegrationType     any `json:"integration_type"`
}

func rpcArgument(value any) string {
	switch value := value.(type) {
	case string:
		return value
	case bool:
		return strconv.FormatBool(value)
	case float64:
		return strconv.FormatFloat(value, 'f', -1, 64)
	case []any:
		var parts []string
		for _, part := range value {
			if part, ok := part.(string); ok && part != "" {
				parts = append(parts, part)
			}
		}
		return strings.Join(parts, " ")
	}
	return ""
}

func (args rpcAuthorizeArgs) search() string {
	scope := rpcArgument(args.Scopes)
	if scope == "" {
		scope = rpcArgument(args.Scope)
	}
	query := url.Values{}
	for name, value := range map[string]string{
		"client_id": rpcArgument(args.ClientID), "scope": scope, "response_type": rpcArgument(args.ResponseType),
		"redirect_uri": rpcArgument(args.RedirectURI), "code_challenge": rpcArgument(args.CodeChallenge),
		"code_challenge_method": rpcArgument(args.CodeChallengeMethod), "state": rpcArgument(args.State), "nonce": rpcArgument(args.Nonce),
		"permissions": rpcArgument(args.Permissions), "guild_id": rpcArgument(args.GuildID), "channel_id": rpcArgument(args.ChannelID),
		"disable_guild_select": rpcArgument(args.DisableGuildSelect), "integration_type": rpcArgument(args.IntegrationType),
	} {
		if value != "" {
			query.Set(name, value)
		}
	}
	return "?" + query.Encode()
}

func (client *gameRPCClient) authorizeSearch(raw json.RawMessage) (string, int, string) {
	var args rpcAuthorizeArgs
	if json.Unmarshal(raw, &args) != nil {
		return "", 4000, "Invalid authorization request"
	}
	id := rpcArgument(args.ClientID)
	switch {
	case id == "":
		return "", 4007, "No client id provided"
	case rpcArgument(args.ResponseType) == "token":
		return "", 4002, `Authorization response_type "token" is not supported`
	case !client.private && id != client.applicationID.String():
		return "", 4007, "Application does not match the connection's"
	case !client.private && args.RedirectURI != nil:
		return "", 5000, "Redirect URI cannot be used in the RPC OAuth2 Authorization flow"
	}
	return args.search(), 0, ""
}

func (client *gameRPCClient) queueAuthorization(search string, answered bool) (*rpcAuthorization, func(), error) {
	server := client.server
	user, ok := server.core.sess.State().Me()
	conn := server.core.sess.Conn()
	if !ok || conn == nil || len(search) > 4096 {
		return nil, nil, errors.New("discord is not connected")
	}
	pending := &rpcAuthorization{client: client, result: make(chan string, 1), info: RPCAuthorization{
		ID: rand.Text(), AccountID: user.ID, SessionID: conn.SessionID(), Search: search, Browser: client.private, Answered: answered,
	}}
	server.mu.Lock()
	defer server.mu.Unlock()
	if !client.currentLocked() {
		return nil, nil, context.Canceled
	}
	if server.authorizations == nil {
		server.authorizations = make(map[string]*rpcAuthorization)
	}
	server.authorizations[pending.info.ID] = pending
	return pending, func() {
		server.mu.Lock()
		delete(server.authorizations, pending.info.ID)
		server.mu.Unlock()
		server.core.emit("app:game-rpc-consent", nil)
	}, nil
}

func (client *gameRPCClient) authorize(request gameRPCRequest, fail func(int, string) error) error {
	search, code, message := client.authorizeSearch(request.Args.raw)
	if code != 0 {
		return fail(code, message)
	}
	pending, done, err := client.queueAuthorization(search, true)
	if err != nil {
		return fail(5000, "Client is not logged in")
	}
	defer done()
	client.server.core.ShowMainWindow()
	client.server.core.emit("app:game-rpc-consent", nil)
	ctx, cancel := context.WithTimeout(client.ctx, rpcAuthorizationTime)
	defer cancel()
	select {
	case <-ctx.Done():
		return fail(5000, "User cancelled authorization")
	case location := <-pending.result:
		data, message := client.authorizationReply(location)
		if message != "" {
			return fail(5000, message)
		}
		return client.reply(request, nil, data)
	}
}

func (client *gameRPCClient) authorizationReply(location string) (map[string]any, string) {
	if location == "" {
		return nil, "User cancelled authorization"
	}
	target, err := url.Parse(location)
	if err != nil {
		return nil, "OAuth2 Error: No location provided"
	}
	query := target.Query()
	if client.private {
		return map[string]any{"code": query.Get("code"), "location": location}, ""
	}
	if reason := query.Get("error"); reason != "" {
		return nil, "OAuth2 Error: " + reason + ": " + query.Get("error_description")
	}
	if query.Get("code") == "" {
		return nil, "OAuth2 Error: Unable to find auth code"
	}
	return map[string]any{"code": query.Get("code")}, ""
}

func (client *gameRPCClient) deepLink(request gameRPCRequest, fail func(int, string) error) error {
	var args struct {
		Type   string `json:"type"`
		Params struct {
			Search string `json:"search"`
		} `json:"params"`
	}
	if json.Unmarshal(request.Args.raw, &args) != nil || args.Type != "OAUTH2" || args.Params.Search == "" {
		return fail(4002, "Link is not supported by this RPC service")
	}
	_, done, err := client.queueAuthorization(args.Params.Search, false)
	if err != nil {
		return fail(5000, "Client is not logged in")
	}
	time.AfterFunc(rpcAuthorizationTime, done)
	client.server.core.ShowMainWindow()
	client.server.core.emit("app:game-rpc-consent", nil)
	return client.reply(request, nil, true)
}

func (s *AppService) RPCAuthorizations(ctx context.Context, account snowflake.ID, sessionID, document string) ([]RPCAuthorization, error) {
	result := []RPCAuthorization{}
	err := s.withGameRPC(ctx, account, sessionID, document, func(server *gameRPCServer, command *gameCommand) {
		for _, pending := range server.authorizations {
			if pending.info.AccountID != account || pending.info.SessionID != sessionID || pending.info.Answered && !pending.client.currentLocked() {
				continue
			}
			if !pending.page.claim(command) {
				continue
			}
			result = append(result, pending.info)
		}
	})
	return result, err
}

func (s *AppService) CompleteRPCAuthorization(ctx context.Context, account snowflake.ID, sessionID, requestID, location, document string) error {
	command, server, err := s.gameRPCCommand(ctx, account, sessionID, document)
	if err != nil {
		return err
	}
	defer command.cancel()
	server.mu.Lock()
	defer server.mu.Unlock()
	pending := server.authorizations[requestID]
	if pending == nil || pending.info.AccountID != account || pending.info.SessionID != sessionID || !pending.page.belongsTo(command) {
		return errors.New("RPC authorization expired or its document changed")
	}
	delete(server.authorizations, requestID)
	pending.result <- location
	return nil
}
