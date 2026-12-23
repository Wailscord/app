package app

import (
	"context"
	"errors"
	"net/url"
	"strconv"

	"github.com/Wailscord/app/internal/session"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	appChannelSurface   = 1
	voiceChannelSurface = 2
)

type mainActivityLocation struct {
	channelID, guildID               snowflake.ID
	instanceID, launchID, locationID string
	guildSpace                       bool
	surface                          int
	testOrigin                       string
	testURL                          string
	shimV2                           bool
}

func (l mainActivityLocation) assignedFrame() bool {
	return l.channelID != 0 && l.guildID != 0 && (l.surface == appChannelSurface || l.surface == voiceChannelSurface)
}

func (l mainActivityLocation) matches(q url.Values) bool {
	if l.surface != 0 {
		return l.channelID != 0 && l.guildID != 0 && q.Get("surface") == strconv.Itoa(l.surface) && q.Get("instance_id") == "example-cl-instance" &&
			q.Get("channel_id") == l.channelID.String() && q.Get("guild_id") == l.guildID.String() && !q.Has("launch_id") && !q.Has("location_id")
	}
	if l.channelID == 0 {
		return q.Get("surface") == "0" && q.Get("instance_id") == "example-cl-instance" &&
			!q.Has("channel_id") && !q.Has("guild_id") && !q.Has("launch_id") && !q.Has("location_id")
	}
	if q.Get("channel_id") != l.channelID.String() || q.Get("instance_id") != l.instanceID ||
		q.Get("launch_id") != l.launchID || q.Get("location_id") != l.locationID {
		return false
	}
	if l.guildID == 0 && q.Has("guild_id") || l.guildID != 0 && q.Get("guild_id") != l.guildID.String() {
		return false
	}
	return l.guildSpace && q.Get("surface") == "5" || !l.guildSpace && !q.Has("surface")
}

func (l mainActivityLocation) apply(q url.Values) {
	q.Set("channel_id", l.channelID.String())
	if l.guildID != 0 {
		q.Set("guild_id", l.guildID.String())
	}
	if l.surface != 0 {
		q.Set("surface", strconv.Itoa(l.surface))
		return
	}
	q.Del("discord_frame_refresh")
	q.Set("instance_id", l.instanceID)
	q.Set("launch_id", l.launchID)
	q.Set("location_id", l.locationID)
	if l.guildSpace {
		q.Set("surface", "5")
	} else {
		q.Del("surface")
	}
}

func (h *mainActivityHost) bindChannelFrame(target session.ChannelActivityTarget) error {
	watch, err := h.session.WatchAppChannel(h.account, h.sessionID, h.app.ID, h.app.Bot.ID, h.app.ProjectID, target)
	if err != nil {
		return err
	}
	h.appRoom = watch
	live := watch.Context()
	if target.GuildSource {
		h.source.channelID, h.source.guildID = target.ChannelID, target.GuildID
	} else {
		if target.AppChannel {
			h.location.surface = appChannelSurface
		} else {
			h.location.surface = voiceChannelSurface
		}
		h.toasts = make(chan MainActivityToast, toastBurst)
		h.location.channelID, h.location.guildID = target.ChannelID, target.GuildID
		h.location.apply(h.query)
	}
	guard := h.lease.guard
	h.lease.guard = func() bool { return live.Err() == nil && guard() }
	stop := context.AfterFunc(live, h.lease.revoke)
	context.AfterFunc(h.ctx, func() { stop(); watch.Close() })
	return nil
}

func (h *mainActivityHost) frameTicket(ctx context.Context) (string, error) {
	if !h.lease.valid() {
		return "", session.ErrNotLoggedIn
	}
	if h.source.channelID != 0 {
		return h.rest.ChannelFrameTicket(ctx, h.app.ID, h.source.channelID, 0)
	}
	if h.location.surface != 0 {
		return h.rest.ChannelFrameTicket(ctx, h.app.ID, h.location.channelID, h.location.surface)
	}
	return h.rest.MainActivityTicket(ctx, h.app.ID, h.location.channelID)
}

func (h *mainActivityHost) join(ctx context.Context, target session.ChannelActivityTarget) error {
	if target.ChannelID == 0 || target.BotID != 0 && (target.GuildID != 0 || h.app.Bot.ID != target.BotID) {
		return errors.New("the selected activity channel is not available")
	}
	channel, err := h.session.JoinChannelActivity(ctx, h.account, h.sessionID, h.app.ID, target, func(ctx context.Context) error {
		if !h.lease.valid() {
			return session.ErrNotLoggedIn
		}
		ticket, err := h.rest.MainActivityTicket(ctx, h.app.ID, target.ChannelID)
		if err != nil {
			return err
		}
		h.query.Set("discord_proxy_ticket", ticket)
		return nil
	})
	if err != nil {
		return err
	}
	instance, ok := channel.Instance()
	ch, visible := h.session.State().Channel(target.ChannelID)
	if !ok || !visible || !h.lease.valid() {
		channel.Close()
		return session.ErrNotLoggedIn
	}
	h.channel = channel
	h.location = mainActivityLocation{
		channelID: instance.Location.ChannelID, guildID: instance.Location.GuildID,
		instanceID: instance.InstanceID, launchID: instance.LaunchID, locationID: instance.Location.ID,
		guildSpace: ch.Type == types.ChannelGuildSpace,
		testOrigin: h.location.testOrigin, testURL: h.location.testURL, shimV2: h.location.shimV2,
	}
	h.location.apply(h.query)
	guard := h.lease.guard
	h.lease.guard = func() bool {
		select {
		case <-channel.Done():
			return false
		default:
			return guard()
		}
	}
	go func() {
		select {
		case <-channel.Done():
			h.lease.revoke()
		case <-h.ctx.Done():
		}
		channel.Close()
	}()
	return nil
}
