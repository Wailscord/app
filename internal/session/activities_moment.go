package session

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

type embeddedMoment struct {
	id        string
	ctx       context.Context
	cancel    context.CancelFunc
	image     rest.MultipartFile
	caption   string
	attempted []snowflake.ID
	busy      bool
}

func (s *Session) PreviewEmbeddedActivityMoment(ctx context.Context, account snowflake.ID, leaseID, id string,
	load func(context.Context, string) (rest.MultipartFile, string, error)) (rest.MultipartFile, error) {
	r, err := s.activityRequest(ctx, account, leaseID)
	if err != nil {
		return rest.MultipartFile{}, err
	}
	defer r.cancel()
	s.mu.Lock()
	lease := r.lease
	grant := lease.grant
	if !s.activityRequestCurrentLocked(r) || id == "" || len(id) > 128 || lease.moment != nil || !time.Now().Before(grant.expires) {
		s.mu.Unlock()
		return rest.MultipartFile{}, errors.New("activity moment unavailable")
	}
	deadline := time.Now().Add(5 * time.Minute)
	if grant.expires.Before(deadline) {
		deadline = grant.expires
	}
	life, cancel := context.WithDeadline(lease.ctx, deadline)
	m := &embeddedMoment{id: id, ctx: life, cancel: cancel}
	lease.moment = m
	context.AfterFunc(life, func() {
		s.mu.Lock()
		if lease.moment == m {
			lease.moment = nil
		}
		s.mu.Unlock()
	})
	s.mu.Unlock()
	stop := context.AfterFunc(life, r.cancel)
	defer stop()
	file, caption, err := load(r.ctx, grant.name)
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.activityRequestCurrentLocked(r) || life.Err() != nil || lease.moment != m {
		err = context.Canceled
	}
	if err != nil {
		cancel()
		return rest.MultipartFile{}, err
	}
	m.image, m.caption = file, caption
	return file, nil
}

func (s *Session) CloseEmbeddedActivityMoment(account snowflake.ID, leaseID, id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	lease := s.embeddedActivities.leases[leaseID]
	if lease != nil && s.userID == account.String() && lease.moment != nil && lease.moment.id == id {
		lease.moment.cancel()
		lease.moment = nil
	}
}

func (s *Session) SendEmbeddedActivityMoment(ctx context.Context, account snowflake.ID, leaseID, id string, channel snowflake.ID, audience state.GameInviteAudience) error {
	r, err := s.activityRequest(ctx, account, leaseID)
	if err != nil {
		return err
	}
	defer r.cancel()
	s.mu.Lock()
	m := r.lease.moment
	if m == nil || m.id != id || len(m.image.Data) == 0 || m.busy || m.ctx.Err() != nil ||
		len(m.attempted) >= 10 || slices.Contains(m.attempted, channel) || !s.activityRequestCurrentLocked(r) {
		s.mu.Unlock()
		return errors.New("activity moment expired or already used")
	}
	sessionID := s.embeddedActivities.sessionID
	m.busy = true
	m.attempted = append(m.attempted, channel)
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		m.busy = false
		s.mu.Unlock()
	}()
	stop := context.AfterFunc(m.ctx, r.cancel)
	defer stop()
	check := func() error {
		if m.ctx.Err() != nil || !s.activityRequestCurrent(r) {
			return context.Canceled
		}
		if !r.state.CanShareActivity(account, sessionID, channel, audience, true) {
			return errors.New("activity moment destination changed")
		}
		return nil
	}
	err = r.rest.SendActivityShare(r.ctx, account, channel, m.caption, []rest.MultipartFile{m.image}, check)
	if m.ctx.Err() != nil || !s.activityRequestCurrent(r) {
		return context.Canceled
	}
	return err
}
