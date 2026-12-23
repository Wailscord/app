package app

import (
	"context"
	"errors"
	"strings"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	actionReply   = "reply"
	actionRead    = "read"
	actionDecline = "decline"
)

var errUnknownAction = errors.New("unknown notification action")

func actionTarget(action string, data map[string]string) (Notification, bool) {
	id := func(key string) snowflake.ID {
		value, err := snowflake.Parse(data[key])
		if err != nil {
			return 0
		}
		return value
	}
	n := Notification{Kind: data["kind"], AccountID: id("accountId"), ChannelID: id("channelId"), MessageID: id("messageId")}
	if n.AccountID == 0 || n.ChannelID == 0 {
		return n, false
	}
	if action == actionDecline {
		return n, n.Kind == "call"
	}
	return n, n.Kind == "" && n.MessageID != 0
}

func (c *Core) awaitRelease(ctx context.Context) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-c.initialUpdate:
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.loginAllowed && !c.sess.LoggedIn() {
		return errUpdateGate
	}
	return nil
}

func (c *Core) actOnNotification(ctx context.Context, action, text string, n Notification) error {
	if err := c.awaitRelease(ctx); err != nil {
		return err
	}
	client, err := c.sess.AccountREST(n.AccountID.String())
	if err != nil {
		return err
	}
	switch action {
	case actionReply:
		if text = strings.TrimSpace(text); text == "" {
			return nil
		}
		_, err = client.SendMessage(ctx, n.ChannelID, rest.SendMessageParams{Content: text, Location: rest.LocationPushNotification})
	case actionRead:
		_, err = client.AckMessage(ctx, n.ChannelID, n.MessageID, rest.AckParams{})
	case actionDecline:
		err = client.StopRinging(ctx, n.ChannelID.String())
	default:
		err = errUnknownAction
	}
	return err
}
