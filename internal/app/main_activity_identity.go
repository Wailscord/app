package app

import (
	"bytes"
	"encoding/json"

	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	currentUserEvent   = "CURRENT_USER_UPDATE"
	currentMemberEvent = "CURRENT_GUILD_MEMBER_UPDATE"
)

type activityIdentitySubscription struct {
	guild   snowflake.ID
	changes <-chan struct{}
	cancel  func()
	last    json.RawMessage
}

func (s *activityIdentitySubscription) stop() {
	if s.cancel != nil {
		s.cancel()
		*s = activityIdentitySubscription{}
	}
}

func (r *mainActivityRPC) subscribeIdentity(cmd mainActivityCommand) any {
	event := cmd.Event
	sub := &r.currentUser
	var guild snowflake.ID
	if event == currentMemberEvent {
		sub = &r.currentMember
		cmd.Event = ""
		guild = cmd.idArg("guild_id")
		if denied := r.memberGrant(guild); denied != nil {
			return *denied
		}
	} else if !cmd.noArgs() {
		return mainActivityError{4000, "This subscription does not accept arguments."}
	}
	if cmd.Command == "UNSUBSCRIBE" {
		sub.stop()
	} else {
		st := r.host.session.State()
		if guild != 0 && st.ActivityRoomPermissions(r.host.room()) == 0 {
			return mainActivityError{4006, "This membership is not available to the activity."}
		}
		if sub.changes == nil {
			sub.guild = guild
			sub.changes, sub.cancel = st.WatchActivityIdentity(guild)
		}
	}
	return map[string]string{"evt": event}
}

func (r *mainActivityRPC) identityUpdate(event string) (activityPacket, bool) {
	sub := &r.currentUser
	if event == currentMemberEvent {
		sub = &r.currentMember
	}
	if sub.changes == nil || !r.authorized() {
		return activityPacket{}, false
	}
	var snapshot any
	if event == currentMemberEvent {
		snapshot = r.selfMember(sub.guild)
	} else {
		snapshot = r.host.readUser(r.host.account)
	}
	if _, failed := snapshot.(mainActivityError); failed || snapshot == nil {
		sub.last = nil
		return activityPacket{}, false
	}
	data, err := json.Marshal(snapshot)
	if err != nil || bytes.Equal(data, sub.last) {
		return activityPacket{}, false
	}
	sub.last = data
	return activityDispatch(event, sub.last), true
}
