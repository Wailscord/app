package discord

import (
	"bytes"
	"fmt"
	"strconv"
)

// Permissions is a set of permission bits. In JSON it is a decimal string, and it also accepts a number.
type Permissions uint64

// Permission bits. [Permissions.Has] checks them.
const (
	PermCreateInstantInvite              Permissions = 1 << 0
	PermKickMembers                      Permissions = 1 << 1
	PermBanMembers                       Permissions = 1 << 2
	PermAdministrator                    Permissions = 1 << 3
	PermManageChannels                   Permissions = 1 << 4
	PermManageGuild                      Permissions = 1 << 5
	PermAddReactions                     Permissions = 1 << 6
	PermViewAuditLog                     Permissions = 1 << 7
	PermPrioritySpeaker                  Permissions = 1 << 8
	PermStream                           Permissions = 1 << 9
	PermViewChannel                      Permissions = 1 << 10
	PermSendMessages                     Permissions = 1 << 11
	PermSendTTSMessages                  Permissions = 1 << 12
	PermManageMessages                   Permissions = 1 << 13
	PermEmbedLinks                       Permissions = 1 << 14
	PermAttachFiles                      Permissions = 1 << 15
	PermReadMessageHistory               Permissions = 1 << 16
	PermMentionEveryone                  Permissions = 1 << 17
	PermUseExternalEmojis                Permissions = 1 << 18
	PermViewGuildAnalytics               Permissions = 1 << 19
	PermConnect                          Permissions = 1 << 20
	PermSpeak                            Permissions = 1 << 21
	PermMuteMembers                      Permissions = 1 << 22
	PermDeafenMembers                    Permissions = 1 << 23
	PermMoveMembers                      Permissions = 1 << 24
	PermUseVAD                           Permissions = 1 << 25
	PermChangeNickname                   Permissions = 1 << 26
	PermManageNicknames                  Permissions = 1 << 27
	PermManageRoles                      Permissions = 1 << 28
	PermManageWebhooks                   Permissions = 1 << 29
	PermManageGuildExpressions           Permissions = 1 << 30
	PermUseApplicationCommands           Permissions = 1 << 31
	PermRequestToSpeak                   Permissions = 1 << 32
	PermManageEvents                     Permissions = 1 << 33
	PermManageThreads                    Permissions = 1 << 34
	PermCreatePublicThreads              Permissions = 1 << 35
	PermCreatePrivateThreads             Permissions = 1 << 36
	PermUseExternalStickers              Permissions = 1 << 37
	PermSendMessagesInThreads            Permissions = 1 << 38
	PermUseEmbeddedActivities            Permissions = 1 << 39
	PermModerateMembers                  Permissions = 1 << 40
	PermViewCreatorMonetizationAnalytics Permissions = 1 << 41
	PermUseSoundboard                    Permissions = 1 << 42
	PermCreateGuildExpressions           Permissions = 1 << 43
	PermCreateEvents                     Permissions = 1 << 44
	PermUseExternalSounds                Permissions = 1 << 45
	PermSendVoiceMessages                Permissions = 1 << 46
	PermSetVoiceChannelStatus            Permissions = 1 << 48
	PermSendPolls                        Permissions = 1 << 49
	PermUseExternalApps                  Permissions = 1 << 50
	PermPinMessages                      Permissions = 1 << 51
	PermBypassSlowmode                   Permissions = 1 << 52
	PermManageOfficialMessages           Permissions = 1 << 53
)

// PermAll is every permission the client knows, granted to owners and administrators.
const PermAll = PermCreateInstantInvite | PermKickMembers | PermBanMembers | PermAdministrator |
	PermManageChannels | PermManageGuild | PermAddReactions | PermViewAuditLog | PermPrioritySpeaker |
	PermStream | PermViewChannel | PermSendMessages | PermSendTTSMessages | PermManageMessages |
	PermEmbedLinks | PermAttachFiles | PermReadMessageHistory | PermMentionEveryone |
	PermUseExternalEmojis | PermViewGuildAnalytics | PermConnect | PermSpeak | PermMuteMembers |
	PermDeafenMembers | PermMoveMembers | PermUseVAD | PermChangeNickname | PermManageNicknames |
	PermManageRoles | PermManageWebhooks | PermManageGuildExpressions | PermUseApplicationCommands |
	PermRequestToSpeak | PermManageEvents | PermManageThreads | PermCreatePublicThreads |
	PermCreatePrivateThreads | PermUseExternalStickers | PermSendMessagesInThreads |
	PermUseEmbeddedActivities | PermModerateMembers | PermViewCreatorMonetizationAnalytics |
	PermUseSoundboard | PermCreateGuildExpressions | PermCreateEvents | PermUseExternalSounds |
	PermSendVoiceMessages | PermSetVoiceChannelStatus | PermSendPolls | PermUseExternalApps |
	PermPinMessages | PermBypassSlowmode | PermManageOfficialMessages

// PermElevated contains the permissions a member without two-factor authentication loses in a server that requires it
// for moderation.
const PermElevated = PermKickMembers | PermBanMembers | PermAdministrator | PermManageChannels |
	PermManageGuild | PermManageRoles | PermManageMessages | PermManageThreads | PermModerateMembers

// Permissions that restricted members can keep. They lose all others.
const (
	// PermLurkerMask is kept for lurkers and members pending membership screening.
	PermLurkerMask = PermViewChannel | PermReadMessageHistory
	// PermTimeoutMask is kept for timed-out members without ADMINISTRATOR.
	PermTimeoutMask = PermViewChannel | PermReadMessageHistory
	// PermQuarantineMask is kept for members quarantined by AutoMod.
	PermQuarantineMask = PermViewChannel | PermReadMessageHistory | PermChangeNickname
	// PermGuestMask is kept when the current user joined the guild as a guest.
	PermGuestMask = PermViewChannel | PermSendMessages | PermConnect | PermSpeak | PermStream |
		PermUseEmbeddedActivities | PermUseExternalApps | PermUseExternalEmojis |
		PermUseExternalSounds | PermUseExternalStickers | PermUseSoundboard | PermUseVAD |
		PermSendMessagesInThreads | PermEmbedLinks | PermAttachFiles | PermAddReactions
)

// Has reports whether every bit of p2 is set in p.
func (p Permissions) Has(p2 Permissions) bool { return p&p2 == p2 }

// Implicit removes permissions that have no effect without another one. Without VIEW_CHANNEL nothing remains, and
// without SEND_MESSAGES a member can't mention everyone, send TTS messages, attach files or embed links. Administrators
// keep everything.
func (p Permissions) Implicit() Permissions {
	if p.Has(PermAdministrator) {
		return p
	}
	if !p.Has(PermViewChannel) {
		return 0
	}
	if !p.Has(PermSendMessages) {
		p &^= PermMentionEveryone | PermSendTTSMessages | PermAttachFiles | PermEmbedLinks
	}
	return p
}

// String returns the decimal form used on the wire.
func (p Permissions) String() string { return strconv.FormatUint(uint64(p), 10) }

// MarshalJSON encodes the set as a decimal string.
func (p Permissions) MarshalJSON() ([]byte, error) {
	return strconv.AppendQuote(nil, p.String()), nil
}

// UnmarshalJSON accepts a decimal string, a number or null.
func (p *Permissions) UnmarshalJSON(b []byte) error {
	b = bytes.Trim(b, `"`)
	if len(b) == 0 || string(b) == "null" {
		*p = 0
		return nil
	}
	v, err := strconv.ParseUint(string(b), 10, 64)
	if err != nil {
		return fmt.Errorf("permissions %q: %w", b, err)
	}
	*p = Permissions(v)
	return nil
}

// FlexInt is an integer that can arrive as a number or in quotes. Integers of 2^32 and above arrive as strings in
// gateway events, so fields such as millisecond timestamps use this type.
type FlexInt int64

// UnmarshalJSON accepts a number, a quoted number or null.
func (f *FlexInt) UnmarshalJSON(b []byte) error {
	b = bytes.Trim(b, `"`)
	if len(b) == 0 || string(b) == "null" {
		*f = 0
		return nil
	}
	if v, err := strconv.ParseInt(string(b), 10, 64); err == nil {
		*f = FlexInt(v)
		return nil
	}
	v, err := strconv.ParseFloat(string(b), 64)
	if err != nil {
		return fmt.Errorf("integer %q: %w", b, err)
	}
	*f = FlexInt(v)
	return nil
}

// MarshalJSON encodes the value as a JSON number.
func (f FlexInt) MarshalJSON() ([]byte, error) {
	return strconv.AppendInt(nil, int64(f), 10), nil
}

// PermissionNames lists every permission with its name in Discord's API.
var PermissionNames = []struct {
	Name string
	Bit  Permissions
}{
	{"CREATE_INSTANT_INVITE", PermCreateInstantInvite},
	{"KICK_MEMBERS", PermKickMembers},
	{"BAN_MEMBERS", PermBanMembers},
	{"ADMINISTRATOR", PermAdministrator},
	{"MANAGE_CHANNELS", PermManageChannels},
	{"MANAGE_GUILD", PermManageGuild},
	{"ADD_REACTIONS", PermAddReactions},
	{"VIEW_AUDIT_LOG", PermViewAuditLog},
	{"PRIORITY_SPEAKER", PermPrioritySpeaker},
	{"STREAM", PermStream},
	{"VIEW_CHANNEL", PermViewChannel},
	{"SEND_MESSAGES", PermSendMessages},
	{"SEND_TTS_MESSAGES", PermSendTTSMessages},
	{"MANAGE_MESSAGES", PermManageMessages},
	{"EMBED_LINKS", PermEmbedLinks},
	{"ATTACH_FILES", PermAttachFiles},
	{"READ_MESSAGE_HISTORY", PermReadMessageHistory},
	{"MENTION_EVERYONE", PermMentionEveryone},
	{"USE_EXTERNAL_EMOJIS", PermUseExternalEmojis},
	{"VIEW_GUILD_ANALYTICS", PermViewGuildAnalytics},
	{"CONNECT", PermConnect},
	{"SPEAK", PermSpeak},
	{"MUTE_MEMBERS", PermMuteMembers},
	{"DEAFEN_MEMBERS", PermDeafenMembers},
	{"MOVE_MEMBERS", PermMoveMembers},
	{"USE_VAD", PermUseVAD},
	{"CHANGE_NICKNAME", PermChangeNickname},
	{"MANAGE_NICKNAMES", PermManageNicknames},
	{"MANAGE_ROLES", PermManageRoles},
	{"MANAGE_WEBHOOKS", PermManageWebhooks},
	{"MANAGE_GUILD_EXPRESSIONS", PermManageGuildExpressions},
	{"USE_APPLICATION_COMMANDS", PermUseApplicationCommands},
	{"REQUEST_TO_SPEAK", PermRequestToSpeak},
	{"MANAGE_EVENTS", PermManageEvents},
	{"MANAGE_THREADS", PermManageThreads},
	{"CREATE_PUBLIC_THREADS", PermCreatePublicThreads},
	{"CREATE_PRIVATE_THREADS", PermCreatePrivateThreads},
	{"USE_EXTERNAL_STICKERS", PermUseExternalStickers},
	{"SEND_MESSAGES_IN_THREADS", PermSendMessagesInThreads},
	{"USE_EMBEDDED_ACTIVITIES", PermUseEmbeddedActivities},
	{"MODERATE_MEMBERS", PermModerateMembers},
	{"VIEW_CREATOR_MONETIZATION_ANALYTICS", PermViewCreatorMonetizationAnalytics},
	{"USE_SOUNDBOARD", PermUseSoundboard},
	{"CREATE_GUILD_EXPRESSIONS", PermCreateGuildExpressions},
	{"CREATE_EVENTS", PermCreateEvents},
	{"USE_EXTERNAL_SOUNDS", PermUseExternalSounds},
	{"SEND_VOICE_MESSAGES", PermSendVoiceMessages},
	{"SET_VOICE_CHANNEL_STATUS", PermSetVoiceChannelStatus},
	{"SEND_POLLS", PermSendPolls},
	{"USE_EXTERNAL_APPS", PermUseExternalApps},
	{"PIN_MESSAGES", PermPinMessages},
	{"BYPASS_SLOWMODE", PermBypassSlowmode},
	{"MANAGE_OFFICIAL_MESSAGES", PermManageOfficialMessages},
}
