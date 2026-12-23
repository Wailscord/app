package app

import (
	"context"
	"crypto/rand"
	"errors"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/session"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type mainActivityInvite struct {
	ctx      context.Context
	cancel   context.CancelFunc
	presence *session.MainActivityPresence
	party    string
	busy     bool
}

func (h *mainActivityHost) canInviteToRoom() bool {
	l := h.location
	return l.joined() && l.guildID != 0 &&
		h.session.State().ActivityRoomPermissions(h.room()).Has(types.PermCreateInstantInvite)
}

func (r *mainActivityRPC) openInvite(cmd mainActivityCommand) any {
	if cmd.Event != "" || !cmd.noArgs() {
		return mainActivityError{4000, "An invitation does not accept a destination."}
	}
	h := r.host
	event := MainActivityEvent{Type: "activityInvite", RequestID: rand.Text()}
	invite := &mainActivityInvite{}
	switch {
	case h.location.surface == appChannelSurface || h.location.channelID == 0:
		if r.presence != nil {
			invite.party = r.presence.InviteParty()
		}
		if invite.party == "" {
			return mainActivityError{5006, "No eligible activity for this application."}
		}
		event.Type = "partyInvite"
		invite.presence = r.presence
	case h.location.guildID == 0:
		return mainActivityError{4003, "This activity is not in a server."}
	case !h.canInviteToRoom():
		return mainActivityError{4006, "Cannot invite to this activity."}
	}
	invite.ctx, invite.cancel = r.reviewContext()
	pending := h.beginDecision(invite.ctx, event)
	if pending == nil {
		invite.cancel()
		return mainActivityError{4002, "The activity is not visible."}
	}
	h.layoutMu.Lock()
	pending.invite = invite
	h.layoutMu.Unlock()
	go func() {
		defer invite.cancel()
		h.waitDecision(invite.ctx, pending, event)
	}()
	return nil
}

func (h *mainActivityHost) checkInviteParty() {
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	if h.pending != nil {
		invite := h.pending.invite
		if invite != nil && invite.presence != nil && invite.presence.InviteParty() != invite.party {
			invite.cancel()
		}
	}
}

func (h *mainActivityHost) withInvite(ctx context.Context, requestID string, party bool, action func(context.Context, *mainActivityInvite) error) error {
	h.layoutMu.Lock()
	d := h.pending
	if d == nil || d.id != requestID || d.answered || d.invite == nil || d.invite.busy || (d.invite.presence != nil) != party {
		h.layoutMu.Unlock()
		return errors.New("activity invitation expired")
	}
	invite := d.invite
	invite.busy = true
	h.layoutMu.Unlock()
	defer func() {
		h.layoutMu.Lock()
		invite.busy = false
		h.layoutMu.Unlock()
	}()
	call, cancel := context.WithTimeout(invite.ctx, 15*time.Second)
	defer cancel()
	stop := context.AfterFunc(ctx, cancel)
	defer stop()
	valid := func() bool { return ctx.Err() == nil && call.Err() == nil && h.lease.valid() }
	if !valid() {
		return context.Canceled
	}
	err := action(call, invite)
	if !valid() {
		return context.Canceled
	}
	return err
}

func (s *AppService) CreateMainActivityInvite(ctx context.Context, id, requestID string, opts rest.ActivityInviteOptions, document string) (string, error) {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return "", err
	}
	return h.createInvite(ctx, requestID, opts)
}

func (h *mainActivityHost) createInvite(ctx context.Context, requestID string, opts rest.ActivityInviteOptions) (string, error) {
	var code string
	err := h.withInvite(ctx, requestID, false, func(call context.Context, _ *mainActivityInvite) error {
		if !h.canInviteToRoom() {
			return errors.New("activity invitations are unavailable here")
		}
		var err error
		code, err = h.rest.CreateActivityInvite(call, h.app.ID, h.location.guildID, h.location.channelID, opts)
		if err == nil && !h.canInviteToRoom() {
			return context.Canceled
		}
		return err
	})
	if err != nil {
		return "", err
	}
	return code, nil
}

func (s *AppService) SendMainActivityInvite(ctx context.Context, id, requestID string, channel snowflake.ID, audience state.GameInviteAudience, document string) (APIResponse, error) {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return APIResponse{}, err
	}
	err = h.withInvite(ctx, requestID, true, func(call context.Context, invite *mainActivityInvite) error {
		if invite.presence.InviteParty() != invite.party || !h.session.State().CanInviteFromFrame(h.account, h.sessionID, h.app.ID, invite.party, channel, audience) {
			return errors.New("the party or recipient changed")
		}
		return h.rest.SendGameInvite(call, channel, h.app.ID, h.sessionID, invite.party)
	})
	return gameInviteResponse(nil, err)
}
