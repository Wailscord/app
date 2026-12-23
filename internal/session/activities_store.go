package session

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *Session) authorizedBoardLocked(account snowflake.ID, id string) *embeddedActivityLease {
	lease := s.activityLeaseLocked(account, id)
	if lease == nil || lease.applicationID != whiteboardApplicationID || !time.Now().Before(lease.grant.expires) ||
		s.embeddedActivities.instances[lease.instanceID].ApplicationID != lease.applicationID {
		return nil
	}
	return lease
}

func verifyBoardDeveloper(ctx context.Context, client *rest.Client) error {
	allowed, err := client.ApplicationTestMode(ctx, whiteboardApplicationID)
	if err != nil || !allowed {
		return errors.New("developer access to Whiteboard is unavailable")
	}
	return nil
}

func (s *Session) CheckEmbeddedActivityPurchase(ctx context.Context, account snowflake.ID, id string) error {
	s.mu.Lock()
	lease := s.authorizedBoardLocked(account, id)
	if lease == nil {
		s.mu.Unlock()
		return ErrNotLoggedIn
	}
	testMode := lease.grant.testMode
	s.mu.Unlock()
	if !testMode {
		return ctx.Err()
	}
	_, err := s.withBoardGrant(ctx, account, id, func(call context.Context, client *rest.Client, _ bool, _ func() bool) (any, error) {
		return nil, verifyBoardDeveloper(call, client)
	})
	return err
}

func (s *Session) withBoardGrant(ctx context.Context, account snowflake.ID, id string,
	read func(context.Context, *rest.Client, bool, func() bool) (any, error)) (json.RawMessage, error) {
	r, err := s.activityRequest(ctx, account, id)
	if err != nil {
		return nil, err
	}
	defer r.cancel()
	s.mu.Lock()
	if s.authorizedBoardLocked(account, id) != r.lease {
		s.mu.Unlock()
		return nil, ErrNotLoggedIn
	}
	grant := r.lease.grant
	s.mu.Unlock()

	call, cancel := context.WithDeadline(r.ctx, grant.expires)
	defer cancel()
	current := func() bool {
		s.mu.Lock()
		defer s.mu.Unlock()
		return call.Err() == nil && s.conn == r.conn && s.st == r.state && s.authorizedBoardLocked(account, id) == r.lease
	}
	rows, err := read(call, r.rest, grant.testMode, current)
	var raw json.RawMessage
	if err == nil && rows != nil {
		raw, err = json.Marshal(rows)
	}
	if !current() {
		return nil, context.Canceled
	}
	return raw, err
}

func (s *Session) ReadEmbeddedActivityStore(ctx context.Context, account snowflake.ID, lease string, skus bool) (json.RawMessage, error) {
	return s.withBoardGrant(ctx, account, lease, func(call context.Context, client *rest.Client, testMode bool, current func() bool) (any, error) {
		if skus {
			return client.ActivitySKUs(call, whiteboardApplicationID, testMode, current)
		}
		return client.ActivityEntitlements(call, whiteboardApplicationID, account)
	})
}

func (s *Session) EmbeddedActivityReceipt(ctx context.Context, account snowflake.ID, lease string, sku snowflake.ID, ids []snowflake.ID) (json.RawMessage, error) {
	return s.withBoardGrant(ctx, account, lease, func(call context.Context, client *rest.Client, testMode bool, current func() bool) (any, error) {
		if testMode {
			if err := verifyBoardDeveloper(call, client); err != nil {
				return nil, err
			}
			if !current() {
				return nil, context.Canceled
			}
		}
		return client.ActivityReceipt(call, whiteboardApplicationID, account, sku, ids, testMode)
	})
}
