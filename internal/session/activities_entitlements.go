package session

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	boardGrantCreated = "ENTITLEMENT_CREATE"
	boardGrantDeleted = "ENTITLEMENT_DELETE"
)

type boardGrants struct {
	created string
	deleted string
	events  chan BoardGrantEvent
}

type BoardGrantEvent struct {
	Name         string                   `json:"name"`
	Subscription string                   `json:"subscription"`
	Entitlement  rest.ActivityEntitlement `json:"entitlement"`
}

func (q *boardGrants) subscription(name string) *string {
	if name == boardGrantCreated {
		return &q.created
	}
	return &q.deleted
}

func (s *Session) SubscribeBoardGrants(ctx context.Context, account snowflake.ID, id, name string, enable bool) (string, error) {
	if name != boardGrantCreated && name != boardGrantDeleted {
		return "", errors.New("unknown entitlement event")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	lease := s.authorizedBoardLocked(account, id)
	if lease == nil || ctx.Err() != nil {
		return "", ErrNotLoggedIn
	}
	if lease.grants == nil {
		if !enable {
			return "", nil
		}
		lease.grants = &boardGrants{events: make(chan BoardGrantEvent, 32)}
	}
	key := lease.grants.subscription(name)
	if !enable {
		*key = ""
	} else if *key == "" {
		*key = rand.Text()
	}
	return *key, nil
}

func (s *Session) queueBoardGrantLocked(dispatch gateway.Dispatch) {
	var row rest.ActivityEntitlement
	for id, lease := range s.embeddedActivities.leases {
		q := lease.grants
		if q == nil || *q.subscription(dispatch.Type) == "" {
			continue
		}
		if row.ID == 0 {
			account, err := snowflake.Parse(s.userID)
			if err != nil || json.Unmarshal(dispatch.Data, &row) != nil || !row.Matches(whiteboardApplicationID, account, dispatch.Type == boardGrantDeleted) {
				return
			}
		}
		if s.authorizedBoardLocked(row.UserID, id) != lease {
			continue
		}
		select {
		case q.events <- BoardGrantEvent{dispatch.Type, *q.subscription(dispatch.Type), row}:
		default:
			lease.cancel()
		}
	}
}

func (s *Session) NextBoardGrant(ctx context.Context, account snowflake.ID, id string) (BoardGrantEvent, error) {
	s.mu.Lock()
	lease := s.authorizedBoardLocked(account, id)
	if lease == nil || lease.grants == nil {
		s.mu.Unlock()
		return BoardGrantEvent{}, ErrNotLoggedIn
	}
	q := lease.grants
	wait, cancel := context.WithDeadline(ctx, lease.grant.expires)
	s.mu.Unlock()
	defer cancel()
	for {
		select {
		case <-wait.Done():
			return BoardGrantEvent{}, wait.Err()
		case <-lease.ctx.Done():
			return BoardGrantEvent{}, context.Canceled
		case event := <-q.events:
			s.mu.Lock()
			valid := wait.Err() == nil && s.authorizedBoardLocked(account, id) == lease
			current := *q.subscription(event.Name) == event.Subscription
			s.mu.Unlock()
			if !valid {
				return BoardGrantEvent{}, context.Canceled
			}
			if current {
				return event, nil
			}
		}
	}
}
