import { isFriend } from "@/stores/relationship";
import { getUserAffinity } from "@/stores/userAffinities";
import { ChannelType, RelationshipType, type Channel, type Guild, type User, type VoiceState } from "@/discord/types";
import {
  can, getChannel, getCurrentUserId, getFriendNickname, getGuild, getMember, getRelationship, getUser,
  isActiveThread, isBlockedOrIgnored, isInterviewChannel, isJoinedGuild, isListedConversation, isPrivateChannel,
  isSpoilerChannel, isThread, isVoiceChannel, useChannelStore, useUserStore, useVoiceStateStore,
} from "@/stores";
import { canReadHistory, channelBarrier, isChannelListed, isThreadListed, restrictedSpace } from "@/stores/channelAccess";
import { getRolePreview } from "@/stores/rolePreview";
import { currentVoiceParticipant } from "@/stores/voiceInvites";
import { displayName, Permissions, privateChannelName, snowflake } from "@/utils";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";

export type ChannelTab = "messages" | "voice";
export interface Occupant { state: VoiceState; user: User; name: string }
export interface WidgetRoom {
  channel: Channel;
  guild?: Guild;
  name: string;
  recipients: readonly User[];
  occupants: readonly Occupant[];
}

export function roomText(value: string) {
  return hideInstantInvites(useStreamerMode.getState()) ? redactInvites(value) : value;
}

export function visiblePeer(id: string) {
  const relationship = getRelationship(id);
  return !isBlockedOrIgnored(id) && !relationship?.user_ignored && !relationship?.is_spam_request;
}

function recipientsFor(channel: Channel) {
  if (hidePersonalInformation(useStreamerMode.getState()) || !isListedConversation(channel) || channel.guild_id != null ||
    isInterviewChannel(channel) || channel.parent_id != null) return;
  const ids = dmRecipientIds(channel);
  if (!ids.size || (channel.type === ChannelType.DM && ids.size !== 1)) return;
  const recipients: User[] = [];
  for (const id of ids) {
    const user = getUser(id) ?? channel.recipients?.find(peer => peer.id === id);
    const type = getRelationship(id)?.type;
    if (!user || !visiblePeer(id) || type === RelationshipType.INCOMING_REQUEST || type === RelationshipType.OUTGOING_REQUEST) return;
    recipients.push(user);
  }
  return recipients;
}

export function guildRoomAllowed(channel: Channel, tab: ChannelTab) {
  const guildId = channel.guild_id;
  const account = getCurrentUserId();
  if (!guildId || !account || !useUserStore.getState().authSession || !isJoinedGuild(guildId) || getRolePreview(guildId)) return false;
  const member = getMember(guildId, account);
  if (member?.pending || (!member && getGuild(guildId)?.owner_id !== account) || isSpoilerChannel(channel) ||
    restrictedSpace(channel) || channelBarrier(channel, guildId)) return false;
  const thread = isThread(channel);
  if (channel.parent_id) {
    const parent = getChannel(channel.parent_id);
    if (!parent || parent.guild_id !== guildId || parent.nsfw || isSpoilerChannel(parent) ||
      (thread && (!isChannelListed(parent) || !canReadHistory(parent)))) return false;
  }
  if (thread ? !isActiveThread(channel) || !isThreadListed(channel) : !isChannelListed(channel)) return false;
  if (tab === "voice") return isVoiceChannel(channel) && can(Permissions.CONNECT, channel);
  return (channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT ||
    channel.type === ChannelType.GUILD_APP || (thread && channel.type !== ChannelType.MEDIA_THREAD)) && canReadHistory(channel);
}

export function roomFor(channel: Channel, tab: ChannelTab, occupants: readonly Occupant[] = []): WidgetRoom | undefined {
  if (!snowflake(channel.id) || !getCurrentUserId() || !useUserStore.getState().authSession) return;
  if (isPrivateChannel(channel)) {
    if (tab !== "messages" || isSpoilerChannel(channel) || restrictedSpace(channel)) return;
    const recipients = recipientsFor(channel);
    if (!recipients) return;
    const name = privateChannelName(channel, recipients, getFriendNickname);
    if (name) return { channel, recipients, name: roomText(name), occupants };
    return;
  }
  if (isVoiceChannel(channel) !== (tab === "voice") || !channel.name || !guildRoomAllowed(channel, tab)) return;
  return { channel, guild: getGuild(channel.guild_id), name: roomText(channel.name), recipients: [], occupants };
}

export function roomIsCurrent(room: WidgetRoom, tab: ChannelTab) {
  const channel = getChannel(room.channel.id);
  if (!channel || channel.type !== room.channel.type || channel.guild_id !== room.channel.guild_id ||
    channel.parent_id !== room.channel.parent_id || channel.name !== room.channel.name) return false;
  const latest = roomFor(channel, tab);
  return !!latest && latest.name === room.name && latest.recipients.length === room.recipients.length &&
    latest.recipients.every((user, i) => user.id === room.recipients[i].id);
}

function visibleOccupants() {
  const result = new Map<string, Occupant[]>();
  if (hidePersonalInformation(useStreamerMode.getState())) return result;
  for (const [guildId, states] of useVoiceStateStore.getState().states) {
    if (!isJoinedGuild(guildId) || getRolePreview(guildId)) continue;
    for (const state of states.values()) {
      const id = state.channel_id;
      if (!id || getChannel(id)?.guild_id !== guildId || state.discoverable === false || !state.session_id ||
        !visiblePeer(state.user_id) || !currentVoiceParticipant(state)) continue;
      const user = getUser(state.user_id);
      if (!user) continue;
      const name = roomText(displayName(user, getMember(guildId, user.id) ?? state.member));
      const group = result.get(id);
      const occupant = { user, name, state };
      if (group) group.push(occupant);
      else result.set(id, [occupant]);
    }
  }
  const affinity = (id: string) => getUserAffinity(id)?.vc_probability ?? 0;
  for (const group of result.values()) group.sort(({ user: a }, { user: b }) =>
    Number(isFriend(b.id)) - Number(isFriend(a.id)) || affinity(b.id) - affinity(a.id));
  return result;
}

export function widgetRooms(tab: ChannelTab) {
  const rooms = new Map<string, WidgetRoom>();
  const occupants = tab === "voice" ? visibleOccupants() : undefined;
  for (const channel of useChannelStore.getState().channels.values()) {
    const room = roomFor(channel, tab, occupants?.get(channel.id));
    if (room) rooms.set(channel.id, room);
  }
  return rooms;
}
