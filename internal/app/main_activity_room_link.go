package app

import (
	"context"
	"errors"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
)

func (s *AppService) CreateActivityRoomLink(ctx context.Context, id string, target state.ActivityMenuTarget, opts rest.ActivityInviteOptions, document string) (string, error) {
	return s.activityRoomLink(ctx, id, target, &opts, document)
}

func (s *AppService) ShareActivityRoomLink(ctx context.Context, id string, target state.ActivityMenuTarget, document string) error {
	_, err := s.activityRoomLink(ctx, id, target, nil, document)
	return err
}

func (s *AppService) activityRoomLink(ctx context.Context, id string, target state.ActivityMenuTarget, opts *rest.ActivityInviteOptions, document string) (string, error) {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return "", err
	}
	if h.channel == nil {
		return "", errors.New("no joined activity")
	}
	joined, ok := h.channel.Instance()
	if !ok {
		return "", context.Canceled
	}
	return h.activityRoomLink(ctx, &joined, target, opts)
}

func (h *mainActivityHost) activityRoomLink(ctx context.Context, joined *types.ActivityInstance, target state.ActivityMenuTarget, opts *rest.ActivityInviteOptions) (string, error) {
	l := h.location
	if !l.joined() || l.guildID == 0 || h.testOrigin != "" || l.testOrigin != "" || l.testURL != "" ||
		l.instanceID != joined.InstanceID || l.locationID != joined.Location.ID || l.launchID != joined.LaunchID {
		return "", errors.New("activity room unavailable")
	}
	call, cancel := context.WithTimeout(h.ctx, 15*time.Second)
	defer cancel()
	stop := context.AfterFunc(ctx, cancel)
	defer stop()
	room := h.room()
	st := h.session.State()
	allowed := st.ActivityMenuGuard(room, joined, target, opts == nil)
	check := func() error {
		if ctx.Err() != nil || call.Err() != nil || !allowed() || h.session.State() != st || !h.lease.valid() {
			return context.Canceled
		}
		return nil
	}
	var code string
	var err error
	if opts == nil {
		err = h.rest.ShareActivityRoomLink(call, room.Account, room.Application, room.Guild, room.Channel, target.ChannelID, check)
	} else {
		if err := check(); err != nil {
			return "", err
		}
		code, err = h.rest.CreateActivityRoomLink(call, room.Application, room.Guild, room.Channel, *opts)
	}
	if err != nil {
		return "", err
	}
	if err := check(); err != nil {
		return "", err
	}
	return code, nil
}
