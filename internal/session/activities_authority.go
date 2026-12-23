package session

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type embeddedActivityLease struct {
	id            string
	instanceID    string
	launchID      string
	locationID    string
	channelID     snowflake.ID
	guildID       snowflake.ID
	applicationID snowflake.ID
	ticketAfter   time.Time
	generation    uint64
	ctx           context.Context
	cancel        context.CancelFunc
	stopOAuth     func()
	grant         activityGrant
	moment        *embeddedMoment
	grants        *boardGrants
}

type embeddedActivityPublication struct {
	owner    *embeddedActivityLease
	activity map[string]any
}

type embeddedActivityRevision struct {
	owner    *embeddedActivityLease
	revision uint64
}

type embeddedActivityState struct {
	conn         *gateway.Conn
	generation   uint64
	sessionID    string
	ctx          context.Context
	cancel       context.CancelFunc
	instances    map[string]types.ActivityInstance
	channelRows  map[channelActivityKey]types.ActivityInstance
	channels     map[snowflake.ID]*ChannelActivity
	appChannels  map[*AppChannelWatch]struct{}
	positions    map[snowflake.ID]appChannelPosition
	leases       map[string]*embeddedActivityLease
	activities   map[snowflake.ID]embeddedActivityPublication
	main         *embeddedActivityPublication
	revisions    map[snowflake.ID]embeddedActivityRevision
	nextRevision uint64
}

func (s *Session) activeActivitySessionLocked(account snowflake.ID, sessionID string) bool {
	live := &s.embeddedActivities
	return s.activeAccount(account) && live.conn == s.conn && live.ctx != nil && live.ctx.Err() == nil && sessionID != "" && sessionID == live.sessionID
}

func (s *Session) clearEmbeddedActivitiesLocked() {
	previous := s.embeddedActivities
	for _, lease := range previous.leases {
		if lease.stopOAuth != nil {
			lease.stopOAuth()
		}
	}
	for _, channel := range previous.channels {
		channel.releaseLocked(false)
	}
	previous.cancelAppChannels()
	if previous.cancel != nil {
		previous.cancel()
	}
	s.embeddedActivities = embeddedActivityState{generation: previous.generation + 1}
}

func (s *Session) beginEmbeddedActivityReady(raw json.RawMessage) {
	var ready struct {
		SessionID string `json:"session_id"`
	}
	if json.Unmarshal(raw, &ready) != nil {
		ready.SessionID = ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.clearEmbeddedActivitiesLocked()
	if s.conn == nil || s.runCtx == nil || ready.SessionID == "" {
		return
	}
	activity := &s.embeddedActivities
	activity.conn, activity.sessionID = s.conn, ready.SessionID
	activity.ctx, activity.cancel = context.WithCancel(s.runCtx)
	activity.instances = make(map[string]types.ActivityInstance)
	activity.channelRows = make(map[channelActivityKey]types.ActivityInstance)
	activity.channels = make(map[snowflake.ID]*ChannelActivity)
	activity.leases = make(map[string]*embeddedActivityLease)
	activity.activities = make(map[snowflake.ID]embeddedActivityPublication)
	activity.revisions = make(map[snowflake.ID]embeddedActivityRevision)
}

type activityGuild struct {
	ID        snowflake.ID             `json:"id"`
	Instances []types.ActivityInstance `json:"activity_instances"`
}

type activityChange struct {
	guilds  []activityGuild
	v2      *types.ActivityInstance
	removed snowflake.ID
	replace bool
}

func parseActivityChange(dispatch gateway.Dispatch) (activityChange, bool) {
	switch dispatch.Type {
	case "READY", "READY_SUPPLEMENTAL":
		var payload struct {
			Guilds []activityGuild `json:"guilds"`
		}
		err := json.Unmarshal(dispatch.Data, &payload)
		return activityChange{guilds: payload.Guilds, replace: true}, err == nil
	case "GUILD_CREATE":
		var guild activityGuild
		err := json.Unmarshal(dispatch.Data, &guild)
		return activityChange{guilds: []activityGuild{guild}, removed: guild.ID}, err == nil && guild.ID != 0
	case "CHANNEL_DELETE", "GUILD_DELETE":
		var removed struct {
			ID snowflake.ID `json:"id"`
		}
		err := json.Unmarshal(dispatch.Data, &removed)
		return activityChange{removed: removed.ID}, err == nil && removed.ID != 0
	case "EMBEDDED_ACTIVITY_UPDATE_V2":
		var instance types.ActivityInstance
		err := json.Unmarshal(dispatch.Data, &instance)
		return activityChange{v2: &instance}, err == nil
	}
	return activityChange{}, false
}

func (s *Session) onEmbeddedActivityDispatch(dispatch gateway.Dispatch) {
	change, applies := parseActivityChange(dispatch)
	s.mu.Lock()
	changed := false
	defer func() {
		s.mu.Unlock()
		if changed {
			s.bus.Publish(localActivityTopic, nil)
		}
	}()
	activity := &s.embeddedActivities
	if activity.ctx == nil || activity.ctx.Err() != nil {
		return
	}
	if applies {
		activity.applyChange(change, dispatch.Type == "CHANNEL_DELETE", s.userID)
	}
	if dispatch.Type == boardGrantCreated || dispatch.Type == boardGrantDeleted {
		s.queueBoardGrantLocked(dispatch)
	}
	s.checkAppChannelsLocked(dispatch)
	for _, channel := range activity.channels {
		if channel.checkAccessLocked(dispatch) && applies {
			channel.observeLocked(change.v2)
		}
	}
	if !applies {
		return
	}
	for id, lease := range activity.leases {
		instance, present := activity.instances[lease.instanceID]
		if !present || instance.LaunchID != lease.launchID || instance.Location.ID != lease.locationID ||
			instance.Location.ChannelID != lease.channelID || instance.Location.GuildID != lease.guildID {
			s.closeEmbeddedActivityLocked(id, lease)
			changed = true
		}
	}
}

func (a *embeddedActivityState) applyChange(change activityChange, channelDelete bool, userID string) {
	if change.replace {
		clear(a.instances)
		clear(a.channelRows)
	}
	if change.removed != 0 {
		removed := func(instance types.ActivityInstance) bool {
			if channelDelete {
				return instance.Location.ChannelID == change.removed
			}
			return instance.Location.GuildID == change.removed
		}
		for key, instance := range a.channelRows {
			if removed(instance) {
				delete(a.channelRows, key)
			}
		}
		for id, instance := range a.instances {
			if removed(instance) {
				delete(a.instances, id)
			}
		}
	}
	for _, guild := range change.guilds {
		for _, instance := range guild.Instances {
			if guild.ID != 0 && instance.Location.GuildID == guild.ID {
				a.replaceInstance(instance, userID)
			}
		}
	}
	if change.v2 != nil {
		a.replaceInstance(*change.v2, userID)
	}
}

func (a *embeddedActivityState) replaceInstance(instance types.ActivityInstance, userID string) {
	if instance.ApplicationID != whiteboardApplicationID {
		a.recordChannelInstance(instance)
		return
	}
	if instance.Location.Kind != "gc" {
		return
	}
	for id, previous := range a.instances {
		if previous.ApplicationID == instance.ApplicationID && previous.Location.ID == instance.Location.ID {
			delete(a.instances, id)
		}
	}
	for _, participant := range instance.Participants {
		if participant.UserID.String() == userID && participant.SessionID == a.sessionID && instance.InstanceID != "" && instance.LaunchID != "" {
			a.instances[instance.InstanceID] = instance
			break
		}
	}
}

func (s *Session) OpenEmbeddedActivity(accountID snowflake.ID, sessionID string, applicationID snowflake.ID, instanceID string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	activity := &s.embeddedActivities
	if s.conn == nil || !s.ready.Load() || s.userID != accountID.String() || activity.conn != s.conn || activity.ctx == nil || activity.ctx.Err() != nil || sessionID != activity.sessionID {
		return "", ErrNotLoggedIn
	}
	instance, ok := activity.instances[instanceID]
	if !ok || instance.ApplicationID != applicationID || applicationID != whiteboardApplicationID {
		return "", errors.New("activity instance is not joined by this session")
	}
	id := rand.Text()
	ctx, cancel := context.WithCancel(activity.ctx)
	activity.leases[id] = &embeddedActivityLease{
		id: id, applicationID: applicationID, instanceID: instanceID, generation: activity.generation, ctx: ctx, cancel: cancel,
		launchID: instance.LaunchID, locationID: instance.Location.ID, channelID: instance.Location.ChannelID, guildID: instance.Location.GuildID,
	}
	return id, nil
}

func (s *Session) closeEmbeddedActivityLocked(id string, lease *embeddedActivityLease) {
	activity := &s.embeddedActivities
	if lease.stopOAuth != nil {
		lease.stopOAuth()
	}
	lease.cancel()
	delete(activity.leases, id)
	if activity.activities[lease.applicationID].owner == lease {
		delete(activity.activities, lease.applicationID)
	}
	if activity.revisions[lease.applicationID].owner == lease {
		delete(activity.revisions, lease.applicationID)
	}
}

func (s *Session) WaitEmbeddedActivityEnd(ctx context.Context, account snowflake.ID, id string) error {
	s.mu.Lock()
	lease := s.embeddedActivities.leases[id]
	if lease == nil || s.userID != account.String() {
		s.mu.Unlock()
		return ErrNotLoggedIn
	}
	s.mu.Unlock()
	select {
	case <-lease.ctx.Done():
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (s *Session) CloseEmbeddedActivity(accountID snowflake.ID, id string) error {
	s.mu.Lock()
	lease := s.embeddedActivities.leases[id]
	if s.userID != accountID.String() || lease == nil {
		s.mu.Unlock()
		return ErrNotLoggedIn
	}
	s.closeEmbeddedActivityLocked(id, lease)
	s.mu.Unlock()
	s.bus.Publish(localActivityTopic, nil)
	return nil
}

type embeddedActivityRequest struct {
	ctx        context.Context
	cancel     context.CancelFunc
	rest       *rest.Client
	state      *state.State
	lease      *embeddedActivityLease
	generation uint64
	conn       *gateway.Conn
}

func (s *Session) activityLeaseLocked(account snowflake.ID, id string) *embeddedActivityLease {
	activity := &s.embeddedActivities
	lease := activity.leases[id]
	if !s.activeAccount(account) || activity.conn != s.conn || lease == nil || lease.generation != activity.generation || lease.ctx.Err() != nil {
		return nil
	}
	return lease
}

func (s *Session) activityRequest(ctx context.Context, accountID snowflake.ID, id string) (*embeddedActivityRequest, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	lease := s.activityLeaseLocked(accountID, id)
	if lease == nil {
		return nil, ErrNotLoggedIn
	}
	bound, cancel := context.WithCancel(ctx)
	stop := context.AfterFunc(lease.ctx, cancel)
	if lease.ctx.Err() != nil {
		cancel()
	}
	return &embeddedActivityRequest{
		ctx: bound, cancel: func() { stop(); cancel() }, rest: s.rest.WithHeader("Authorization", s.token), state: s.st,
		lease: lease, generation: lease.generation, conn: s.conn,
	}, nil
}

func (s *Session) activityRequestCurrent(request *embeddedActivityRequest) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.activityRequestCurrentLocked(request)
}

func (s *Session) activityRequestCurrentLocked(request *embeddedActivityRequest) bool {
	activity := &s.embeddedActivities
	return request.ctx.Err() == nil && request.lease.ctx.Err() == nil && s.conn == request.conn && activity.generation == request.generation && activity.leases[request.lease.id] == request.lease
}

func (s *Session) localEmbeddedActivities() []embeddedActivityPublication {
	s.mu.Lock()
	defer s.mu.Unlock()
	activity := &s.embeddedActivities
	if activity.conn != s.conn || s.conn == nil || activity.ctx == nil || activity.ctx.Err() != nil {
		return nil
	}
	size := len(activity.activities)
	if activity.main != nil {
		size++
	}
	publications := make([]embeddedActivityPublication, 0, size)
	if current := activity.main; current != nil && current.owner.ctx.Err() == nil {
		publications = append(publications, *current)
	}
	for _, publication := range activity.activities {
		if publication.owner.ctx.Err() == nil {
			publications = append(publications, publication)
		}
	}
	return publications
}
