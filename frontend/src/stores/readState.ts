import { isPageInFront, usePanes } from "@/router/panes";
import { ChannelType, ReadStateFlags, type Channel, type Message } from "@/discord/types";
import { DiscordService } from "@/platform/native";
import { Permissions } from "@/utils/permissions";
import { DISCORD_EPOCH, compareIds, idFromTimestamp, timestampFromId } from "@/utils/snowflake";
import { hasFlag, isHistoryMessage, MessageType } from "@/views/chat/constants";
import { afterBatch, batch, createMemo, defineStore, getOrCreate, num, readJSON, touch, writeJSON, type Versioned } from "./core";
import { on } from "./dispatcher";
import { getActiveThreadsForGuild, getChannel, getGuildChannels, getPrivateChannels, isActiveThread, isListedConversation, isPrivateChannel, isThread, isVoiceChannel, useChannelStore } from "./channel";
import { restrictedSpace } from "./channelAccess";
import { getGuild, isJoinedGuild, isUnavailable, useGuildStore } from "./guild";
import { getMember, useMemberStore } from "./member";
import { getChannelMessages, type LoadKind } from "./message";
import { ChannelUnread, entriesOf, isPartial, normalizeReady, PassiveUpdate, type GatewayGuild, type ReadyPayload, type ReadySupplemental } from "./normalize";
import { can } from "./permission";
import { isBlockedOrIgnored } from "./relationship";
import { getOpenChannelIds, holdSideThread, isChannelOpen } from "./selected";
import { checkDowntimeDenial, downtimeLogin } from "./restrictedHours";
import * as ugs from "./userGuildSettings";
import { getCurrentUser, getCurrentUserId, useUserStore } from "./user";

const DAY = 86_400_000;
const ALWAYS_READ_KEY = "alwaysMarkRead";
export const ACK_DEBOUNCE_MS = 3000;

export interface ReadState {
  channelId: string;
  lastMessageId: string | null;
  ackMessageId: string | null;
  ackAtSelect: string | null;
  mentionCount: number;
  unreadCount: number;
  oldestUnreadMessageId: string | null;
  flags: number | undefined;
  lastViewed: number | undefined;
  lastPinTimestamp: number;
  ackPinTimestamp: number;
  persisted: boolean;
  outgoingAck: string | null;
  outgoingTimer: ReturnType<typeof setTimeout> | null;
}

interface ReadStateState extends Versioned {
  states: Map<string, ReadState>;
}

export const useReadStateStore = defineStore<ReadStateState>(() => ({ v: 0, states: new Map() }));
export const useAlwaysMarkRead = defineStore(() => ({ v: 0, on: readJSON<boolean>(ALWAYS_READ_KEY, false) }));

const state = () => useReadStateStore.getState();
const memo = createMemo<unknown>();
let ackToken: string | null = null;
let ackSession = 0;
let windowFocused = true;
const atBottom = new Set<string>();

type AckSnapshot = Pick<ReadState, "ackMessageId" | "mentionCount" | "flags" | "unreadCount" | "oldestUnreadMessageId">;
const pendingAcks = new Map<ReadState, AckSnapshot[]>();
const pausedAutoAck = new Map<ReadState, string>();

function blank(channelId: string): ReadState {
  return {
    channelId,
    lastMessageId: null,
    ackMessageId: null,
    ackAtSelect: null,
    mentionCount: 0,
    unreadCount: 0,
    oldestUnreadMessageId: null,
    flags: undefined,
    lastViewed: undefined,
    lastPinTimestamp: 0,
    ackPinTimestamp: 0,
    persisted: false,
    outgoingAck: null,
    outgoingTimer: null,
  };
}

export function getReadState(channelId: string): ReadState {
  return getOrCreate(state().states, channelId, () => blank(channelId));
}

const dateMs = (v: unknown) => (v == null ? 0 : new Date(String(v)).getTime() || 0);

function guildJoinedAt(guildId: string | null | undefined): number {
  const t = dateMs(getGuild(guildId)?.joined_at);
  return t > 0 ? t : Date.now();
}

function threadAckTimestamp(c: Channel): number {
  const guildTs = c.parent_id != null && getChannel(c.parent_id)?.type === ChannelType.GUILD_FORUM ? 0 : guildJoinedAt(c.guild_id);
  const join = dateMs(c.member?.join_timestamp) - 5000;
  const archived = c.thread_metadata?.archive_timestamp != null ? dateMs(c.thread_metadata.archive_timestamp) - 1 : 0;
  let t = Math.max(join, archived);
  if (t <= 0) t = timestampFromId(c.id) - 1;
  return Math.max(guildTs, Math.max(t, 0));
}

export function getAckTimestamp(rs: ReadState): number {
  if (rs.ackMessageId != null) return timestampFromId(rs.ackMessageId);
  const c = getChannel(rs.channelId);
  if (c != null && isThread(c)) return threadAckTimestamp(c);
  if (c?.guild_id != null) return guildJoinedAt(c.guild_id);
  return timestampFromId(rs.channelId);
}

export function hasUnread(channelId: string): boolean {
  const rs = state().states.get(channelId);
  if (rs == null || rs.lastMessageId == null) return false;
  if (rs.ackMessageId != null) return compareIds(rs.ackMessageId, rs.lastMessageId) < 0;
  return getAckTimestamp(rs) < timestampFromId(rs.lastMessageId);
}

export function getMentionCount(channelId: string): number {
  return state().states.get(channelId)?.mentionCount ?? 0;
}

function canSeeMentions(c: Channel): boolean {
  if (isPrivateChannel(c)) return true;
  const guild = getGuild(c.guild_id);
  return !!guild && isJoinedGuild(guild.id) && !isUnavailable(guild.id) && !guild.geo_restricted &&
    (getCurrentUser()?.nsfw_allowed === true || !restrictedSpace(c)) && can(Permissions.VIEW_CHANNEL, c);
}

function highImportanceCount(channelId: string, count: number): number {
  return count && hasFlag(state().states.get(channelId)?.flags, ReadStateFlags.LOW_IMPORTANCE) ? 0 : count;
}

export function canTrackUnreads(channelId: string): boolean {
  const c = getChannel(channelId);
  if (c == null) return false;
  if (isPrivateChannel(c)) return true;
  if (c.type === ChannelType.GUILD_CATEGORY || !canSeeMentions(c)) return false;
  return !isThread(c) || isActiveThread(c);
}

export function getChannelUnreadState(channelId: string) {
  const c = getChannel(channelId);
  if (!c || (isThread(c) && !c.member) || !canTrackUnreads(channelId)) {
    return { unread: false, mentionCount: 0, highImportanceMentionCount: 0 };
  }
  const mentionCount = getMentionCount(channelId);
  const unread = !isVoiceChannel(c) && hasUnread(channelId) && !ugs.isGuildOrCategoryOrChannelMuted(c.guild_id, channelId) &&
    (c.guild_id == null || ugs.resolveUnreadSetting(c) === ugs.UnreadSetting.ALL_MESSAGES);
  return { unread, mentionCount, highImportanceMentionCount: highImportanceCount(channelId, mentionCount) };
}

export function getSidebarUnread(channel: Channel) {
  const unread = !isVoiceChannel(channel) && (!isThread(channel) || channel.member != null) && canTrackUnreads(channel.id) && hasUnread(channel.id);
  return { unread, important: unread && ugs.resolveUnreadSetting(channel) === ugs.UnreadSetting.ALL_MESSAGES };
}

function guildChannelCounts(c: Channel, guildMuted: boolean, mutedOverrides: (id: string | null | undefined) => boolean) {
  const muted = guildMuted || mutedOverrides(c.id) || mutedOverrides(c.parent_id);
  const mentions = getMentionCount(c.id);
  if (mentions === 0 && (muted || isVoiceChannel(c))) return { unread: false, mentions: 0 };
  if (!canTrackUnreads(c.id)) return { unread: false, mentions: 0 };
  if (ugs.isOptInEnabled(c.guild_id) && !ugs.isChannelOrParentOptedIn(c) && mentions === 0) return { unread: false, mentions: 0 };
  const unread = !muted && hasUnread(c.id) && ugs.resolveUnreadSetting(c) === ugs.UnreadSetting.ALL_MESSAGES;
  return { unread, mentions };
}

export interface GuildUnreadState {
  unread: boolean;
  mentionCount: number;
  highImportanceMentionCount: number;
}

function computeGuild(guildId: string): GuildUnreadState {
  const guildMuted = ugs.isMuted(guildId);
  const overrides = ugs.getChannelOverrides(guildId);
  const mutedOverride = (id: string | null | undefined) => id != null && ugs.isMuteActive(overrides[id]);
  let unread = false;
  let mentionCount = 0;
  let highImportanceMentionCount = 0;
  for (const c of getGuildChannels(guildId)) {
    if (c.type === ChannelType.GUILD_CATEGORY) continue;
    const r = guildChannelCounts(c, guildMuted, mutedOverride);
    unread ||= r.unread;
    mentionCount += r.mentions;
    highImportanceMentionCount += highImportanceCount(c.id, r.mentions);
  }
  for (const threads of getActiveThreadsForGuild(guildId).values()) {
    for (const id of threads) {
      const t = getChannel(id);
      if (t?.member == null || !canTrackUnreads(id)) continue;
      if (!unread && !guildMuted && !ugs.isMuteActive(t.member) && !ugs.isCategoryMuted(guildId, id) &&
        (!ugs.isOptInEnabled(guildId) || ugs.isChannelOrParentOptedIn(t)) && hasUnread(id)) unread = true;
      const count = getMentionCount(id);
      mentionCount += count;
      highImportanceMentionCount += highImportanceCount(id, count);
    }
  }
  return { unread, mentionCount, highImportanceMentionCount };
}

function deps(): number[] {
  return [state().v, useChannelStore.getState().v, ugs.useUserGuildSettingsStore.getState().v,
    useGuildStore.getState().v, useMemberStore.getState().v, useUserStore.getState().v];
}

export function getGuildUnreadState(guildId: string): GuildUnreadState {
  return memo(`guild:${guildId}`, deps(), () => computeGuild(guildId)) as GuildUnreadState;
}

export function getPrivateMentionCount(): number {
  return memo("private", [state().v, useChannelStore.getState().privateVersion], () =>
    getPrivateChannels().reduce((n, c) => isListedConversation(c) ? n + getMentionCount(c.id) : n, 0),
  ) as number;
}

export const useUnreadHistory = (channelId: string) =>
  useReadStateStore(() => hasUnread(channelId) || getMentionCount(channelId) > 0);

export const useChannelUnread = (channelId: string) =>
  useReadStateStore((s) => {
    void s.v;
    const r = getChannelUnreadState(channelId);
    return r.unread ? (r.mentionCount > 0 ? 2 : 1) : r.mentionCount > 0 ? 3 : 0;
  });
export const useThreadUnread = (threadId: string) =>
  useReadStateStore(() => canTrackUnreads(threadId) && hasUnread(threadId) && !ugs.isChannelMuted(null, threadId));
export const useMentionCount = (channelId: string) => useReadStateStore(() => getMentionCount(channelId));
export const useGuildUnread = (guildId: string) => {
  useChannelStore((s) => s.v);
  useGuildStore((s) => s.v);
  useMemberStore((s) => s.v);
  useUserStore((s) => s.v);
  ugs.useUserGuildSettingsStore((s) => s.v);
  return useReadStateStore(() => getGuildUnreadState(guildId));
};
export const useOldestUnread = (channelId: string) => useReadStateStore((s) => s.states.get(channelId)?.oldestUnreadMessageId ?? null);

function ackFlags(channelId: string): number | undefined {
  const c = getChannel(channelId);
  if (c == null) return undefined;
  return isThread(c) ? 2 : c.guild_id != null ? 1 : 0;
}

function cancelAcks(rs: ReadState): void {
  if (rs.outgoingTimer != null) {
    clearTimeout(rs.outgoingTimer);
    rs.outgoingTimer = null;
    rs.outgoingAck = null;
  }
  pendingAcks.delete(rs);
  pausedAutoAck.delete(rs);
}

function addMentions(target: AckSnapshot, count: number, low: boolean): void {
  if (count === 0) return;
  if (low && target.mentionCount === 0) target.flags = (target.flags ?? 0) | ReadStateFlags.LOW_IMPORTANCE;
  if (!low && target.flags != null) target.flags &= ~ReadStateFlags.LOW_IMPORTANCE;
  target.mentionCount += count;
}

function restoreAck(target: AckSnapshot, before: AckSnapshot): void {
  target.ackMessageId = before.ackMessageId;
  addMentions(target, before.mentionCount, hasFlag(before.flags, ReadStateFlags.LOW_IMPORTANCE));
  target.unreadCount += before.unreadCount;
  target.oldestUnreadMessageId = before.oldestUnreadMessageId ?? target.oldestUnreadMessageId;
}

async function postAck(rs: ReadState, messageId: string, before: AckSnapshot): Promise<void> {
  const flags = ackFlags(rs.channelId);
  const token = ackToken;
  const session = ackSession, login = downtimeLogin();
  const body = { token, last_viewed: rs.lastViewed, flags: flags === rs.flags ? undefined : flags };
  let accepted: boolean;
  try {
    const res = await DiscordService.request<{ token?: string | null }>("POST", `/channels/${rs.channelId}/messages/${messageId}/ack`, null, body);
    if (session !== ackSession) return;
    accepted = res.status > 0 && res.status < 400;
    if (!accepted) checkDowntimeDenial(login, res);
    if (accepted) {
      rs.persisted = true;
      if (ackToken === token) ackToken = res.body?.token ?? null;
    }
  } catch (err) {
    accepted = false;
    console.error(`[readstate] ack ${rs.channelId} failed`, err);
  }
  settleAck(rs, messageId, before, accepted);
}

function settleAck(rs: ReadState, messageId: string, before: AckSnapshot, accepted: boolean) {
  const queue = pendingAcks.get(rs);
  if (queue == null) return;
  const index = queue.indexOf(before);
  if (index < 0) return;
  if (accepted) queue.splice(0, index + 1);
  else queue.splice(index, 1);
  if (queue.length === 0) pendingAcks.delete(rs);
  if (accepted) return;

  const target = queue[index] ?? rs;
  restoreAck(target, before);
  if (target === rs) {
    if (messageId === rs.lastMessageId) pausedAutoAck.set(rs, messageId);
    touch(useReadStateStore);
  }
}

function captureAck(rs: ReadState) {
  const queue = getOrCreate(pendingAcks, rs, () => []);
  const queued = rs.outgoingAck == null ? undefined : queue.at(-1);
  if (queued) {
    addMentions(queued, rs.mentionCount, hasFlag(rs.flags, ReadStateFlags.LOW_IMPORTANCE));
    queued.unreadCount += rs.unreadCount;
    queued.oldestUnreadMessageId ??= rs.oldestUnreadMessageId;
    return queued;
  }
  const { ackMessageId, mentionCount, flags, unreadCount, oldestUnreadMessageId } = rs;
  const before = { ackMessageId, mentionCount, flags, unreadCount, oldestUnreadMessageId };
  queue.push(before);
  return before;
}

function markRead(rs: ReadState, messageId: string) {
  rs.unreadCount = 0;
  rs.mentionCount = 0;
  if (rs.flags != null) rs.flags &= ~ReadStateFlags.LOW_IMPORTANCE;
  rs.ackMessageId = messageId;
  touch(useReadStateStore);
}

function takePendingAck(rs: ReadState) {
  const before = captureAck(rs);
  if (rs.outgoingTimer != null) clearTimeout(rs.outgoingTimer);
  rs.outgoingTimer = null;
  rs.outgoingAck = null;
  return before;
}

export function ackThrough(message: Message, visible: Iterable<Message>): boolean {
  const { channel_id: channelId, id } = message;
  const rs = state().states.get(channelId);
  const me = getCurrentUserId();
  if (!me || !rs?.lastMessageId || !canTrackUnreads(channelId) || !hasUnread(channelId) ||
    compareIds(id, rs.lastMessageId) > 0 || compareIds(id, rs.ackMessageId) <= 0) return false;
  const before = takePendingAck(rs);
  if (id === rs.lastMessageId) {
    rs.oldestUnreadMessageId = null;
    markRead(rs, id);
  } else {
    const cursor = rs.ackMessageId ?? idFromTimestamp(getAckTimestamp(rs));
    let next: string | null = null;
    for (const m of visible) {
      if (m.channel_id !== channelId || compareIds(m.id, cursor) <= 0) continue;
      if (compareIds(m.id, id) > 0) {
        if (next == null || compareIds(m.id, next) < 0) next = m.id;
        continue;
      }
      if (rs.unreadCount) rs.unreadCount--;
      if (rs.mentionCount && mentionImportance(m, me)) rs.mentionCount--;
    }
    before.mentionCount -= rs.mentionCount;
    before.unreadCount -= rs.unreadCount;
    rs.ackMessageId = id;
    rs.oldestUnreadMessageId = next;
    if (!rs.mentionCount && rs.flags != null) rs.flags &= ~ReadStateFlags.LOW_IMPORTANCE;
    touch(useReadStateStore);
  }
  void postAck(rs, id, before);
  return true;
}

export function beginBulkAck(channelIds: readonly string[]) {
  const entries: { rs: ReadState; before: AckSnapshot; messageId: string }[] = [];
  batch(() => {
    for (const id of channelIds) {
      const rs = state().states.get(id);
      if (!rs?.lastMessageId || (!hasUnread(id) && !rs.mentionCount) || !canTrackUnreads(id)) continue;
      const messageId = rs.lastMessageId;
      entries.push({ rs, before: takePendingAck(rs), messageId });
      rs.oldestUnreadMessageId = null;
      markRead(rs, messageId);
    }
  });
  return {
    readStates: entries.map(({ rs, messageId }) => ({ channel_id: rs.channelId, message_id: messageId, read_state_type: 0 })),
    settle(accepted: boolean) {
      batch(() => {
        for (const { rs, before, messageId } of entries) settleAck(rs, messageId, before, accepted);
      });
    },
  };
}

export interface AckOptions {
  messageId?: string;
  local?: boolean;
  immediate?: boolean;
  force?: boolean;
}

export function ackChannel(channelId: string, o: AckOptions = {}): boolean {
  if (o.force !== true && !canTrackUnreads(channelId)) return false;
  const rs = getReadState(channelId);
  const messageId = o.messageId ?? rs.lastMessageId;
  if (messageId == null) return false;
  if (o.local === true) {
    cancelAcks(rs);
    rs.oldestUnreadMessageId = null;
  } else {
    const before = captureAck(rs);
    if (rs.outgoingTimer == null || o.immediate) {
      if (rs.outgoingTimer != null) clearTimeout(rs.outgoingTimer);
      rs.outgoingTimer = setTimeout(() => {
        const id = rs.outgoingAck;
        rs.outgoingAck = null;
        rs.outgoingTimer = null;
        if (id != null) void postAck(rs, id, before);
      }, rs.mentionCount > 0 || o.immediate ? 0 : ACK_DEBOUNCE_MS);
    }
    rs.outgoingAck = messageId;
  }
  markRead(rs, messageId);
  return true;
}

function firstUnread(channelId: string, ack: string) {
  return getChannelMessages(channelId).messages.find((m) => isHistoryMessage(m) && compareIds(m.id, ack) > 0)?.id;
}

const newestLoaded = (channelId: string) => getChannelMessages(channelId).messages.findLast(isHistoryMessage)?.id;

function catchUp(channelId: string) {
  const rs = state().states.get(channelId), history = getChannelMessages(channelId);
  const newest = history.cached || history.hasMoreAfter ? undefined : newestLoaded(channelId);
  if (!rs || !newest || compareIds(newest, rs.lastMessageId) <= 0) return;
  rs.lastMessageId = newest;
  touch(useReadStateStore);
}

function isBehind(channelId: string) {
  const { lastMessageId } = getReadState(channelId), newest = newestLoaded(channelId);
  return lastMessageId != null && (!newest || compareIds(newest, lastMessageId) < 0);
}

export function missedMessages(channelId: string): { after?: string } | undefined {
  const { ready, cached, liveOnly, loading, hasMoreAfter } = getChannelMessages(channelId);
  if (!ready || cached || liveOnly || loading != null || hasMoreAfter || !isBehind(channelId)) return;
  return { after: newestLoaded(channelId) };
}

on<{ channelId: string; kind?: LoadKind }>("LOAD_MESSAGES_SUCCESS", ({ channelId, kind }) => afterBatch(() => {
  if (isChannelOpen(channelId)) catchUp(channelId);
  const rs = state().states.get(channelId);
  if (!rs || !hasUnread(channelId)) return;
  const history = getChannelMessages(channelId);
  const ack = rs.ackMessageId ?? idFromTimestamp(getAckTimestamp(rs));
  const first = firstUnread(channelId, ack) ?? null;
  if (first === rs.oldestUnreadMessageId) return;
  const later = first != null && rs.oldestUnreadMessageId != null && compareIds(first, rs.oldestUnreadMessageId) > 0;
  if (kind === "after" && later || history.hasMoreAfter && (!first || later && history.jumpTargetId !== ack)) return;
  rs.oldestUnreadMessageId = first;
  touch(useReadStateStore);
}));

export function channelSelected(channelId: string): void {
  const rs = getReadState(channelId);
  pausedAutoAck.delete(rs);
  catchUp(channelId);
  rs.lastViewed = Math.ceil((Date.now() - DISCORD_EPOCH) / DAY);
  rs.ackAtSelect = rs.ackMessageId ?? idFromTimestamp(getAckTimestamp(rs));
  if (hasUnread(channelId)) {
    const first = firstUnread(channelId, rs.ackAtSelect), old = rs.oldestUnreadMessageId;
    if (first && (!old || compareIds(old, rs.ackAtSelect) <= 0 || compareIds(first, old) < 0)) rs.oldestUnreadMessageId = first;
  } else {
    rs.oldestUnreadMessageId = null;
  }
  touch(useReadStateStore);
}

export function openSideThread(threadId: string): () => void {
  const close = holdSideThread(threadId);
  channelSelected(threadId);
  return close;
}

export function setAtBottom(channelId: string, bottom: boolean): void {
  if (bottom) atBottom.add(channelId);
  else atBottom.delete(channelId);
  if (bottom) maybeAutoAck(channelId);
}

export function isWindowFocused(): boolean {
  return windowFocused;
}

export function isChatFocused(): boolean {
  return windowFocused && isPageInFront();
}

export function setWindowFocused(focused: boolean): void {
  windowFocused = focused;
  ackSelected();
}

export function setAlwaysMarkRead(on: boolean): void {
  writeJSON(ALWAYS_READ_KEY, on);
  useAlwaysMarkRead.setState({ on });
  ackSelected();
}

export function ackSelected(): void {
  for (const id of getOpenChannelIds()) maybeAutoAck(id);
}

usePanes.subscribe(ackSelected);

function maybeAutoAck(channelId: string): AckSnapshot | undefined {
  const seen = windowFocused || (useAlwaysMarkRead.getState().on && globalThis.document?.visibilityState !== "hidden");
  if (!seen || !isPageInFront() || !isChannelOpen(channelId) || !atBottom.has(channelId)) return;
  const cm = getChannelMessages(channelId);
  if (!cm.ready || cm.loading != null || cm.hasMoreAfter || (cm.error || cm.cached) && isBehind(channelId)) return;
  if (!hasUnread(channelId) && getMentionCount(channelId) === 0) return;
  const rs = getReadState(channelId);
  if (pausedAutoAck.get(rs) === rs.lastMessageId || !ackChannel(channelId)) return;
  return pendingAcks.get(rs)?.at(-1);
}

export function mentionsUser(m: Message, userId: string, suppressEveryone: boolean, suppressRoles: boolean): boolean {
  if ((m.mention_everyone && !suppressEveryone) || m.mentions.some((u) => u.id === userId)) return true;
  if (suppressRoles || m.mention_roles.length === 0) return false;
  const guildId = getChannel(m.channel_id)?.guild_id;
  if (guildId == null || getGuild(guildId) == null) return false;
  const roles = getMember(guildId, userId)?.roles ?? [];
  return m.mention_roles.some((r) => roles.includes(r));
}

export function mentionImportance(m: Message, userId: string): "high" | "low" | undefined {
  const c = getChannel(m.channel_id);
  if (!c || isBlockedOrIgnored(m.author.id) || !canSeeMentions(c)) return;
  if (c.type === ChannelType.GROUP_DM && m.type === MessageType.RECIPIENT_REMOVE) return;
  const settings = ugs.getSettings(c.guild_id);
  if (mentionsUser(m, userId, settings.suppress_everyone, settings.suppress_roles)) return "high";
  if (isPrivateChannel(c)) return ugs.isGuildOrCategoryOrChannelMuted(null, c.id) ? undefined : "high";
  if (!ugs.mentionOnAllMessages() || isVoiceChannel(c)) return;
  const all = isThread(c)
    ? ugs.threadNotificationSetting(c) === ugs.ThreadMemberFlags.ALL_MESSAGES
    : !ugs.isChannelMuted(c.guild_id, c.id) && ugs.resolvedMessageNotifications(c) === ugs.MessageNotifications.ALL_MESSAGES;
  if (all) return "low";
}

on<ReadyPayload | null>(["READY", "LOGOUT"], (raw) => {
  ackSession++;
  ackToken = null;
  const partial = raw != null && isPartial(raw.read_state);
  for (const [rs, queue] of pendingAcks) {
    if (partial) {
      for (let i = queue.length - 1; i >= 0; i--) restoreAck(rs, queue[i]);
    }
    cancelAcks(rs);
  }
  pausedAutoAck.clear();
});

on("LOGOUT", () => atBottom.clear());

on<ReadyPayload>("READY", (raw) => {
  if (!isPartial(raw.read_state)) state().states.clear();
  for (const e of entriesOf(raw.read_state)) {
    if ((e.read_state_type ?? 0) !== 0) continue;
    const rs = getReadState(e.id);
    rs.persisted = true;
    rs.mentionCount = e.mention_count ?? 0;
    rs.flags = e.flags;
    rs.lastViewed = e.last_viewed != null ? num(e.last_viewed) : undefined;
    rs.ackMessageId = e.last_message_id == null || e.last_message_id === 0 ? null : String(e.last_message_id);
    rs.ackPinTimestamp = dateMs(e.last_pin_timestamp);
  }
  const ready = normalizeReady(raw);
  for (const c of ready.privateChannels) recordChannel(c);
  for (const g of ready.guilds) {
    for (const c of g.channels.items) recordChannel(c);
    for (const c of g.threads) recordChannel(c);
    for (const c of g.channelUpdates) if (getChannel(c.id)?.guild_id === g.id) recordChannel(c);
  }
  touch(useReadStateStore);
});

function recordChannel(c: ChannelUnread) {
  if (c.last_message_id === undefined && c.last_pin_timestamp === undefined) return;
  const rs = getReadState(c.id);
  if (c.last_message_id !== undefined) rs.lastMessageId = c.last_message_id;
  if (c.last_pin_timestamp !== undefined) rs.lastPinTimestamp = dateMs(c.last_pin_timestamp);
  touch(useReadStateStore);
}

on<ReadySupplemental>("READY_SUPPLEMENTAL", (d) => {
  for (const c of d.lazy_private_channels ?? []) recordChannel(c);
});

on<GatewayGuild>("GUILD_CREATE", (g) => {
  const channels = Array.isArray(g.channels) ? g.channels : g.channels?.items ?? g.channels?.writes;
  for (const c of g.partial_updates?.channels ?? channels ?? []) recordChannel(c);
  for (const c of g.threads ?? []) recordChannel(c);
  for (const c of g.channel_updates ?? []) if (getChannel(c.id)?.guild_id === g.id) recordChannel(c);
});

on<Channel[] | { threads: Channel[] }>("THREAD_LIST_SYNC", (d) => {
  for (const t of Array.isArray(d) ? d : d.threads) recordChannel(t);
});

on<Channel>(["CHANNEL_CREATE", "THREAD_CREATE"], recordChannel);

on<PassiveUpdate>("PASSIVE_UPDATE_V2", (d) => {
  for (const c of d.updated_channels ?? []) if (getChannel(c.id)?.guild_id === d.guild_id) recordChannel(c);
  for (const id of getOpenChannelIds()) {
    if (d.updated_channels?.some((c) => c.id === id) && !missedMessages(id)) maybeAutoAck(id);
  }
});

on<Message>("MESSAGE_CREATE", (m) => {
  if (!isHistoryMessage(m)) return;
  const rs = getReadState(m.channel_id);
  const seen = rs.lastMessageId != null && compareIds(rs.lastMessageId, m.id) >= 0;
  rs.lastMessageId = m.id;
  touch(useReadStateStore);
  const me = getCurrentUserId();
  if (m.author?.id === me && m.type !== MessageType.POLL_RESULT) {
    ackChannel(m.channel_id, { messageId: m.id, local: true, force: true });
    return;
  }
  const unread = maybeAutoAck(m.channel_id) ?? rs;
  unread.oldestUnreadMessageId ??= m.id;
  if (!seen) unread.unreadCount++;
  const importance = me != null ? mentionImportance(m, me) : undefined;
  if (importance) addMentions(unread, 1, importance === "low");
});

on<{ channel_id: string; message_id: string; mention_count?: number; manual?: boolean; flags?: number }>("MESSAGE_ACK", (d) => {
  const rs = getReadState(d.channel_id);
  let target: AckSnapshot = rs;
  if (!d.manual && compareIds(d.message_id, rs.ackMessageId) < 0) {
    const queue = pendingAcks.get(rs);
    if (queue == null) return;
    const index = queue.findLastIndex((s) => compareIds(s.ackMessageId, d.message_id) <= 0);
    if (index < 0) return;
    queue.splice(0, index);
    target = queue[0];
  } else {
    cancelAcks(rs);
    if (d.manual && rs.lastMessageId != null) pausedAutoAck.set(rs, rs.lastMessageId);
  }
  if (!d.manual && d.message_id === target.ackMessageId && compareIds(d.message_id, rs.lastMessageId) < 0) return;
  target.ackMessageId = d.message_id;
  target.unreadCount = 0;
  target.mentionCount = d.mention_count ?? 0;
  if (d.flags != null) target.flags = d.flags;
  else if ((d.manual || target.mentionCount === 0) && target.flags != null) target.flags &= ~ReadStateFlags.LOW_IMPORTANCE;
  target.oldestUnreadMessageId = d.manual ? firstUnread(d.channel_id, d.message_id) ?? null : null;
  if (target === rs) touch(useReadStateStore);
});

on<{ channel_id: string; timestamp?: string }>("CHANNEL_PINS_ACK", (d) => {
  getReadState(d.channel_id).ackPinTimestamp = dateMs(d.timestamp);
  touch(useReadStateStore);
});

on<{ channel_id: string; last_pin_timestamp?: string | null }>("CHANNEL_PINS_UPDATE", (d) => {
  getReadState(d.channel_id).lastPinTimestamp = dateMs(d.last_pin_timestamp);
  touch(useReadStateStore);
});

on("USER_UPDATE", () => {
  ackToken = null;
});

export function hasUnreadPins(channelId: string): boolean {
  const rs = state().states.get(channelId);
  return rs != null && rs.lastPinTimestamp > rs.ackPinTimestamp;
}
