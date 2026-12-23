package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

const invalidEntitlement = 4015

var (
	// myoo-ignore: go-error-string-format
	errNoSKU = errors.New("SKU does not exist.")
	// myoo-ignore: go-error-string-format
	errNotEntitled = errors.New("User does not have entitlement.")
	// myoo-ignore: go-error-string-format
	errEntitlementLag = errors.New("Timed out fetching entitlement.")
)

type MissingEntitlement struct {
	ApplicationID snowflake.ID `json:"applicationId"`
	Name          string       `json:"name"`
}

type rpcGame struct {
	Name string       `json:"name"`
	SKU  snowflake.ID `json:"primary_sku_id"`
}

func (client *gameRPCClient) game(ctx context.Context, rc *rest.Client) (rpcGame, error) {
	var game rpcGame
	raw, err := rc.Do(ctx, http.MethodGet, "/oauth2/applications/"+client.applicationID.String()+"/rpc", nil, nil)
	if err == nil {
		err = json.Unmarshal(raw, &game)
	}
	return game, err
}

func (client *gameRPCClient) checkEntitlement(ctx context.Context, rc *rest.Client, game rpcGame) error {
	if game.SKU == 0 {
		return errNoSKU
	}
	user, ok := client.server.core.sess.State().Me()
	if !ok {
		return errNotEntitled
	}
	owned, err := rc.ActivityEntitlements(ctx, client.applicationID, user.ID)
	switch {
	case ctx.Err() != nil:
		return errEntitlementLag
	case err != nil:
		return err
	case !slices.ContainsFunc(owned, func(e rest.ActivityEntitlement) bool { return e.SKUID == game.SKU }):
		return errNotEntitled
	}
	return nil
}

func (client *gameRPCClient) entitlement(request gameRPCRequest, fail func(int, string) error) error {
	if client.transport == "websocket" {
		return fail(4006, "Not authenticated or invalid scope")
	}
	rc, conn := client.server.core.sess.LoginREST()
	if rc == nil || conn == nil {
		return fail(5000, "Client is not logged in")
	}
	ctx, cancel := context.WithTimeout(client.ctx, 10*time.Second)
	defer cancel()
	game, err := client.game(ctx, rc)
	if err != nil {
		return fail(1000, "Application unavailable")
	}
	if request.Command == "VALIDATE_APPLICATION" {
		err := client.checkEntitlement(ctx, rc, game)
		switch err {
		case nil:
			return client.reply(request, nil, nil)
		case errNoSKU, errNotEntitled, errEntitlementLag:
			client.reportMissing(game)
			return fail(invalidEntitlement, err.Error())
		}
		return fail(1000, "Entitlements unavailable")
	}
	path := "/users/@me/applications/" + client.applicationID.String() + "/entitlement-ticket"
	ticket, err := rc.Do(ctx, http.MethodPost, path, nil, json.RawMessage(`{"test_mode":false}`))
	if err != nil || !json.Valid(ticket) {
		client.reportMissing(game)
		return fail(1000, "Entitlement ticket unavailable")
	}
	if client.server.core.sess.Conn() != conn {
		return context.Canceled
	}
	return client.reply(request, nil, ticket)
}

func (client *gameRPCClient) reportMissing(game rpcGame) {
	if client.ctx.Err() != nil {
		return
	}
	client.server.core.ShowMainWindow()
	client.server.core.emit("app:missing-entitlement", MissingEntitlement{ApplicationID: client.applicationID, Name: game.Name})
}
