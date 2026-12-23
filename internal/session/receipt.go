package session

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *Session) Receipt(ctx context.Context, accountID snowflake.ID, body json.RawMessage) (json.RawMessage, func() error, error) {
	scope, err := s.captureRequestScope()
	if err != nil {
		return nil, nil, err
	}
	if accountID == 0 || scope.userID != accountID.String() {
		return nil, nil, ErrNotLoggedIn
	}
	check := func() error {
		if !s.requestCurrent(scope) {
			return context.Canceled
		}
		return ctx.Err()
	}
	raw, _, err := s.requestForScope(ctx, scope, http.MethodPost, rest.Endpoints.BillingInvoicePDF(), nil, body, RequestOptions{})
	return raw, check, err
}
