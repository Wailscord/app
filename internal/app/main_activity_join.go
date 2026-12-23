package app

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	activityJoinEvent    = "ACTIVITY_JOIN"
	activityJoinLifetime = 2 * time.Minute
)

type activityJoins struct {
	mu      sync.Mutex
	pending *activityJoin
	running map[*mainActivityHost]chan struct{}
}

type activityJoin struct {
	application, account snowflake.ID
	sessionID, secret    string
	expires              time.Time
}

func (j *activityJoins) put(join activityJoin) {
	j.mu.Lock()
	defer j.mu.Unlock()
	j.pending = &join
	for h, ready := range j.running {
		if h.app.ID != join.application {
			continue
		}
		select {
		case ready <- struct{}{}:
		default:
		}
	}
}

func (j *activityJoins) take(h *mainActivityHost) (string, bool) {
	j.mu.Lock()
	defer j.mu.Unlock()
	p := j.pending
	if p == nil || p.application != h.app.ID || p.account != h.account || p.sessionID != h.sessionID {
		return "", false
	}
	j.pending = nil
	return p.secret, time.Now().Before(p.expires)
}

func (j *activityJoins) watch(h *mainActivityHost) (<-chan struct{}, func()) {
	ready := make(chan struct{}, 1)
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.running == nil {
		j.running = make(map[*mainActivityHost]chan struct{})
	}
	j.running[h] = ready
	return ready, func() {
		j.mu.Lock()
		delete(j.running, h)
		j.mu.Unlock()
	}
}

func (s *AppService) PrepareActivityJoin(ctx context.Context, account snowflake.ID, session string, req GameJoinRequest, document string) (APIResponse, error) {
	command, err := s.gameCommand(ctx, account, session, document)
	if err != nil {
		return APIResponse{}, err
	}
	defer command.cancel()
	st := s.c.sess.State()
	target := req.Target
	target.Embedded = true
	eligible := func() bool {
		return st.GameJoinAccess(account, session, target, req.ChannelID, req.MessageID, time.Now())
	}
	unavailable := errors.New("activity invitation no longer available")
	if !eligible() {
		return APIResponse{}, unavailable
	}
	secret, err := command.rest.GameJoinSecret(command.ctx, target.UserID, target.ApplicationID, target.ActivitySessionID, req.ChannelID, req.MessageID)
	if command.valid() != nil {
		return APIResponse{}, unavailable
	}
	if err != nil {
		return response(nil, err)
	}
	if !eligible() {
		return APIResponse{}, unavailable
	}
	s.c.activityJoins.put(activityJoin{
		application: target.ApplicationID, account: account, sessionID: session, secret: secret, expires: time.Now().Add(activityJoinLifetime),
	})
	return response(nil, nil)
}

func (r *mainActivityRPC) subscribeJoin(cmd mainActivityCommand) any {
	if !cmd.noArgs() {
		return mainActivityError{4000, "Join subscriptions do not accept arguments."}
	}
	r.joinSubscribed = cmd.Command == "SUBSCRIBE"
	return map[string]string{"evt": cmd.Event}
}

func (r *mainActivityRPC) consumeJoin() (activityPacket, bool) {
	h := r.host
	if !r.joinSubscribed || h.joins == nil {
		return activityPacket{}, false
	}
	secret, ok := h.joins.take(h)
	if !ok {
		return activityPacket{}, false
	}
	const play = 0
	return activityDispatch(activityJoinEvent, map[string]any{
		"application_id": h.app.ID, "applicationId": h.app.ID, "secret": secret, "intent": play,
	}), true
}
