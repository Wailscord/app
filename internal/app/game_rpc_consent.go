package app

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

type consentIdentity struct {
	ID      snowflake.ID `json:"id"`
	Name    string       `json:"name"`
	Icon    *string      `json:"icon"`
	Privacy string       `json:"privacy_policy_url,omitempty"`
	Terms   string       `json:"terms_of_service_url,omitempty"`
}

type consentApplication struct {
	consentIdentity
	FlagsNew   string `json:"flags_new,omitempty"`
	restricted bool
}

type consentUser struct {
	ID snowflake.ID `json:"id"`
}

func readConsentApplication(raw []byte, id, account snowflake.ID) (consentApplication, error) {
	var preview struct {
		Application struct {
			consentIdentity
			Flags          json.Number                  `json:"flags"`
			FlagsNew       *json.Number                 `json:"flags_new"`
			Classification state.ActivityClassification `json:"content_classification"`
		} `json:"application"`
		User consentUser `json:"user"`
	}
	if json.Unmarshal(raw, &preview) != nil || preview.User.ID != account || preview.Application.ID != id || preview.Application.Name == "" {
		return consentApplication{}, errors.New("invalid OAuth consent identity")
	}
	app := preview.Application
	flags := app.Flags
	if app.FlagsNew != nil {
		flags = *app.FlagsNew
	}
	return consentApplication{consentIdentity: app.consentIdentity, FlagsNew: flags.String(), restricted: app.Classification.Restricted()}, nil
}

func (app consentApplication) allowed(s *state.State, account snowflake.ID) bool {
	user, ok := s.Me()
	return ok && user.ID == account && (!app.restricted || user.NSFWAllowed != nil && *user.NSFWAllowed)
}

type GameRPCConsent struct {
	ID          string             `json:"id"`
	AccountID   snowflake.ID       `json:"accountId"`
	SessionID   string             `json:"sessionId"`
	ClientID    snowflake.ID       `json:"clientId"`
	Application consentApplication `json:"application"`
	User        consentUser        `json:"user"`
	Scopes      []string           `json:"scopes"`
	Disclosures []int              `json:"disclosures"`
}

type gameRPCConsentResult struct{ err error }
type gameRPCConsent struct {
	info       GameRPCConsent
	client     *gameRPCClient
	request    gameRPCRequest
	ctx        context.Context
	state      string
	page       rpcPage
	completing bool
	result     chan gameRPCConsentResult
}

type gameRPCLocation struct {
	GuildID     string `json:"guild_id"`
	ChannelID   string `json:"channel_id"`
	ChannelType int    `json:"channel_type"`
}

func (s *AppService) gameRPCLocation() gameRPCLocation {
	location := gameRPCLocation{GuildID: "10000", ChannelID: "10000", ChannelType: 10000}
	referer, err := url.Parse(s.c.sess.Identity().Referer())
	if err != nil {
		return location
	}
	path := strings.Split(referer.Path, "/")
	if len(path) < 4 || path[1] != "channels" {
		return location
	}
	id, err := snowflake.Parse(path[3])
	if err != nil {
		return location
	}
	channel, exists := s.c.sess.State().Channel(id)
	if !exists {
		return location
	}
	location.ChannelID, location.ChannelType = channel.ID.String(), channel.Type
	if channel.GuildID != 0 {
		location.GuildID = channel.GuildID.String()
	}
	return location
}

func gameRPCOAuthQuery(id snowflake.ID, state string) url.Values {
	return url.Values{"client_id": {id.String()}, "response_type": {"token"}, "scope": {"identify"}, "state": {state}}
}

func (client *gameRPCClient) requestConsent(request gameRPCRequest) error {
	ctx, cancel := context.WithTimeout(client.ctx, 2*time.Minute)
	defer cancel()
	rc, conn := client.server.core.sess.LoginREST()
	if rc == nil || conn == nil {
		return errors.New("discord is not connected")
	}
	user, ok := client.server.core.sess.State().Me()
	if !ok {
		return errors.New("discord account unavailable")
	}
	pending := &gameRPCConsent{client: client, request: request, ctx: ctx, state: rand.Text(), result: make(chan gameRPCConsentResult, 1)}
	query := gameRPCOAuthQuery(client.applicationID, pending.state)
	query.Set("integration_type", "0")
	raw, err := rc.GameRPCOAuth(ctx, http.MethodGet, query, nil)
	if err != nil {
		return err
	}
	application, err := readConsentApplication(raw, client.applicationID, user.ID)
	if err != nil || !application.allowed(client.server.core.sess.State(), user.ID) {
		return errors.New("invalid RPC consent authority")
	}
	raw, err = rc.Do(ctx, http.MethodGet, "/applications/"+client.applicationID.String()+"/disclosures", nil, nil)
	if err != nil {
		return err
	}
	var disclosures struct {
		Disclosures []int `json:"disclosures"`
	}
	if json.Unmarshal(raw, &disclosures) != nil || disclosures.Disclosures == nil {
		return errors.New("invalid RPC disclosures")
	}
	for _, disclosure := range disclosures.Disclosures {
		if disclosure != 1 && disclosure != 2 {
			return errors.New("unsupported RPC disclosure")
		}
	}
	pending.info = GameRPCConsent{ID: rand.Text(), AccountID: user.ID, SessionID: conn.SessionID(), ClientID: client.applicationID,
		Application: application, User: consentUser{ID: user.ID}, Scopes: []string{"identify"}, Disclosures: disclosures.Disclosures}
	server := client.server
	if server.core.sess.Conn() != conn {
		return context.Canceled
	}
	server.mu.Lock()
	if !client.currentLocked() {
		server.mu.Unlock()
		return context.Canceled
	}
	if server.consents == nil {
		server.consents = make(map[string]*gameRPCConsent)
	}
	server.consents[pending.info.ID] = pending
	server.mu.Unlock()
	defer func() {
		server.mu.Lock()
		delete(server.consents, pending.info.ID)
		server.mu.Unlock()
		server.core.emit("app:game-rpc-consent", nil)
	}()
	server.core.emit("app:game-rpc-consent", nil)
	select {
	case <-ctx.Done():
		return ctx.Err()
	case result := <-pending.result:
		return result.err
	}
}

func (s *AppService) GameRPCConsents(ctx context.Context, account snowflake.ID, sessionID, document string) ([]GameRPCConsent, error) {
	result := []GameRPCConsent{}
	err := s.withGameRPC(ctx, account, sessionID, document, func(server *gameRPCServer, command *gameCommand) {
		for _, pending := range server.consents {
			if pending.ctx.Err() != nil || pending.completing || pending.info.AccountID != account || pending.info.SessionID != sessionID || !pending.client.currentLocked() {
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

func gameRPCConsentToken(location, state string) (string, error) {
	callback, err := url.Parse(location)
	if err != nil || callback.Scheme != "https" || callback.Host != "discord.com" || callback.Path != "/oauth2/authorized" || callback.User != nil {
		return "", errors.New("invalid RPC OAuth callback")
	}
	values, err := url.ParseQuery(callback.Fragment)
	if err != nil || values.Get("state") != state || values.Get("error") != "" || !strings.EqualFold(values.Get("token_type"), "Bearer") || values.Get("scope") != "identify" || values.Get("access_token") == "" || len(values.Get("access_token")) > 8192 {
		return "", errors.New("RPC OAuth callback did not match the request")
	}
	return values.Get("access_token"), nil
}

func (s *AppService) CompleteGameRPCConsent(ctx context.Context, account snowflake.ID, sessionID, requestID string, approved bool, document string) error {
	command, server, err := s.gameRPCCommand(ctx, account, sessionID, document)
	if err != nil {
		return err
	}
	defer command.cancel()
	server.mu.Lock()
	pending := server.consents[requestID]
	if pending == nil || pending.completing || pending.ctx.Err() != nil || pending.info.AccountID != account || pending.info.SessionID != sessionID || !pending.page.belongsTo(command) || !pending.client.currentLocked() {
		server.mu.Unlock()
		return errors.New("RPC consent expired or its document changed")
	}
	pending.completing = true
	server.mu.Unlock()
	result := gameRPCConsentResult{err: errors.New("user declined RPC authorization")}
	defer func() {
		select {
		case pending.result <- result:
		case <-pending.ctx.Done():
		}
	}()
	cancelOnDisconnect := context.AfterFunc(pending.ctx, command.cancel)
	defer cancelOnDisconnect()
	if err := command.valid(); err != nil {
		result.err = err
		return err
	}
	if approved && !pending.info.Application.allowed(s.c.sess.State(), account) {
		return result.err
	}
	body, err := json.Marshal(struct {
		Permissions     string          `json:"permissions"`
		Authorize       bool            `json:"authorize"`
		IntegrationType int             `json:"integration_type"`
		LocationContext gameRPCLocation `json:"location_context"`
	}{Permissions: "0", Authorize: approved, LocationContext: s.gameRPCLocation()})
	if err != nil {
		result.err = err
		return err
	}
	raw, err := command.rest.GameRPCOAuth(command.ctx, http.MethodPost, gameRPCOAuthQuery(pending.info.ClientID, pending.state), body)
	if err != nil {
		result.err = errors.New("native game authorization failed")
		return result.err
	}
	if err := command.valid(); err != nil {
		result.err = err
		return err
	}
	if !approved {
		return nil
	}
	result.err = pending.finishApproval(command, raw)
	return result.err
}

func (pending *gameRPCConsent) finishApproval(command *gameCommand, raw []byte) (err error) {
	var response struct {
		Location string `json:"location"`
	}
	if json.Unmarshal(raw, &response) != nil {
		return errors.New("invalid RPC authorization response")
	}
	token, err := gameRPCConsentToken(response.Location, pending.state)
	if err != nil {
		return err
	}
	ack, err := json.Marshal(struct {
		Disclosures []int `json:"disclosures"`
	}{Disclosures: pending.info.Disclosures})
	if err != nil {
		return err
	}
	if _, err := command.rest.Do(command.ctx, http.MethodPost, "/applications/"+pending.info.ClientID.String()+"/disclosures", nil, ack); err != nil {
		return err
	}
	if err := command.valid(); err != nil {
		return err
	}
	server := pending.client.server
	if !pending.info.Application.allowed(server.core.sess.State(), pending.info.AccountID) {
		return context.Canceled
	}
	authorization, err := pending.client.authenticate(command.ctx, token, "identify")
	if err != nil {
		return err
	}
	defer func() {
		if err == nil {
			return
		}
		server.mu.Lock()
		pending.client.clearAuthenticationLocked()
		server.mu.Unlock()
		server.core.emit("app:game-applications", nil)
	}()
	if err := command.valid(); err != nil {
		return err
	}
	return command.commit(func() error {
		server.mu.Lock()
		defer server.mu.Unlock()
		if !pending.client.currentLocked() {
			return context.Canceled
		}
		return pending.client.reply(pending.request, nil, authorization)
	})
}
