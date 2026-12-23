package app

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/sdk/snowflake"
)

const closeNormal = 1000

type MainActivityFailure struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type mainActivityRPC struct {
	host                *mainActivityHost
	ready               bool
	closed              *MainActivityFailure
	loaded              bool
	user                gameRPCUser
	expires             time.Time
	stopOAuth           func()
	presence            *session.MainActivityPresence
	refreshAfter        time.Time
	linkAfter           time.Time
	toastBudget         activityToastBudget
	linkSubscribed      bool
	linkChecked         bool
	joinSubscribed      bool
	layoutSubscriptions map[string]bool
	scopes              []string
	updates             <-chan struct{}
	lastParticipants    json.RawMessage
	currentUser         activityIdentitySubscription
	currentMember       activityIdentitySubscription
	quests              map[snowflake.ID]*state.ActivityQuestWatch
	questChanges        chan struct{}
	entitlements        chan activityEntitlementEvent
	subscriptions       map[string]*activityEntitlementSubscription
	relationships       *state.ActivityRelationshipWatch
}

type mainActivityCommand struct {
	Command string          `json:"cmd"`
	Nonce   string          `json:"nonce"`
	Event   string          `json:"evt"`
	Args    json.RawMessage `json:"args"`
	files   []string
}

type mainActivityError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func (h *mainActivityHost) run() {
	defer h.lease.revoke()
	rpc := mainActivityRPC{host: h}
	defer rpc.logout()
	timeout := time.NewTimer(30 * time.Second)
	defer timeout.Stop()
	select {
	case <-h.claimed:
	case <-timeout.C:
		return
	case <-h.ctx.Done():
		return
	}
	joins, stopJoins := h.joins.watch(h)
	defer stopJoins()
	for {
		select {
		case <-h.ctx.Done():
			return
		case <-timeout.C:
			if !rpc.ready {
				return
			}
			rpc.logout()
		case <-h.layoutChanged:
			if !rpc.sendLayoutUpdates() {
				return
			}
		case <-joins:
			if packet, ok := rpc.consumeJoin(); ok && !h.post(packet) {
				return
			}
		case <-rpc.updates:
			if !h.lease.valid() {
				return
			}
			if !time.Now().Before(rpc.expires) {
				rpc.logout()
				continue
			}
			if update, changed := rpc.participantUpdate(); changed && !h.post(update) {
				return
			}
		case <-rpc.currentUser.changes:
			if packet, ok := rpc.identityUpdate(currentUserEvent); ok && !h.post(packet) {
				return
			}
		case <-rpc.currentMember.changes:
			if packet, ok := rpc.identityUpdate(currentMemberEvent); ok && !h.post(packet) {
				return
			}
		case <-rpc.questChanges:
			if !rpc.sendQuestUpdates() {
				return
			}
		case <-rpc.relationships.Changes():
			if packet, ok := rpc.relationshipUpdate(); ok && !h.post(packet) {
				return
			}
		case event := <-rpc.entitlements:
			if packet, ok := rpc.entitlementUpdate(event); ok && !h.post(packet) {
				return
			}
		case packet := <-h.inbox:
			if !rpc.receive(packet, timeout) {
				return
			}
		}
	}
}

func (r *mainActivityRPC) receive(packet string, timeout *time.Timer) bool {
	h := r.host
	if !h.lease.valid() {
		return false
	}
	if !r.expires.IsZero() && !time.Now().Before(r.expires) {
		r.logout()
	}
	if packet == "audible" || packet == "silent" {
		return !h.location.shimV2 || h.notify(packet)
	}
	if packet == "popin" {
		h.layoutMu.Lock()
		h.bounds.PopOut, h.bounds.Visible = false, false
		h.layoutMu.Unlock()
		return h.notify("popIn")
	}
	if packet == "expand" {
		h.layoutMu.Lock()
		eligible := h.bounds.Visible && h.bounds.passive && h.pending == nil
		h.layoutMu.Unlock()
		return !eligible || h.notify("expand")
	}
	ready, expires := r.ready, r.expires
	out, closeFrame := r.handle(packet)
	if closeFrame {
		h.notify("close", r.closed)
		return false
	}
	if !ready && r.ready {
		timeout.Stop()
		if !h.notify("ready") {
			return false
		}
	}
	if !r.expires.IsZero() && expires != r.expires {
		timeout.Reset(time.Until(r.expires))
	}
	for _, frame := range out {
		if !h.post(frame) {
			return false
		}
	}
	return true
}

func (h *mainActivityHost) post(frame activityPacket) bool {
	if message, ok := frame[1].(map[string]any); ok && message["evt"] == "FRAME_DEEP_LINK" {
		h.layoutMu.Lock()
		defer h.layoutMu.Unlock()
		if !h.bounds.Visible || h.pending != nil {
			return true
		}
	}
	payload, err := json.Marshal(frame)
	if len(payload) > mainActivityReplyLimit {
		message, _ := frame[1].(map[string]any)
		cmd, _ := message["cmd"].(string)
		nonce, _ := message["nonce"].(string)
		if cmd == "" || nonce == "" {
			return false
		}
		request := mainActivityCommand{Command: cmd, Nonce: nonce}
		payload, err = json.Marshal(request.reply(mainActivityError{1000, "Activity response too large."}))
	}
	return err == nil && h.lease.valid() && h.view.post(h.ctx, 1, payload) == nil
}

func (h *mainActivityHost) notify(kind string, failure ...*MainActivityFailure) bool {
	event := MainActivityEvent{Type: kind}
	if len(failure) != 0 {
		event.Failure = failure[0]
	}
	if kind == "ready" {
		if h.location.joined() {
			event.Room = &session.ChannelActivityTarget{
				ChannelID: h.location.channelID, GuildID: h.location.guildID, InstanceID: h.location.instanceID,
			}
		}
		h.layoutMu.Lock()
		h.canFloat = event.Room != nil || h.location.channelID == 0 && (h.standaloneHello || h.location.matches(h.query))
		h.layoutMu.Unlock()
	}
	select {
	case h.events <- event:
		return true
	case <-h.ctx.Done():
	case <-time.After(5 * time.Second):
	}
	return false
}

func (r *mainActivityRPC) logout() {
	if err := r.host.setInteractivePIP(false); err != nil {
		r.host.lease.revoke()
	}
	if r.stopOAuth != nil {
		r.stopOAuth()
		r.stopOAuth = nil
	}
	for _, sub := range r.subscriptions {
		sub.cancel()
	}
	r.subscriptions, r.entitlements = nil, nil
	r.currentUser.stop()
	r.currentMember.stop()
	r.stopRelationships()
	for _, watch := range r.quests {
		watch.Close()
	}
	r.quests, r.questChanges = nil, nil
	if r.presence != nil {
		r.presence.Close()
		r.presence = nil
	}
	r.user = gameRPCUser{}
	r.expires = time.Time{}
	r.scopes, r.updates, r.lastParticipants = nil, nil, nil
}

type activityPacket [2]any

func activityDispatch(event string, data any) activityPacket {
	return activityPacket{1, map[string]any{"cmd": "DISPATCH", "evt": event, "nonce": nil, "data": data}}
}

func (r *mainActivityRPC) handle(packet string) ([]activityPacket, bool) {
	h := r.host
	if packet == "loaded" && !r.loaded {
		r.loaded = true
		params := make(map[string]string, len(h.query))
		for key, values := range h.query {
			params[key] = values[0]
		}
		h.standaloneHello = h.location.channelID == 0 && h.location.matches(h.query)
		h.query = nil
		return []activityPacket{{3, params}}, false
	}
	var files []string
	if packet == "share" {
		input := h.staged.Load()
		if input == nil {
			return nil, false
		}
		defer h.staged.Store(nil)
		packet, files = input.packet, input.files
	}
	var frame []json.RawMessage
	if json.Unmarshal([]byte(packet), &frame) != nil || len(frame) != 2 || files != nil && string(frame[0]) != "1" {
		return nil, false
	}
	switch string(frame[0]) {
	case "0":
		var hello struct {
			Version  int    `json:"v"`
			ClientID string `json:"client_id"`
			FrameID  string `json:"frame_id"`
			Encoding string `json:"encoding"`
		}
		if r.ready || json.Unmarshal(frame[1], &hello) != nil || hello.Version != 1 || hello.ClientID != h.app.ID.String() || hello.FrameID != h.frameID || hello.Encoding != "" && hello.Encoding != "json" {
			return nil, false
		}
		r.ready = true
		return []activityPacket{activityDispatch("READY", map[string]any{"v": 1, "config": map[string]string{"api_endpoint": "//discord.com/api", "environment": "production", "cdn_host": "cdn.discordapp.com"}})}, false
	case "2":
		var close struct {
			Code    *int   `json:"code"`
			Message string `json:"message"`
		}
		if !r.ready || json.Unmarshal(frame[1], &close) != nil || close.Code == nil {
			return nil, false
		}
		if *close.Code != closeNormal {
			r.closed = &MainActivityFailure{Code: *close.Code}
			if validDialogText(close.Message, 200, false) {
				r.closed.Message = close.Message
			}
		}
		return nil, true
	case "1":
		var command mainActivityCommand
		if !r.ready || json.Unmarshal(frame[1], &command) != nil || command.Command == "" || len(command.Command) > 128 || command.Nonce == "" || len(command.Nonce) > 128 {
			return nil, false
		}
		if files != nil {
			if command.Command != "SHARE_CONTENT" {
				return nil, false
			}
			command.files = files
		}
		return r.handleCommand(command), false
	}
	return nil, false
}

func (r *mainActivityRPC) handleCommand(command mainActivityCommand) []activityPacket {
	h := r.host
	switch command.Command {
	case "SHOW_CONFIRM_MODAL":
		return h.showDialog(command)
	case "RELAUNCH_FRAME":
		return h.requestRelaunch(command)
	case "OPEN_CONTEXT_MENU":
		return h.showMenu(command)
	case "OPEN_USER_PROFILE", "OPEN_USER_POPOUT", "OPEN_GAME_PROFILE", "OPEN_MEDIA_VIEWER":
		return h.showViewer(command)
	case "SHARE_LINK", "SHARE_CONTENT", "OPEN_SHARE_MOMENT_DIALOG":
		return r.requestShare(command)
	case "SHARE_INTERACTION":
		return r.requestCommandShare(command)
	case "INITIATE_IMAGE_UPLOAD":
		return r.requestImage(command)
	case "INVITE_USER_EMBEDDED":
		return r.requestFriendInvite(command)
	case "START_PURCHASE":
		return r.requestPurchase(command)
	}
	data := r.execute(command)
	out := []activityPacket{command.reply(data)}
	if _, failed := data.(mainActivityError); failed || command.Command != "SUBSCRIBE" {
		return out
	}
	switch command.Event {
	case activityLayoutEvent, activityPIPEvent, frameLayoutEvent:
		if command.Event != frameLayoutEvent || !h.location.joined() {
			out = append(out, layoutPacket(command.Event, r.layoutSubscriptions[command.Event]))
		}
	case "FRAME_DEEP_LINK":
		if event, ok := r.consumeChannelLink(); ok {
			out = append(out, event)
		}
	case activityJoinEvent:
		if event, ok := r.consumeJoin(); ok {
			out = append(out, event)
		}
	case currentUserEvent, currentMemberEvent:
		if update, changed := r.identityUpdate(command.Event); changed {
			out = append(out, update)
		}
	case participantEvent:
		if update, changed := r.participantUpdate(); changed {
			out = append(out, update)
		}
	}
	return out
}

func (cmd mainActivityCommand) reply(data any) activityPacket {
	var event any
	if _, failed := data.(mainActivityError); failed {
		event = "ERROR"
	}
	return activityPacket{1, map[string]any{"cmd": cmd.Command, "evt": event, "nonce": cmd.Nonce, "data": data}}
}

func (h *mainActivityHost) launchContext() map[string]any {
	launch := struct {
		CustomID   string `json:"custom_id,omitempty"`
		ReferrerID string `json:"referrer_id,omitempty"`
	}{h.link.CustomID, h.link.ReferrerID}
	surface := map[string]any{"type": h.location.surface}
	if h.source.channelID != 0 {
		surface["channel_id"], surface["guild_id"] = h.source.channelID, h.source.guildID
	} else if h.location.channelID != 0 {
		surface["channel_id"] = h.location.channelID
		if h.location.guildID != 0 {
			surface["guild_id"] = h.location.guildID
		}
	}
	return map[string]any{"surface": surface, "launch": launch, "platform": activityPlatform}
}

func (r *mainActivityRPC) execute(cmd mainActivityCommand) any {
	h := r.host
	switch cmd.Command {
	case "SEND_ANALYTICS_EVENT", "CAPTURE_LOG":
		return mainActivityError{4006, "Activity telemetry is disabled."}
	case "GET_PLATFORM_BEHAVIORS":
		return map[string]bool{"iosKeyboardResizesView": true}
	case "GET_CONTEXT":
		return h.launchContext()
	case "SET_FRAME_RELAUNCH_DEEP_LINK":
		return r.setRelaunchLink(cmd)
	case "SUBSCRIBE", "UNSUBSCRIBE":
		switch cmd.Event {
		case "FRAME_DEEP_LINK":
			if !h.acceptsChannelLink() {
				return mainActivityError{4006, "This frame cannot receive app channel links."}
			}
			if !cmd.noArgs() {
				return mainActivityError{4000, "App channel subscriptions do not accept arguments."}
			}
			r.linkSubscribed = cmd.Command == "SUBSCRIBE"
			return map[string]string{"evt": cmd.Event}
		case activityLayoutEvent, activityPIPEvent, frameLayoutEvent:
			return r.subscribeLayout(cmd)
		case activityJoinEvent:
			return r.subscribeJoin(cmd)
		}
	case "SHOW_TOAST":
		return r.showToast(cmd)
	case "SHOW_TOOLTIP", "HIDE_TOOLTIP":
		return h.updateTooltip(cmd)
	case "OPEN_EXTERNAL_LINK":
		return r.externalLink(cmd)
	case "AUTHORIZE":
		if !r.expires.IsZero() {
			return mainActivityError{4002, "Already authenticated."}
		}
		code, err := h.authorize(cmd.Args)
		if err != nil {
			return mainActivityError{5000, "Authorization was canceled or could not be completed."}
		}
		return map[string]string{"code": code}
	case "AUTHENTICATE":
		if !r.expires.IsZero() {
			return mainActivityError{4002, "Already authenticated."}
		}
		return r.authenticate(cmd.Args)
	}
	if !r.authorized() {
		return mainActivityError{4009, "Activity authorization required."}
	}
	return r.executeAuthorized(cmd)
}

func (r *mainActivityRPC) executeAuthorized(cmd mainActivityCommand) any {
	h := r.host
	switch cmd.Command {
	case "GET_CURRENT_USER", "USER_SETTINGS_GET_LOCALE":
		if cmd.Event != "" || !cmd.noArgs() {
			return mainActivityError{4000, "This command does not accept arguments or events."}
		}
		if cmd.Command == "USER_SETTINGS_GET_LOCALE" {
			return map[string]string{"locale": h.session.Identity().Locale()}
		}
		return h.readUser(h.account)
	case "GET_USER":
		id := cmd.idArg("id")
		if id == 0 {
			return mainActivityError{4000, "Invalid user request."}
		}
		return h.readUser(id)
	case "GET_RELATIONSHIPS":
		return r.relationshipCommand(cmd)
	case "GET_CURRENT_USER_GUILD_MEMBER":
		return r.selfMember(cmd.idArg("guild_id"))
	case "GET_QUEST", "GET_QUEST_ENROLLMENT_STATUS":
		return h.readQuest(cmd)
	case "QUEST_START_TIMER":
		return h.startQuestTimer(cmd)
	case "OPEN_INVITE_DIALOG":
		return r.openInvite(cmd)
	case "GET_SKUS", "GET_SKUS_EMBEDDED", "GET_ENTITLEMENTS", "GET_ENTITLEMENTS_EMBEDDED":
		return r.readStore(cmd)
	case "GET_CHANNEL", "GET_CHANNEL_PERMISSIONS":
		return r.readChannel(cmd)
	case "GET_ACTIVITY_INSTANCE_CONNECTED_PARTICIPANTS":
		return h.participants()
	case "SUBSCRIBE", "UNSUBSCRIBE":
		switch cmd.Event {
		case relationshipEvent:
			return r.relationshipCommand(cmd)
		case currentUserEvent, currentMemberEvent:
			return r.subscribeIdentity(cmd)
		case questEnrollmentEvent:
			return r.subscribeQuest(cmd)
		case entitlementCreate, entitlementDelete:
			return r.subscribeEntitlements(cmd)
		case participantEvent:
			if cmd.Command == "UNSUBSCRIBE" {
				r.updates, r.lastParticipants = nil, nil
			} else if h.channel != nil {
				r.updates = h.channel.Updates()
			}
			return map[string]string{"evt": cmd.Event}
		}
	case "SET_CONFIG":
		return r.configurePIP(cmd)
	case "SET_ACTIVITY":
		return r.setActivity(cmd.Args)
	case "REQUEST_PROXY_TICKET_REFRESH":
		if cmd.Event != "" || !cmd.noArgs() {
			return mainActivityError{4000, "This command does not accept arguments or events."}
		}
		if time.Now().Before(r.refreshAfter) {
			return mainActivityError{4002, "Activity ticket was just refreshed."}
		}
		r.refreshAfter = time.Now().Add(30 * time.Second)
		ctx, cancel := context.WithTimeout(h.ctx, 10*time.Second)
		defer cancel()
		ticket, err := h.frameTicket(ctx)
		if err != nil || !r.authorized() || ctx.Err() != nil {
			return mainActivityError{1000, "Ticket refresh failed."}
		}
		return map[string]string{"ticket": ticket}
	}
	return mainActivityError{4002, "Unsupported activity command."}
}

func (r *mainActivityRPC) setActivity(raw json.RawMessage) any {
	if r.presence == nil {
		return mainActivityError{4006, "Activity sharing was not authorized."}
	}
	var args struct {
		Activity json.RawMessage `json:"activity"`
	}
	if json.Unmarshal(raw, &args) == nil {
		if status, err := r.presence.Publish(args.Activity); err == nil {
			r.host.checkInviteParty()
			return status
		}
	}
	return mainActivityError{4000, "Invalid activity status."}
}

func (h *mainActivityHost) readQuest(cmd mainActivityCommand) any {
	var id snowflake.ID
	if cmd.Command == "GET_QUEST_ENROLLMENT_STATUS" {
		id = cmd.idArg("quest_id")
		if id == 0 {
			return mainActivityError{4000, "Invalid quest request."}
		}
	} else if cmd.Event != "" || !cmd.noArgs() {
		return mainActivityError{4000, "This command does not accept arguments or events."}
	}
	q := h.session.State().ActivityQuest(h.account, h.app.ID, id)
	if q.ID != 0 {
		return activityQuestReply(q, id != 0)
	}
	if id != 0 {
		return mainActivityError{4002, "Quest not found: " + id.String()}
	}
	return mainActivityError{4002, "No eligible quests found"}
}

func (h *mainActivityHost) startQuestTimer(cmd mainActivityCommand) any {
	id := cmd.idArg("quest_id")
	if id == 0 {
		return mainActivityError{4000, "Invalid quest request."}
	}
	q := h.session.State().ActivityQuest(h.account, h.app.ID, id)
	if q.ID == 0 {
		return mainActivityError{4002, "Quest not found: " + id.String()}
	}
	if q.EnrolledAt == "" {
		return mainActivityError{4002, "User is not enrolled in quest"}
	}
	select {
	case h.events <- MainActivityEvent{Type: "questTimer", QuestID: id.String()}:
		return map[string]bool{"success": true}
	case <-h.ctx.Done():
	case <-time.After(5 * time.Second):
	}
	return mainActivityError{1000, "The Quest timer did not start."}
}

const questEnrollmentEvent = "QUEST_ENROLLMENT_STATUS_UPDATE"

func (r *mainActivityRPC) subscribeQuest(cmd mainActivityCommand) any {
	cmd.Event = ""
	id := cmd.idArg("quest_id")
	if id == 0 {
		return mainActivityError{4000, "Invalid quest request."}
	}
	watch := r.quests[id]
	if cmd.Command == "UNSUBSCRIBE" {
		if watch != nil {
			watch.Close()
			delete(r.quests, id)
			if len(r.quests) == 0 {
				r.questChanges = nil
			}
		}
	} else if watch == nil {
		if len(r.quests) >= 64 {
			return mainActivityError{4000, "Too many Quest subscriptions."}
		}
		if r.questChanges == nil {
			r.questChanges = make(chan struct{}, 1)
		}
		h := r.host
		watch = h.session.State().WatchActivityQuest(h.account, h.app.ID, id, r.questChanges)
		if watch == nil {
			return mainActivityError{4002, "Quest not found: " + id.String()}
		}
		if r.quests == nil {
			r.quests = make(map[snowflake.ID]*state.ActivityQuestWatch)
		}
		r.quests[id] = watch
	} else if r.host.session.State().ActivityQuest(r.host.account, r.host.app.ID, id).ID == 0 {
		return mainActivityError{4002, "Quest not found: " + id.String()}
	}
	return map[string]string{"evt": questEnrollmentEvent}
}

func (r *mainActivityRPC) sendQuestUpdates() bool {
	for _, watch := range r.quests {
		if packet, ok := r.questUpdate(watch); ok && !r.host.post(packet) {
			return false
		}
	}
	return true
}

func (r *mainActivityRPC) questUpdate(watch *state.ActivityQuestWatch) (activityPacket, bool) {
	if r.authorized() {
		if q := watch.Take(); q.ID != 0 {
			return activityDispatch(questEnrollmentEvent, activityQuestReply(q, true)), true
		}
	}
	return activityPacket{}, false
}

func (cmd mainActivityCommand) noArgs() bool {
	var args map[string]json.RawMessage
	return len(cmd.Args) == 0 || json.Unmarshal(cmd.Args, &args) == nil && len(args) == 0
}

func (r *mainActivityRPC) authorized() bool {
	h := r.host
	return h.app.ID != 0 && h.account != 0 && r.user.ID == h.account && slices.Contains(r.scopes, "identify") &&
		time.Now().Before(r.expires) && h.ctx.Err() == nil && h.lease.valid()
}

func (r *mainActivityRPC) readStore(cmd mainActivityCommand) any {
	if cmd.Event != "" || !cmd.noArgs() {
		return mainActivityError{4000, "This command does not accept arguments or events."}
	}
	h := r.host
	ctx, cancel := context.WithTimeout(h.ctx, min(10*time.Second, time.Until(r.expires)))
	defer cancel()
	var result any
	var err error
	key := "skus"
	switch cmd.Command {
	case "GET_SKUS", "GET_SKUS_EMBEDDED":
		result, err = h.rest.ActivitySKUs(ctx, h.app.ID, h.location.testOrigin != "", r.authorized)
	case "GET_ENTITLEMENTS", "GET_ENTITLEMENTS_EMBEDDED":
		key = "entitlements"
		result, err = h.rest.ActivityEntitlements(ctx, h.app.ID, h.account)
	}
	if !r.authorized() {
		return mainActivityError{4009, "Activity authorization required."}
	}
	if err != nil || ctx.Err() != nil {
		return mainActivityError{1000, "Could not read the activity store."}
	}
	if strings.HasSuffix(cmd.Command, "_EMBEDDED") {
		return map[string]any{key: result}
	}
	return result
}

func (r *mainActivityRPC) authenticate(raw json.RawMessage) any {
	h := r.host
	var args struct {
		Token string `json:"access_token"`
	}
	failure := mainActivityError{4009, "Activity authorization could not be verified."}
	if json.Unmarshal(raw, &args) != nil || args.Token == "" || len(args.Token) > 8192 || strings.ContainsAny(args.Token, "\r\n") {
		return failure
	}
	ctx, cancel := context.WithTimeout(h.ctx, 10*time.Second)
	defer cancel()
	stop := h.session.WatchOAuthToken(args.Token, h.lease.markRevoked)
	defer func() {
		if r.stopOAuth == nil {
			stop()
		}
	}()
	result, err := h.rest.EmbeddedActivityAuthorization(ctx, args.Token)
	if err != nil || !h.lease.valid() {
		return failure
	}
	auth, expires, err := validateGameRPCAuth(result, h.app.ID, h.account, time.Now())
	if err != nil || !slices.Contains(auth.Scopes, "identify") || auth.User.Username == "" || auth.Application.Name == "" {
		return failure
	}
	if slices.Contains(auth.Scopes, "rpc.activities.write") {
		r.presence, err = h.session.NewMainActivityPresence(h.ctx, h.account, h.sessionID, h.app.ID, h.app.Name, expires)
		if err != nil {
			return failure
		}
	}
	r.user, r.expires, r.scopes, r.stopOAuth = auth.User, expires, auth.Scopes, stop
	auth.AccessToken = args.Token
	return auth
}
