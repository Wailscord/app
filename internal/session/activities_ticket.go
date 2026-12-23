package session

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

var (
	ErrBoardTicketLimited     = errors.New("activity ticket was just refreshed")
	ErrBoardTicketUnsupported = errors.New("application does not support activity tickets")
)

func (s *Session) RefreshBoardTicket(ctx context.Context, account snowflake.ID, id string) (json.RawMessage, error) {
	s.mu.Lock()
	lease := s.authorizedBoardLocked(account, id)
	if lease == nil || lease.channelID == 0 || lease.guildID == 0 {
		s.mu.Unlock()
		return nil, ErrNotLoggedIn
	}
	now := time.Now()
	if now.Before(lease.ticketAfter) {
		s.mu.Unlock()
		return nil, ErrBoardTicketLimited
	}
	lease.ticketAfter = now.Add(30 * time.Second)
	st, sessionID := s.st, s.embeddedActivities.sessionID
	s.mu.Unlock()

	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return s.withBoardGrant(ctx, account, id, func(call context.Context, client *rest.Client, testMode bool, current func() bool) (any, error) {
		allowed := func() bool {
			kind, ok := st.ActivityChannel(account, lease.guildID, lease.channelID, 0, sessionID)
			return ok && kind == types.ChannelGuildSpace && current()
		}
		if !allowed() {
			return nil, context.Canceled
		}
		if testMode {
			if err := verifyBoardDeveloper(call, client); err != nil {
				return nil, err
			}
		}
		raw, err := client.Do(call, http.MethodGet, rest.Endpoints.ApplicationPublic(lease.applicationID.String()), nil, nil)
		var app struct {
			ID       snowflake.ID `json:"id"`
			Surfaces []int        `json:"embedded_surfaces"`
		}
		if err != nil || json.Unmarshal(raw, &app) != nil || app.ID != lease.applicationID {
			return nil, errors.New("activity application unavailable")
		}
		if len(app.Surfaces) == 0 {
			return nil, ErrBoardTicketUnsupported
		}
		if !allowed() {
			return nil, context.Canceled
		}
		ticket, err := client.MainActivityTicket(call, lease.applicationID, lease.channelID)
		if err != nil {
			return nil, err
		}
		if !allowed() {
			return nil, context.Canceled
		}
		return struct {
			Ticket string `json:"ticket"`
		}{ticket}, nil
	})
}
