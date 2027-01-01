import { ChannelType, type Channel, type ForwardOnly, type Message, type User } from "@/discord/types";
import { forwardParts } from "@/discord/forward";
import type { MessageKey } from "@/i18n";
import {
  can, getChannel, getCurrentUserId, getFriendNickname, getGuild, getGuilds, getMember, getMessage,
  getPrivateChannels, getRelationship, getRelationships, getStickers, getUser, isArchivedThread,
  isBlockedOrIgnored, isFriend, isListedConversation, isModeratorReportChannel, isPrivateChannel, isThread, isVoiceChannel,
  useChannelStore, useReadStateStore, type ClientMessage,
} from "@/stores";
import { getPrivateSidebar } from "@/stores/sidebar";
import { restrictedRequest } from "@/stores/requests";
import { sendMessage } from "@/stores/actions/messages";
import { canReadHistory, channelBarrier, restrictedSpace } from "@/stores/channelAccess";
import { canSendMessages } from "@/stores/guildVerification";
import { Permissions } from "@/utils/permissions";
import { displayName, privateChannelName } from "@/utils/names";
import { compareIds } from "@/utils/snowflake";
import { messageStickers } from "@/utils/stickers";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { FORWARDABLE_TYPES, MessageFlags } from "../constants";

const ALLOWED_FLAGS = MessageFlags.CROSSPOSTED | MessageFlags.SUPPRESS_EMBEDS | MessageFlags.HAS_THREAD |
  MessageFlags.HAS_SNAPSHOT | MessageFlags.IS_VOICE_MESSAGE | MessageFlags.SUPPRESS_NOTIFICATIONS | MessageFlags.IS_COMPONENTS_V2 |
  MessageFlags.IS_CROSSPOST | MessageFlags.URGENT | MessageFlags.FAILED_TO_MENTION_SOME_ROLES_IN_THREAD |
  MessageFlags.GUILD_FEED_HIDDEN | MessageFlags.SHOULD_SHOW_LINK_NOT_DISCORD_WARNING | MessageFlags.IS_GUILD_OFFICIAL;

export function canForward(message: ClientMessage): boolean {
  const flags = message.flags ?? 0;
  if (message.state != null || !FORWARDABLE_TYPES.has(message.type) || message.poll || message.shared_client_theme ||
      message.activity || message.call || message.activity_instance || (flags & ALLOWED_FLAGS) !== flags) return false;
  const source = getChannel(message.channel_id);
  return !!source && canReadHistory(source) && !isModeratorReportChannel(source) && !restrictedRequest(source) &&
    !getGuild(source.guild_id)?.features.includes("FORWARDING_DISABLED");
}

function eligibleUser(user: User) {
  return user.id !== getCurrentUserId() && !user.system && user.id !== "456226577798135808" &&
    !/^deleted_user_[0-9a-f]{12}$/.test(user.username) && !isBlockedOrIgnored(user.id) && !getRelationship(user.id)?.is_spam_request;
}

export function canForwardTo(channel: Channel): boolean {
  if (channelBarrier(channel, channel.guild_id ?? null)) return false;
  if (isPrivateChannel(channel)) {
    if (!isListedConversation(channel)) return false;
    if (channel.type === ChannelType.GROUP_DM) return dmRecipientIds(channel).size > 0;
    const user = getUser(channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id) ?? channel.recipients?.[0];
    return !!user && eligibleUser(user);
  }
  if (channel.type !== ChannelType.GUILD_TEXT && channel.type !== ChannelType.GUILD_ANNOUNCEMENT &&
      !isVoiceChannel(channel) && !isThread(channel)) return false;
  return !isArchivedThread(channel) && !getMember(channel.guild_id, getCurrentUserId())?.pending && canSendMessages(channel);
}

export function forwardIssue(source: Channel, parts: Partial<Message>, channel?: Channel): MessageKey | undefined {
  if (restrictedSpace(source) && (!channel || !restrictedSpace(channel))) return "KgPx1D";
  if (!channel || isPrivateChannel(channel)) return;
  if (parts.attachments?.length && !can(Permissions.ATTACH_FILES, channel)) return "P7yvbm";
  if (parts.embeds?.length && !parts.content && !can(Permissions.EMBED_LINKS, channel)) return "Wr4RIX";
  if (((parts.flags ?? 0) & MessageFlags.IS_VOICE_MESSAGE) && !can(Permissions.SEND_VOICE_MESSAGES, channel)) return "quj4DY";
  const stickers = messageStickers(parts);
  if (stickers?.length && !can(Permissions.USE_EXTERNAL_STICKERS, channel)) {
    for (const guild of getGuilds()) {
      if (guild.id !== channel.guild_id && getStickers(guild.id).some((sticker) => stickers.some((item) => item.id === sticker.id))) return "0Yyrua";
    }
  }
}

export function slowmode(channel: Channel) {
  return (channel.rate_limit_per_user ?? 0) > 0 && !can(Permissions.BYPASS_SLOWMODE, channel);
}

export interface Destination {
  id: string;
  name: string;
  channel?: Channel;
  user?: User;
  guild?: string;
  members?: string[];
  search: string;
}

export function forwardDestinations(source: Channel | null, privateOnly = false, accept = canForwardTo): Destination[] {
  if (source && !canReadHistory(source)) return [];
  const destinations: Destination[] = [];
  const known = new Set<string>();
  for (const dm of getPrivateChannels()) {
    if (dm.type === ChannelType.DM) for (const id of dmRecipientIds(dm)) known.add(id);
  }
  for (const dm of getPrivateSidebar().channels) {
    if (!accept(dm)) continue;
    const users = Array.from(dmRecipientIds(dm)).flatMap((id) => getUser(id) ?? dm.recipients?.find((user) => user.id === id) ?? []);
    const name = privateChannelName(dm, users, getFriendNickname);
    if (!name) continue;
    const members = users.map((user) => `${user.username} ${user.global_name ?? ""}`).join(" ");
    destinations.push({ id: dm.id, name, channel: dm, user: dm.type === ChannelType.DM ? users[0] : undefined,
      members: dm.type === ChannelType.GROUP_DM ? users.map((user) => displayName(user)) : undefined, search: `${name} ${members}`.toLocaleLowerCase() });
  }
  if (!privateOnly) for (const channel of useChannelStore.getState().channels.values()) {
    if (!channel.name || isPrivateChannel(channel) || !accept(channel)) continue;
    const guild = getGuild(channel.guild_id);
    if (!guild) continue;
    destinations.push({ id: channel.id, name: channel.name, channel, guild: guild.name, search: `${channel.name} ${guild.name}`.toLocaleLowerCase() });
  }
  const states = useReadStateStore.getState().states;
  destinations.sort((a, b) => (states.get(b.id)?.lastViewed ?? 0) - (states.get(a.id)?.lastViewed ?? 0) ||
    compareIds(b.channel?.last_message_id, a.channel?.last_message_id));
  for (const relation of getRelationships()) {
    if (known.has(relation.id) || !isFriend(relation.id)) continue;
    const user = getUser(relation.id) ?? relation.user;
    if (!user.username || !eligibleUser(user)) continue;
    const name = displayName(user, null, relation);
    destinations.push({ id: user.id, name, user, search: `${name} ${user.username} ${user.global_name ?? ""}`.toLocaleLowerCase() });
  }
  return destinations;
}

export function searchDestinations(destinations: Destination[], query: string): Destination[] {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return destinations;
  const words = term.replace(/^[#@!]/, "").split(/\s+/);
  return destinations.filter((destination) => {
    const voice = destination.channel && isVoiceChannel(destination.channel);
    if (term.startsWith("#") && (destination.guild == null || voice)) return false;
    if (term.startsWith("!") && !voice) return false;
    if (term.startsWith("@") && destination.guild != null) return false;
    return words.every((word) => destination.search.includes(word));
  });
}

export function currentForward(message: ClientMessage, only?: ForwardOnly) {
  const current = getMessage(message.channel_id, message.id) ?? message;
  if (!canForward(current)) return;
  if (only && current !== message) {
    const before = message.message_snapshots?.[0]?.message ?? message;
    const after = current.message_snapshots?.[0]?.message ?? current;
    if (only.embed_indices?.some((index) => before.embeds?.[index] !== after.embeds?.[index])) return;
    if (only.attachment_ids?.some((id) => {
      const file = before.attachments?.find((item) => item.id === id);
      const next = after.attachments?.find((item) => item.id === id);
      return !file || !next || file.url !== next.url || file.filename !== next.filename || file.flags !== next.flags;
    })) return;
  }
  return forwardParts(current, only);
}

export async function forwardMessage(message: ClientMessage, destinationId: string, nonce: string, only?: ForwardOnly, flags = 0) {
  const source = getChannel(message.channel_id);
  const destination = getChannel(destinationId);
  const parts = currentForward(message, only);
  if (!source || !destination || !parts || !canForwardTo(destination) || forwardIssue(source, parts, destination)) return null;
  return sendMessage(destinationId, "", {
    nonce, flags, location: "forwarding", optimistic: false,
    messageReference: { type: 1, channel_id: source.id, message_id: message.id, guild_id: source.guild_id, forward_only: only },
  });
}
