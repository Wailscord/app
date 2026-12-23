package discord

// Channel types.
const (
	ChannelGuildText          = 0
	ChannelDM                 = 1
	ChannelGuildVoice         = 2
	ChannelGroupDM            = 3
	ChannelGuildCategory      = 4
	ChannelGuildAnnouncement  = 5
	ChannelGuildStore         = 6
	ChannelAnnouncementThread = 10
	ChannelPublicThread       = 11
	ChannelPrivateThread      = 12
	ChannelGuildStageVoice    = 13
	ChannelGuildDirectory     = 14
	ChannelGuildForum         = 15
	ChannelGuildMedia         = 16
	ChannelLobby              = 17
	ChannelDMSDK              = 18
	ChannelMediaThread        = 19
	ChannelGuildSpace         = 20
	ChannelGuildApp           = 21
)

// IsThreadType reports whether t is an announcement, public, private or media thread.
func IsThreadType(t int) bool {
	switch t {
	case ChannelAnnouncementThread, ChannelPublicThread, ChannelPrivateThread, ChannelMediaThread:
		return true
	}
	return false
}

// SupportsChannelApp reports whether application_id identifies an assigned app.
func SupportsChannelApp(t int) bool { return t == ChannelGuildApp || t == ChannelGuildVoice }

// IsPrivateType reports whether t is a DM or group DM.
func IsPrivateType(t int) bool { return t == ChannelDM || t == ChannelGroupDM }

// Channel flags.
const (
	ChannelFlagPinned                   = 1 << 1
	ChannelFlagRequireTag               = 1 << 4
	ChannelFlagIsSpam                   = 1 << 5
	ChannelFlagIsScheduledForDeletion   = 1 << 9
	ChannelFlagHideMediaDownloadOptions = 1 << 15
	ChannelFlagJoinRequestInterview     = 1 << 16
	ChannelFlagGameInvites              = 1 << 22
	ChannelFlagUnlisted                 = 1 << 26
)

const (
	MessageFlagEphemeral           = 1 << 6
	MessageFlagHiddenSuspendedUser = 1 << 17
)

const MessageFlagsLocalOnly = MessageFlagEphemeral | MessageFlagHiddenSuspendedUser

// Permission overwrite target types.
const (
	OverwriteRole   = 0
	OverwriteMember = 1
)

// Guild member flags.
const (
	MemberFlagDidRejoin                                 = 1 << 0
	MemberFlagCompletedOnboarding                       = 1 << 1
	MemberFlagBypassesVerification                      = 1 << 2
	MemberFlagStartedOnboarding                         = 1 << 3
	MemberFlagIsGuest                                   = 1 << 4
	MemberFlagAutomodQuarantinedUsernameOrGuildNickname = 1 << 7
	MemberFlagAutomodQuarantinedBio                     = 1 << 8
	MemberFlagAutomodQuarantinedServerTag               = 1 << 10
)

// MemberFlagsQuarantined combines the flags of members that AutoMod quarantined.
const MemberFlagsQuarantined = MemberFlagAutomodQuarantinedUsernameOrGuildNickname |
	MemberFlagAutomodQuarantinedBio | MemberFlagAutomodQuarantinedServerTag

// Guild MFA levels.
const (
	MFALevelNone     = 0
	MFALevelElevated = 1
)

// Relationship types.
const (
	RelationshipNone            = 0
	RelationshipFriend          = 1
	RelationshipBlocked         = 2
	RelationshipPendingIncoming = 3
	RelationshipPendingOutgoing = 4
	RelationshipImplicit        = 5
	RelationshipSuggestion      = 6
)

// Reaction types.
const (
	ReactionNormal = 0
	ReactionBurst  = 1
	ReactionVote   = 2
	ReactionSound  = 3
)

// Read state types.
const (
	ReadStateChannel            = 0
	ReadStateGuildEvent         = 1
	ReadStateNotificationCenter = 2
	ReadStateGuildHome          = 3
	ReadStateGuildOnboarding    = 4
)

// Presence status strings.
const (
	StatusOnline    = "online"
	StatusIdle      = "idle"
	StatusDND       = "dnd"
	StatusInvisible = "invisible"
	StatusOffline   = "offline"
)
