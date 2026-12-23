package app

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	actionReply = "reply"
	actionRead  = "read"
)

var errUnknownAction = errors.New("unknown notification action")

func messageTarget(data map[string]string) (Notification, bool) {
	id := func(key string) snowflake.ID {
		value, err := snowflake.Parse(data[key])
		if err != nil {
			return 0
		}
		return value
	}
	n := Notification{AccountID: id("accountId"), ChannelID: id("channelId"), MessageID: id("messageId")}
	return n, data["kind"] == "" && n.AccountID != 0 && n.ChannelID != 0 && n.MessageID != 0
}

func (c *Core) awaitTarget(ctx context.Context, n Notification) error {
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	for !n.allowed(c.sess.State()) {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-tick.C:
		}
	}
	return nil
}

func (c *Core) actOnNotification(ctx context.Context, action, text string, n Notification) error {
	if err := c.awaitTarget(ctx, n); err != nil {
		return err
	}
	client, _ := c.sess.LoginREST()
	if client == nil || !c.sess.MatchesLogin(n.AccountID.String()) {
		return session.ErrNotLoggedIn
	}
	var err error
	switch action {
	case actionReply:
		if text = strings.TrimSpace(text); text == "" {
			return nil
		}
		_, err = client.SendMessage(ctx, n.ChannelID, rest.SendMessageParams{Content: text})
	case actionRead:
		_, err = client.AckMessage(ctx, n.ChannelID, n.MessageID, rest.AckParams{})
	default:
		err = errUnknownAction
	}
	return err
}
