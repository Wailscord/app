package session

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *Session) ResolveInvite(ctx context.Context, code, inputValue string, eventID *snowflake.ID) (json.RawMessage, error) {
	rc, _ := s.LoginREST()
	if rc == nil {
		return nil, ErrNotLoggedIn
	}
	query := rest.InviteQuery{InputValue: inputValue, WithGuildExperiments: true}
	if eventID != nil {
		if eventID.IsZero() {
			return nil, errors.New("invalid scheduled event ID")
		}
		query.GuildScheduledEventID = *eventID
	}
	return rc.ResolveInvite(ctx, code, query)
}

func (s *Session) ResolveSignedOutGift(ctx context.Context, code string) (json.RawMessage, error) {
	return s.rest.LoggedOut(ctx, http.MethodGet, rest.Endpoints.GiftCodeResolve(code)+
		"?with_application=true&with_subscription_plan=true", nil)
}

func (s *Session) ResolveSignedOutInvite(ctx context.Context, code string) (json.RawMessage, error) {
	return s.rest.ResolveInvite(ctx, code, rest.InviteQuery{InputValue: code})
}
