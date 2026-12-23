import { ChannelType, ReadStateFlags, type Channel } from "@/discord/types";
import {
  canTrackUnreads, emit, getChannel, getChannelMessageNotifications, getGuild, getGuildFolders, getGuildPositions,
  getGuilds, getSettings, guildMessageNotifications, hasUnread, isActiveThread, isBlockedOrIgnored,
  isChannelMuted, isGuildOrCategoryOrChannelMuted, isListedConversation, isPrivateChannel, isThread, isVoiceChannel, MessageNotifications, resolveUnreadSetting,
  setting, ThreadMemberFlags, threadNotificationSetting, UnreadSetting, useReadStateStore, type ReadState,
} from "@/stores";
import { historyBarrier, isChannelListed, isThreadListed } from "@/stores/channelAccess";
import { forEachListedChannel, getPrivateSidebar } from "@/stores/sidebar";
import { orderedFolders } from "@/stores/actions/guildFolderOrder";
import { api } from "@/stores/actions/messages";
import { bulkAck } from "@/stores/actions/channels";
import { canMarkEvents, restoreEvents, unreadEvents, type UnreadEvents } from "@/stores/eventReadState";
import { compareIds, idFromTimestamp } from "@/utils/snowflake";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { unreadPriority, type UnreadRange } from "./unreadModel";

export interface UnreadEntry extends UnreadRange {
  kind: "channel";
  state: ReadState;
  mentions: number;
  flags?: number;
  priority: number;
}

export type InboxEntry = UnreadEntry | UnreadEvents;

function priority(c: Channel, state: ReadState, through: string, now: number) {
  if (setting("favorites", "favoriteChannels", c.id) != null) return 0;
  if (isPrivateChannel(c)) return 1;
  if (state.mentionCount) return ((state.flags ?? 0) & ReadStateFlags.LOW_IMPORTANCE) ? 3 : 2;
  if (isThread(c)) {
    const level = threadNotificationSetting(c);
    return unreadPriority(through, now, level === ThreadMemberFlags.ALL_MESSAGES, level === ThreadMemberFlags.NO_MESSAGES);
  }
  const own = getChannelMessageNotifications(c.guild_id, c.id);
  const level = own === MessageNotifications.NULL ? guildMessageNotifications(getSettings(c.guild_id)) : own;
  return unreadPriority(through, now, level === MessageNotifications.ALL_MESSAGES, level === MessageNotifications.NO_MESSAGES);
}

function allowed(channel: Channel, mentions: number) {
  if (isThread(channel)) {
    if (!isActiveThread(channel) || !isThreadListed(channel) || (!mentions && isChannelMuted(channel.guild_id, channel.id))) return false;
  } else if (isGuildOrCategoryOrChannelMuted(channel.guild_id, channel.id)) return false;
  if (isPrivateChannel(channel)) {
    if (!mentions || !isListedConversation(channel)) return false;
    if (channel.type === ChannelType.DM) {
      for (const id of dmRecipientIds(channel)) if (isBlockedOrIgnored(id)) return false;
    }
  } else {
    if (!mentions && (isVoiceChannel(channel) || resolveUnreadSetting(channel) !== UnreadSetting.ALL_MESSAGES)) return false;
    if (!isThread(channel) && !isChannelListed(channel)) return false;
  }
  return canTrackUnreads(channel.id) && historyBarrier(channel) !== "denied";
}

export function unreadSnapshot() {
  const entries: InboxEntry[] = [];
  const now = Date.now();
  const { states } = useReadStateStore.getState();
  function add(channel: Channel) {
    const { id, guild_id: guildId } = channel;
    const state = states.get(id);
    if (!state?.lastMessageId || (!state.mentionCount && (isPrivateChannel(channel) || !hasUnread(id)))) return;
    const through = state.lastMessageId;
    let after = state.ackMessageId;
    if (after == null) {
      const joined = Date.parse(getGuild(guildId)?.joined_at ?? "");
      if (!Number.isFinite(joined)) return;
      after = idFromTimestamp(joined);
    }
    if (compareIds(after, through) >= 0 || !allowed(channel, state.mentionCount)) return;
    entries.push({ kind: "channel", id, guildId, state, after, through, first: state.oldestUnreadMessageId, mentions: state.mentionCount,
      flags: state.flags, priority: priority(channel, state, through, now) });
  }
  for (const dm of getPrivateSidebar().channels) add(dm);
  const folders = orderedFolders(getGuilds().map((g) => g.id), getGuildFolders(), getGuildPositions());
  for (const { guildIds } of folders) for (const id of guildIds) {
    forEachListedChannel(id, add);
    const events = unreadEvents(id);
    if (events) entries.push(events);
  }
  return entries.sort((a, b) => a.priority - b.priority);
}

function accessibleChannel(entry: UnreadEntry) {
  const channel = getChannel(entry.id);
  if (!channel || channel.guild_id !== entry.guildId || useReadStateStore.getState().states.get(entry.id) !== entry.state) return;
  if (allowed(channel, entry.mentions)) return channel;
}

export function visibleUnread(entry: UnreadEntry) {
  const { state } = entry;
  if (state.ackMessageId != null && state.ackMessageId !== entry.after) return;
  if (compareIds(state.lastMessageId, entry.through) < 0 || (entry.mentions && !state.mentionCount)) return;
  return accessibleChannel(entry);
}

export function canMarkRead(entry: InboxEntry) {
  if (entry.kind === "events") return canMarkEvents(entry);
  return entry.state.lastMessageId === entry.through && visibleUnread(entry) != null;
}

export function markInboxRead(entries: readonly InboxEntry[], guildId?: string) {
  const channels: string[] = [];
  const events: UnreadEvents[] = [];
  for (const entry of entries) {
    if (guildId != null && entry.guildId !== guildId) continue;
    if (entry.kind === "events") events.push(entry);
    else if (canMarkRead(entry)) channels.push(entry.id);
  }
  return bulkAck(channels, events);
}

export async function restoreUnread(entry: InboxEntry) {
  if (entry.kind === "events") return restoreEvents(entry);
  const { id, after, through, state, mentions, flags } = entry;
  if (state.ackMessageId !== through || !accessibleChannel(entry)) return;
  const count = mentions + state.mentionCount;
  await api("POST", `/channels/${id}/messages/${after}/ack`, { manual: true, mention_count: count });
  if (state.ackMessageId !== through || !accessibleChannel(entry)) return;
  const low = ReadStateFlags.LOW_IMPORTANCE;
  const high = (mentions && !((flags ?? 0) & low)) || (state.mentionCount && !((state.flags ?? 0) & low));
  const restored = high ? (flags ?? 0) & ~low : (flags ?? 0) | ((state.flags ?? 0) & low);
  emit("MESSAGE_ACK", { channel_id: id, message_id: after, mention_count: mentions + state.mentionCount, flags: restored, manual: true });
}
