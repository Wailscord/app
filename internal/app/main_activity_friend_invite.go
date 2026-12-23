package app

import (
	"context"
	"crypto/rand"
	jsonv2 "encoding/json/v2"
	"slices"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

const activityInviteScope = "activities.invites.write"

func (r *mainActivityRPC) requestFriendInvite(cmd mainActivityCommand) []activityPacket {
	fail := func(code int, reason string) []activityPacket {
		return []activityPacket{cmd.reply(mainActivityError{code, reason})}
	}
	if !r.authorized() {
		return fail(4009, "Activity authorization required.")
	}
	if !slices.Contains(r.scopes, activityInviteScope) && !slices.Contains(r.scopes, "dm_channels.messages.write") {
		return fail(4006, "Activity invitation permission required.")
	}
	var args struct {
		UserID  string `json:"user_id"`
		Content string `json:"content"`
	}
	if cmd.Event != "" || jsonv2.Unmarshal(cmd.Args, &args, jsonv2.RejectUnknownMembers(true)) != nil ||
		args.Content != "" && !validDialogText(args.Content, 1024, true) {
		return fail(4000, "Invalid activity invitation.")
	}
	friend, err := snowflake.Parse(args.UserID)
	if err != nil || friend == 0 || friend.String() != args.UserID {
		return fail(4000, "Invalid activity invitation.")
	}
	h := r.host
	if !h.location.joined() {
		return fail(5006, "No eligible activity for this application.")
	}
	var group []snowflake.ID
	if h.location.guildID == 0 {
		ch, ok := h.session.State().Channel(h.location.channelID)
		if !ok || ch.Type != types.ChannelGroupDM || ch.Managed {
			return fail(4005, "Cannot invite to this conversation.")
		}
		group = ch.RecipientIDs
	} else if !h.canInviteToRoom() {
		return fail(4006, "Cannot invite to this activity.")
	}
	event := MainActivityEvent{Type: "friendInvite", RequestID: rand.Text(), UserID: args.UserID, Message: args.Content}
	ctx, cancel := r.reviewContext()
	pending := h.beginDecision(ctx, event)
	if pending == nil {
		cancel()
		return fail(4002, "The activity is not visible.")
	}
	cmd.Args = nil
	go func() {
		defer cancel()
		defer h.finishDecision()
		var result any = mainActivityError{1000, "Failed to invite user."}
		if h.present(ctx, pending, event) {
			status := "inviteFailed"
			if h.sendFriendInvite(ctx, friend, group, event.Message) {
				status, result = "inviteSent", nil
			}
			if h.lease.valid() && !h.notify(status) {
				h.lease.revoke()
				return
			}
		}
		if !h.post(cmd.reply(result)) {
			h.lease.revoke()
		}
	}()
	return nil
}

func (h *mainActivityHost) sendFriendInvite(ctx context.Context, friend snowflake.ID, group []snowflake.ID, prefix string) bool {
	call, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	room := h.room()
	check := func(dm *types.Channel) error {
		if call.Err() != nil || !h.lease.valid() || !h.session.State().CanInviteActivityFriend(room, friend, group, dm) {
			return context.Canceled
		}
		return nil
	}
	err := h.rest.InviteActivityFriend(call, room.Account, room.Application, room.Guild, room.Channel, friend, prefix, check)
	return err == nil && call.Err() == nil && h.lease.valid()
}
