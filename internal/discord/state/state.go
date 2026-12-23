package state

import (
	"encoding/json"
	"fmt"
	"sync"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
)

const DefaultMessageLimit = 200

const typingTimeout = 10 * time.Second

type State struct {
	mu        sync.RWMutex
	now       func() time.Time
	msgLimit  int
	accountID string

	me          types.User
	accessRev   accountAccessRevision
	screenPerks ScreenPerks
	extra       obj

	users           map[snowflake.ID]types.User
	identityWatches map[chan struct{}]snowflake.ID

	guilds       map[snowflake.ID]*guildState
	guildOrder   []snowflake.ID
	joinRequests map[snowflake.ID]obj

	channels      map[snowflake.ID]types.Channel
	messages      map[snowflake.ID]*msgCache
	readySeq      uint64
	gatewaySeq    int64
	memberChanged bool

	presences   map[snowflake.ID]map[snowflake.ID]presenceEntry
	presenceSeq uint64

	readStates       map[readStateKey]types.ReadState
	readStateVersion int64

	guildSettings        map[snowflake.ID]guildSettings
	guildSettingsVersion int64
	notificationFlags    int64
	stageAgeGate         bool
	requestPreviewGate   bool
	family               familyAccess
	library              libraryPrivacy
	quests               activityQuestStore
	voiceApps            voiceAppRollout
	eclairUploads        bool
	nitroUploads         bool

	relationships       map[snowflake.ID]types.Relationship
	gameRelationships   map[gameRelationshipKey]json.RawMessage
	relationshipWatches map[*ActivityRelationshipWatch]struct{}

	settings *settingsproto.PreloadedUserSettings
	frecency *settingsproto.FrecencyUserSettings

	calls             map[snowflake.ID]callState
	dmActivities      []types.ActivityInstance
	callVoice         map[snowflake.ID]types.VoiceState
	cameraRevocations uint64
	streamSerial      uint64
	typing            map[snowflake.ID]map[snowflake.ID]time.Time
	memberLists       map[snowflake.ID]map[string]*memberList
}

type guildState struct {
	guild             types.Guild
	extra             obj
	roles             map[snowflake.ID]types.Role
	emojis            []types.Emoji
	stickers          []types.Sticker
	sounds            map[snowflake.ID]obj
	playableSounds    map[snowflake.ID]bool
	channels          map[snowflake.ID]struct{}
	threads           map[snowflake.ID]struct{}
	members           map[snowflake.ID]types.Member
	events            []json.RawMessage
	stageInstances    map[snowflake.ID]stageInstance
	stageRevocations  uint64
	voice             map[snowflake.ID]types.VoiceState
	occupancy         map[snowflake.ID]voiceOccupancy
	activityInstances []types.ActivityInstance
	voiceApps         bool
	soundboardEcho    bool
	streamDrawing     bool
}

func newGuildState(id snowflake.ID) *guildState {
	return &guildState{
		guild:    types.Guild{ID: id},
		extra:    obj{},
		roles:    map[snowflake.ID]types.Role{},
		channels: map[snowflake.ID]struct{}{},
		threads:  map[snowflake.ID]struct{}{},
		members:  map[snowflake.ID]types.Member{},
		voice:    map[snowflake.ID]types.VoiceState{},
	}
}

type presenceEntry struct {
	p   types.Presence
	seq uint64
}

type readStateKey struct {
	typ int
	id  snowflake.ID
}

func New() *State {
	s := &State{now: time.Now, msgLimit: DefaultMessageLimit}
	s.reset()
	s.messages = map[snowflake.ID]*msgCache{}
	return s
}

func NewForAccount(id string) *State {
	s := New()
	s.accountID = id
	s.library.awaiting = true
	return s
}

func (s *State) SetMessageLimit(n int) {
	if n < 1 {
		n = DefaultMessageLimit
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.msgLimit = n
	for _, c := range s.messages {
		c.trim(n)
	}
}

func (s *State) reset() {
	s.me = types.User{}
	s.accessRev = accountAccessRevision{}
	s.screenPerks = 0
	s.extra = obj{}
	s.users = map[snowflake.ID]types.User{}
	s.identityWatches = nil
	s.guilds = map[snowflake.ID]*guildState{}
	s.guildOrder = nil
	s.joinRequests = nil
	s.channels = map[snowflake.ID]types.Channel{}
	s.presences = map[snowflake.ID]map[snowflake.ID]presenceEntry{}
	s.readStates = map[readStateKey]types.ReadState{}
	s.readStateVersion = 0
	s.guildSettings = map[snowflake.ID]guildSettings{}
	s.guildSettingsVersion = 0
	s.notificationFlags = 0
	s.stageAgeGate = false
	s.requestPreviewGate = false
	s.family = familyAccess{}
	s.library = libraryPrivacy{}
	s.quests = activityQuestStore{}
	s.voiceApps = voiceAppRollout{}
	s.eclairUploads = false
	s.nitroUploads = false
	s.relationships = map[snowflake.ID]types.Relationship{}
	s.gameRelationships = nil
	s.relationshipWatches = nil
	s.settings = nil
	s.calls = map[snowflake.ID]callState{}
	s.dmActivities = nil
	s.callVoice = map[snowflake.ID]types.VoiceState{}
	s.cameraRevocations = 0
	s.typing = map[snowflake.ID]map[snowflake.ID]time.Time{}
	s.memberLists = map[snowflake.ID]map[string]*memberList{}
}

func (s *State) Apply(eventType string, data json.RawMessage) error {
	return s.ApplyGateway(eventType, data, 0)
}

func (s *State) ApplyGateway(eventType string, data json.RawMessage, seq int64) error {
	h, ok := handlers[eventType]
	if !ok {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.applyLocked(h, eventType, data, seq)
}

func (s *State) applyLocked(h handler, eventType string, data json.RawMessage, seq int64) error {
	if eventType == "READY" {
		s.readySeq++
	}
	err := h(s, data)
	if err != nil && eventType == "READY" {
		s.reset()
		clear(s.messages)
		s.frecency = nil
		s.gatewaySeq = 0
		s.memberChanged = false
		return fmt.Errorf("apply READY: %w", err)
	}
	switch eventType {
	case "READY", "READY_SUPPLEMENTAL", "USER_UPDATE", "GUILD_CREATE", "GUILD_UPDATE", "GUILD_DELETE",
		"GUILD_ROLE_CREATE", "GUILD_ROLE_UPDATE", "GUILD_ROLE_DELETE", "GUILD_MEMBER_REMOVE",
		"CHANNEL_CREATE", "CHANNEL_UPDATE", "CHANNEL_DELETE", "THREAD_CREATE", "THREAD_UPDATE",
		"THREAD_LIST_SYNC", "THREAD_MEMBERS_UPDATE", "THREAD_MEMBER_UPDATE":
		s.pruneHistory()
	default:
		if s.memberChanged {
			s.pruneHistory()
		}
	}
	s.memberChanged = false
	if err != nil {
		return fmt.Errorf("apply %s: %w", eventType, err)
	}
	if seq != 0 || eventType == "READY" {
		s.gatewaySeq = seq
	}
	return nil
}

type handler func(s *State, data json.RawMessage) error

var handlers = map[string]handler{
	"READY":              (*State).onReady,
	"READY_SUPPLEMENTAL": (*State).onReadySupplemental,
	"STATE_UPDATE":       (*State).onStateUpdate,

	"GUILD_CREATE":          (*State).onGuildCreate,
	"GUILD_UPDATE":          (*State).onGuildUpdate,
	"GUILD_DELETE":          (*State).onGuildDelete,
	"GUILD_ROLE_CREATE":     (*State).onRoleUpsert,
	"GUILD_ROLE_UPDATE":     (*State).onRoleUpsert,
	"GUILD_ROLE_DELETE":     (*State).onRoleDelete,
	"GUILD_EMOJIS_UPDATE":   (*State).onEmojisUpdate,
	"GUILD_STICKERS_UPDATE": (*State).onStickersUpdate,
	"GUILD_BAN_ADD":         (*State).onUserCarrier,
	"GUILD_BAN_REMOVE":      (*State).onUserCarrier,

	"GUILD_JOIN_REQUEST_CREATE": (*State).onJoinRequestUpsert,
	"GUILD_JOIN_REQUEST_UPDATE": (*State).onJoinRequestUpsert,
	"GUILD_JOIN_REQUEST_DELETE": (*State).onJoinRequestDelete,

	"SOUNDBOARD_SOUNDS":              (*State).onSounds,
	"GUILD_SOUNDBOARD_SOUNDS_UPDATE": (*State).onSounds,
	"GUILD_SOUNDBOARD_SOUND_CREATE":  (*State).onSoundUpsert,
	"GUILD_SOUNDBOARD_SOUND_UPDATE":  (*State).onSoundUpsert,
	"GUILD_SOUNDBOARD_SOUND_DELETE":  (*State).onSoundDelete,

	"GUILD_SCHEDULED_EVENT_CREATE": (*State).onScheduledEventUpsert,
	"GUILD_SCHEDULED_EVENT_UPDATE": (*State).onScheduledEventUpsert,
	"GUILD_SCHEDULED_EVENT_DELETE": (*State).onScheduledEventDelete,

	"GUILD_SCHEDULED_EVENT_EXCEPTION_CREATE": (*State).onEventExceptionUpsert,
	"GUILD_SCHEDULED_EVENT_EXCEPTION_UPDATE": (*State).onEventExceptionUpsert,
	"GUILD_SCHEDULED_EVENT_EXCEPTION_DELETE": (*State).onEventExceptionDelete,

	"STAGE_INSTANCE_CREATE": (*State).onStageInstanceCreate,
	"STAGE_INSTANCE_UPDATE": (*State).onStageInstanceUpdate,
	"STAGE_INSTANCE_DELETE": (*State).onStageInstanceDelete,

	"GUILD_MEMBER_ADD":          (*State).onMemberAdd,
	"GUILD_MEMBER_UPDATE":       (*State).onMemberUpdate,
	"GUILD_MEMBER_REMOVE":       (*State).onMemberRemove,
	"GUILD_MEMBERS_CHUNK":       (*State).onMembersChunk,
	"GUILD_MEMBER_LIST_UPDATE":  (*State).onMemberListUpdate,
	"THREAD_MEMBER_LIST_UPDATE": (*State).onThreadMemberListUpdate,
	"PASSIVE_UPDATE_V2":         (*State).onPassiveUpdate,

	"CHANNEL_CREATE":                  (*State).onChannelCreate,
	"CHANNEL_UPDATE":                  (*State).onChannelUpdate,
	"CHANNEL_DELETE":                  (*State).onChannelDelete,
	"CHANNEL_RECIPIENT_ADD":           (*State).onRecipientAdd,
	"CHANNEL_RECIPIENT_REMOVE":        (*State).onRecipientRemove,
	"CHANNEL_PINS_UPDATE":             (*State).onPinsUpdate,
	"CHANNEL_INFO":                    (*State).onChannelInfo,
	"VOICE_CHANNEL_STATUS_UPDATE":     (*State).onVoiceChannelStatus,
	"VOICE_CHANNEL_START_TIME_UPDATE": (*State).onVoiceChannelStartTime,

	"THREAD_CREATE":         (*State).onThreadUpsert,
	"THREAD_UPDATE":         (*State).onThreadUpsert,
	"THREAD_DELETE":         (*State).onChannelDelete,
	"THREAD_LIST_SYNC":      (*State).onThreadListSync,
	"THREAD_MEMBER_UPDATE":  (*State).onThreadMemberUpdate,
	"THREAD_MEMBERS_UPDATE": (*State).onThreadMembersUpdate,

	"MESSAGE_CREATE":                (*State).onMessageCreate,
	"MESSAGE_UPDATE":                (*State).onMessageUpdate,
	"MESSAGE_DELETE":                (*State).onMessageDelete,
	"MESSAGE_DELETE_BULK":           (*State).onMessageDeleteBulk,
	"MESSAGE_REACTION_ADD":          (*State).onReactionAdd,
	"MESSAGE_REACTION_REMOVE":       (*State).onReactionRemove,
	"MESSAGE_REACTION_ADD_MANY":     (*State).onReactionAddMany,
	"MESSAGE_REACTION_REMOVE_ALL":   (*State).onReactionRemoveAll,
	"MESSAGE_REACTION_REMOVE_EMOJI": (*State).onReactionRemoveEmoji,
	"MESSAGE_POLL_VOTE_ADD":         (*State).onPollVoteAdd,
	"MESSAGE_POLL_VOTE_REMOVE":      (*State).onPollVoteRemove,

	"MESSAGE_ACK":          (*State).onMessageAck,
	"CHANNEL_PINS_ACK":     (*State).onPinsAck,
	"GUILD_FEATURE_ACK":    (*State).onFeatureAck,
	"USER_NON_CHANNEL_ACK": (*State).onNonChannelAck,

	"TYPING_START": (*State).onTypingStart,

	"PRESENCE_UPDATE":   (*State).onPresenceUpdate,
	"PRESENCES_REPLACE": (*State).onPresencesReplace,
	"SESSIONS_REPLACE":  (*State).onSessionsReplace,

	"AUTH_SESSION_CHANGE":          (*State).onAuthSessionChange,
	"AUTHENTICATOR_CREATE":         (*State).onAuthenticatorChange,
	"AUTHENTICATOR_UPDATE":         (*State).onAuthenticatorChange,
	"AUTHENTICATOR_DELETE":         (*State).onAuthenticatorChange,
	"UPDATE_CONSENTS":              (*State).onUpdateConsents,
	"USER_UPDATE":                  (*State).onUserUpdate,
	"USER_REQUIRED_ACTION_UPDATE":  (*State).onRequiredAction,
	"USER_SETTINGS_PROTO_UPDATE":   (*State).onSettingsProtoUpdate,
	"LIBRARY_APPLICATION_UPDATE":   (*State).onLibraryApplicationUpdate,
	"QUESTS_USER_STATUS_UPDATE":    (*State).onQuestStatus,
	"USER_GUILD_SETTINGS_UPDATE":   (*State).putGuildSettings,
	"NOTIFICATION_SETTINGS_UPDATE": (*State).onNotificationSettingsUpdate,

	"RELATIONSHIP_ADD":         (*State).onRelationshipAdd,
	"RELATIONSHIP_UPDATE":      (*State).onRelationshipUpdate,
	"RELATIONSHIP_REMOVE":      (*State).onRelationshipRemove,
	"GAME_RELATIONSHIP_ADD":    (*State).onGameRelationshipAdd,
	"GAME_RELATIONSHIP_REMOVE": (*State).onGameRelationshipRemove,

	"EMBEDDED_ACTIVITY_UPDATE_V2": (*State).onActivityInstance,
	"VOICE_STATE_UPDATE":          (*State).onVoiceStateUpdate,
	"VOICE_STATE_UPDATE_BATCH":    (*State).onVoiceStateUpdateBatch,
	"CALL_CREATE":                 (*State).onCallCreate,
	"CALL_UPDATE":                 (*State).onCallUpdate,
	"CALL_DELETE":                 (*State).onCallDelete,
}
