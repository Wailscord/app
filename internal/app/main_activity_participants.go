package app

import (
	"bytes"
	"encoding/json"
	"fmt"
	"slices"
	"time"

	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

const participantEvent = "ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE"

type mainActivityParticipants struct {
	Participants []state.ActivityUser `json:"participants"`
}

func (h *mainActivityHost) readUser(id snowflake.ID) any {
	if id == h.account {
		user, ok := h.session.State().Me()
		if !ok || user.ID != id {
			return mainActivityError{4009, "Activity authorization required."}
		}
		return state.ProjectActivityUser(&user)
	}
	if h.channel != nil {
		if instance, valid := h.channel.Instance(); valid {
			return participantUser(h.session.State(), instance, id)
		}
	}
	return nil
}

func participantUser(st *state.State, instance types.ActivityInstance, id snowflake.ID) any {
	for _, row := range instance.Participants {
		if row.UserID == id {
			if user, ok := st.User(id); ok && user.Username != "" {
				return state.ProjectActivityUser(&user)
			}
			break
		}
	}
	return nil
}

func connectedParticipants(st *state.State, instance types.ActivityInstance) mainActivityParticipants {
	seen := make(map[snowflake.ID]bool, len(instance.Participants))
	users := make([]state.ActivityUser, 0, len(instance.Participants))
	for _, row := range instance.Participants {
		if row.UserID == 0 || seen[row.UserID] {
			continue
		}
		seen[row.UserID] = true
		user, ok := st.User(row.UserID)
		if !ok || user.Username == "" {
			continue
		}
		participant := state.ProjectActivityUser(&user)
		if guild := instance.Location.GuildID; guild != 0 {
			if member, ok := st.Member(guild, user.ID); ok {
				participant.Nickname = member.Nick
			}
		}
		users = append(users, participant)
	}
	return mainActivityParticipants{Participants: users}
}

func (h *mainActivityHost) participants() mainActivityParticipants {
	if h.channel != nil {
		if instance, valid := h.channel.Instance(); valid {
			return connectedParticipants(h.session.State(), instance)
		}
	}
	return mainActivityParticipants{Participants: []state.ActivityUser{}}
}

func (r *mainActivityRPC) participantUpdate() (activityPacket, bool) {
	data, err := json.Marshal(r.host.participants())
	if err != nil || bytes.Equal(r.lastParticipants, data) || !time.Now().Before(r.expires) {
		return activityPacket{}, false
	}
	r.lastParticipants = data
	return activityDispatch(participantEvent, r.lastParticipants), true
}

func (cmd mainActivityCommand) singleID() (string, snowflake.ID) {
	var args map[string]string
	if cmd.Event == "" && json.Unmarshal(cmd.Args, &args) == nil && len(args) == 1 {
		for key, value := range args {
			if id, err := snowflake.Parse(value); err == nil && id != 0 && id.String() == value {
				return key, id
			}
		}
	}
	return "", 0
}

func (cmd mainActivityCommand) idArg(key string) snowflake.ID {
	name, id := cmd.singleID()
	if name != key {
		return 0
	}
	return id
}

func (h *mainActivityHost) room() state.ActivityRoom {
	return state.ActivityRoom{
		Account: h.account, SessionID: h.sessionID, Guild: h.location.guildID, Channel: h.location.channelID,
		AppChannel: h.location.surface == appChannelSurface, VoiceApp: h.location.surface == voiceChannelSurface,
		Application: h.app.ID, Bot: h.app.Bot.ID,
	}
}

func (r *mainActivityRPC) memberGrant(guild snowflake.ID) *mainActivityError {
	if guild == 0 {
		return &mainActivityError{4000, "Invalid guild member request."}
	}
	if guild != r.host.location.guildID || !slices.Contains(r.scopes, "guilds.members.read") {
		return &mainActivityError{4006, "This membership is not available to the activity."}
	}
	return nil
}

func (r *mainActivityRPC) selfMember(guild snowflake.ID) any {
	if denied := r.memberGrant(guild); denied != nil {
		return *denied
	}
	h := r.host
	member, color, allowed := h.session.State().ActivitySelfMember(h.room())
	if !allowed {
		return mainActivityError{4006, "This membership is not available to the activity."}
	}
	if member.UserID == 0 {
		return nil
	}
	var colorString *string
	if color != 0 {
		value := fmt.Sprintf("#%06x", color)
		colorString = &value
	}
	roles := member.Roles
	if roles == nil {
		roles = []snowflake.ID{}
	}
	return map[string]any{
		"user_id": member.UserID, "guild_id": guild, "nick": member.Nick, "avatar": member.Avatar,
		"avatar_decoration_data": state.ActivityDecoration(member.AvatarDecorationData), "banner": member.Banner,
		"roles": roles, "joined_at": member.JoinedAt, "premium_since": member.PremiumSince,
		"communication_disabled_until": member.CommunicationDisabledUntil, "pending": member.Pending,
		"flags": member.Flags, "color_string": colorString,
	}
}

func (r *mainActivityRPC) readChannel(cmd mainActivityCommand) any {
	h := r.host
	l := h.location
	denied := mainActivityError{4006, "This channel is not available to the activity."}
	if l.guildID == 0 || l.channelID == 0 {
		return denied
	}
	st := h.session.State()
	channelRead := slices.Contains(r.scopes, "guilds.channels.read")
	if cmd.Command == "GET_CHANNEL_PERMISSIONS" {
		if cmd.Event != "" || !cmd.noArgs() || !channelRead && !slices.Contains(r.scopes, "guilds.members.read") {
			return denied
		}
		perms := st.ActivityRoomPermissions(h.room())
		if perms == 0 {
			return denied
		}
		return map[string]string{"permissions": perms.String()}
	}
	if cmd.idArg("channel_id") != l.channelID || !channelRead && !slices.Contains(r.scopes, "guilds") {
		return denied
	}
	ch, ok := st.ActivityRoomChannel(h.room())
	if !ok {
		return denied
	}
	return map[string]any{
		"id": l.channelID, "guild_id": l.guildID, "name": ch.Name, "type": ch.Type, "topic": ch.Topic,
		"bitrate": ch.Bitrate, "user_limit": ch.UserLimit, "position": ch.Position,
		"messages": []struct{}{}, "voice_states": []struct{}{},
	}
}
