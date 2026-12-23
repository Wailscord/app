import { useShallow } from "zustand/react/shallow";
import { shallow } from "zustand/shallow";
import { ChannelType, type Channel, type Message, type ThreadMember, type User } from "@/discord/types";
import { compareIds } from "@/utils/snowflake";
import { isHistoryMessage, showsEmbeds, USER_MESSAGE_TYPES } from "@/views/chat/constants";
import { createMemo, defineStore, getOrCreate, touch, type Versioned } from "./core";
import { emit, on } from "./dispatcher";
import { cancelMuteExpiry, muteEnd, scheduleMuteExpiry } from "./muteExpiry";
import {
  hydrateChannel,
  normalizeGuild,
  normalizeReady,
  type ChannelUnread,
  type PassiveUpdate,
  type GatewayGuild,
  type NormalizedGuild,
  type ReadyPayload,
  type ReadySupplemental,
} from "./normalize";
import { getCurrentUserId, getUser, useUserStore } from "./user";

interface ChannelState extends Versioned {
  channels: Map<string, Channel>;
  byGuild: Map<string, Set<string>>;
  privateIds: Set<string>;
  privateVersion: number;
  activeThreads: Map<string, Map<string, Set<string>>>;
}

export const useChannelStore = defineStore<ChannelState>(() => ({
  v: 0,
  channels: new Map(),
  byGuild: new Map(),
  privateIds: new Set(),
  privateVersion: 0,
  activeThreads: new Map(),
}));

const THREAD_TYPES: ReadonlySet<number> = new Set([
  ChannelType.ANNOUNCEMENT_THREAD,
  ChannelType.PUBLIC_THREAD,
  ChannelType.PRIVATE_THREAD,
  ChannelType.MEDIA_THREAD,
]);
const VOICE_TYPES: ReadonlySet<number> = new Set([ChannelType.GUILD_VOICE, ChannelType.GUILD_STAGE_VOICE]);
const PRIVATE_TYPES: ReadonlySet<number> = new Set([ChannelType.DM, ChannelType.GROUP_DM]);

export const isThread = (c: Pick<Channel, "type">) => THREAD_TYPES.has(c.type);

const NAMED_TYPES = new Set<number>([
  ChannelType.GUILD_TEXT, ChannelType.GUILD_VOICE, ChannelType.GUILD_ANNOUNCEMENT, ChannelType.GUILD_STAGE_VOICE, ChannelType.GUILD_APP,
]);

export function isAgeRestrictedChannel(channel: Channel): boolean {
  if (channel.nsfw) return true;
  if (!isThread(channel)) return NAMED_TYPES.has(channel.type) && /^nsfw(-|$)/.test(channel.name ?? "");
  const parent = getChannel(channel.parent_id);
  return !!parent && isAgeRestrictedChannel(parent);
}
export const isVoiceChannel = (c: Pick<Channel, "type">) => VOICE_TYPES.has(c.type);
export const supportsChannelApp = (type: unknown) => type === ChannelType.GUILD_APP || type === ChannelType.GUILD_VOICE;
export const isPrivateChannel = (c: Pick<Channel, "type">) => PRIVATE_TYPES.has(c.type);
export function isSystemDM(channel: Channel): boolean {
  if (channel.type !== ChannelType.DM) return false;
  const recipient = channel.recipients?.[0];
  return recipient?.system === true || getUser(channel.recipient_ids?.[0] ?? recipient?.id)?.system === true;
}
const discord = "643945264868098049";
function isDiscordInbox(channel: Channel | undefined): channel is Channel {
  return !!channel && !channel.guild_id && isSystemDM(channel) && (channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id) === discord &&
    (!channel.recipients?.length || channel.recipients[0].id === discord);
}

export function discordInboxId() {
  const channel = getChannel(getDMChannelId(discord));
  if (isDiscordInbox(channel)) return channel.id;
}

export function isDiscordNotice(message: Message): boolean {
  if (message.author?.id !== discord || message.author.system !== true || message.webhook_id || message.application_id ||
    message.application || message.guild_id || message.message_reference || message.referenced_message ||
    message.message_snapshots?.length || !isHistoryMessage(message) || !showsEmbeds(message.flags)) return false;
  return isDiscordInbox(getChannel(message.channel_id));
}

export function isInterviewChannel(c: Channel | undefined): boolean {
  return c != null && isPrivateChannel(c) && ((c.flags ?? 0) & (1 << 16)) !== 0;
}
export const isForumLike = (c: Pick<Channel, "type">) =>
  c.type === ChannelType.GUILD_FORUM || c.type === ChannelType.GUILD_MEDIA;
export const isThreadParent = (channel: Pick<Channel, "type">) => isForumLike(channel) || channel.type === ChannelType.GUILD_TEXT ||
  channel.type === ChannelType.GUILD_ANNOUNCEMENT || channel.type === ChannelType.GUILD_APP;
export const isForumPost = (channel: Channel, parent?: Channel) =>
  channel.type === ChannelType.PUBLIC_THREAD && parent != null && isForumLike(parent);
export function getForumParent(post: Channel) {
  if (!post.guild_id || (post.type !== ChannelType.PUBLIC_THREAD && post.type !== ChannelType.MEDIA_THREAD)) return;
  const parent = getChannel(post.parent_id);
  if (parent?.guild_id === post.guild_id && isForumLike(parent)) return parent;
}

export const isModeratorReportChannel = (c: Channel) => ((c.flags ?? 0) & (1 << 19)) !== 0;
export const HIDE_MEDIA_DOWNLOAD_OPTIONS = 1 << 15;
export const SPOILER_CHANNEL = 1 << 21;
export const TIER_PREVIEW = 1 << 13;
export const isSpoilerChannel = (c: Channel) => ((c.flags ?? 0) & SPOILER_CHANNEL) !== 0;
export const isArchivedThread = (c: Channel) => c.thread_metadata?.archived === true;
export const POST_PINNED = 1 << 1;
export const isPostPinned = (c: Channel) => ((c.flags ?? 0) & POST_PINNED) !== 0;

const memo = createMemo<unknown>();
const state = () => useChannelStore.getState();

function removeThread(c: Channel): void {
  if (c.guild_id == null || c.parent_id == null) return;
  const parents = state().activeThreads.get(c.guild_id);
  parents?.get(c.parent_id)?.delete(c.id);
  if (parents?.get(c.parent_id)?.size === 0) parents.delete(c.parent_id);
}

function refreshThreadMute(id: string) {
  const thread = getChannel(id);
  if (!thread?.member?.muted) return;
  patchChannel(id, { member: { ...thread.member, muted: false } });
}

export function putChannel(channel: Channel): void {
  const s = state();
  const c = isPrivateChannel(channel) ? hydrateChannel(channel, useUserStore.getState().users) : channel;
  const prev = s.channels.get(c.id);
  let merged = c;
  if (isThread(c) && c.member && !ownMembership(c.id, c.member)) merged = { ...c, member: undefined };
  if (prev && isThread(prev) && (prev.guild_id !== c.guild_id || prev.parent_id !== c.parent_id)) removeThread(prev);
  s.channels.set(c.id, merged);
  if (isPrivateChannel(c)) {
    s.privateIds.add(c.id);
    s.privateVersion++;
  } else if (isThread(c)) {
    if (merged.member !== prev?.member) scheduleMuteExpiry(c.id, muteEnd(merged.member), refreshThreadMute);
    if (isArchivedThread(merged)) removeThread(merged);
    else if (c.guild_id != null && c.parent_id != null) {
      const parents = getOrCreate(s.activeThreads, c.guild_id, () => new Map<string, Set<string>>());
      getOrCreate(parents, c.parent_id, () => new Set<string>()).add(c.id);
    }
  } else if (c.guild_id != null) {
    getOrCreate(s.byGuild, c.guild_id, () => new Set<string>()).add(c.id);
  }
  touch(useChannelStore);
}

export function deleteChannel(id: string): void {
  const s = state();
  const c = s.channels.get(id);
  if (c == null) return;
  s.channels.delete(id);
  if (s.privateIds.delete(id)) s.privateVersion++;
  if (c.guild_id != null) s.byGuild.get(c.guild_id)?.delete(id);
  if (isThread(c)) {
    cancelMuteExpiry(id);
    removeThread(c);
  }
  touch(useChannelStore);
}

function patchChannel(id: string, patch: Partial<Channel>): void {
  const s = state();
  const c = s.channels.get(id);
  if (c == null) return;
  s.channels.set(id, { ...c, ...patch });
  if (isPrivateChannel(c)) s.privateVersion++;
  touch(useChannelStore);
}

function applyCursors(guildId: string, updates: readonly ChannelUnread[]): void {
  for (const { id, last_message_id, last_pin_timestamp } of updates) {
    const c = getChannel(id);
    if (!c || c.guild_id !== guildId) continue;
    const message = last_message_id === undefined ? c.last_message_id : last_message_id;
    const pin = last_pin_timestamp === undefined ? c.last_pin_timestamp : last_pin_timestamp;
    if (message !== c.last_message_id || pin !== c.last_pin_timestamp) patchChannel(id, { last_message_id: message, last_pin_timestamp: pin });
  }
}

function applyGuild(n: NormalizedGuild): void {
  if (n.unavailable) return;
  const s = state();
  if (n.channels.full) {
    for (const id of s.byGuild.get(n.id) ?? []) s.channels.delete(id);
    s.byGuild.delete(n.id);
  }
  for (const id of n.channels.deletes) deleteChannel(id);
  for (const c of n.channels.items) putChannel(c);
  for (const t of n.threads) putChannel(t);
  applyCursors(n.id, n.channelUpdates);
}

export function getChannel(id: string | null | undefined): Channel | undefined {
  return id == null ? undefined : state().channels.get(id);
}

export function getGuildChannels(guildId: string): Channel[] {
  return memo(`guild:${guildId}`, [state().v], () =>
    [...(state().byGuild.get(guildId) ?? [])].map((id) => state().channels.get(id)).filter((c) => c != null),
  ) as Channel[];
}

export function getPrivateChannels(): Channel[] {
  const s = state();
  return memo("private", [s.privateVersion], () => {
    const channels: Channel[] = [];
    for (const id of s.privateIds) {
      const channel = s.channels.get(id);
      if (channel) channels.push(channel);
    }
    return channels;
  }) as Channel[];
}

export const SPAM = 1 << 5;
export const HAS_ONLY_SYSTEM_MESSAGES = 1 << 23;
const UNLISTED = 1 << 26;

export function isSpamRequest(channel: Channel): boolean {
  return channel.is_spam === true || ((channel.flags ?? 0) & SPAM) !== 0;
}

export function isMessageRequest(channel: Channel): boolean {
  return channel.type === ChannelType.DM && (channel.is_message_request === true || isSpamRequest(channel));
}

export function isUnlisted(channel: Channel): boolean {
  return ((channel.flags ?? 0) & UNLISTED) !== 0;
}

export function isHiddenConversation(channel: Channel): boolean {
  return isPrivateChannel(channel) && (isUnlisted(channel) || !!channel.is_message_request || isSpamRequest(channel));
}

export function isListedConversation(channel: Channel): boolean {
  return isPrivateChannel(channel) && !isHiddenConversation(channel);
}

export function getActiveThreads(guildId: string, parentId: string): Channel[] {
  return memo(`threads:${guildId}:${parentId}`, [state().v], () =>
    [...(state().activeThreads.get(guildId)?.get(parentId) ?? [])]
      .map((id) => state().channels.get(id))
      .filter((c) => c != null)
      .toSorted((a, b) => compareIds(b.id, a.id)),
  ) as Channel[];
}

export function getActiveThreadsForGuild(guildId: string): ReadonlyMap<string, Set<string>> {
  return state().activeThreads.get(guildId) ?? new Map();
}

export function isActiveThread(c: Channel): boolean {
  return c.guild_id != null && c.parent_id != null && state().activeThreads.get(c.guild_id)?.get(c.parent_id)?.has(c.id) === true;
}

export function hasJoinedThread(c: Channel | undefined): boolean {
  return c?.member != null;
}

export function getDMChannelId(userId: string): string | undefined {
  for (const c of getPrivateChannels()) {
    if (c.type === ChannelType.DM && c.recipient_ids?.[0] === userId) return c.id;
    if (c.type === ChannelType.DM && c.recipients?.[0]?.id === userId) return c.id;
  }
  return undefined;
}

function byPosition(a: Channel, b: Channel): number {
  return (a.position ?? 0) - (b.position ?? 0) || compareIds(a.id, b.id);
}

export function sidebarOrder(a: Channel, b: Channel): number {
  return Number(isVoiceChannel(a)) - Number(isVoiceChannel(b)) || byPosition(a, b);
}

export interface ChannelCategoryGroup {
  category: Channel | null;
  channels: Channel[];
}

export function getChannelTree(guildId: string): ChannelCategoryGroup[] {
  return memo(`tree:${guildId}`, [state().v], () => {
    const all = getGuildChannels(guildId);
    const categories = all.filter((c) => c.type === ChannelType.GUILD_CATEGORY).toSorted(byPosition);
    const children = new Map<string | null, Channel[]>();
    for (const c of all) {
      if (c.type !== ChannelType.GUILD_CATEGORY && c.type !== ChannelType.GUILD_SPACE) getOrCreate(children, c.parent_id ?? null, () => []).push(c);
    }
    const known = new Set(categories.map((c) => c.id));
    const loose = all.filter((c) => c.type !== ChannelType.GUILD_CATEGORY && c.type !== ChannelType.GUILD_SPACE && (c.parent_id == null || !known.has(c.parent_id)));
    return [
      { category: null, channels: loose.toSorted(sidebarOrder) },
      ...categories.map((category) => ({ category, channels: (children.get(category.id) ?? []).toSorted(sidebarOrder) })),
    ];
  }) as ChannelCategoryGroup[];
}

export const useChannel = (id: string | null | undefined) => useChannelStore((s) => (id == null ? undefined : s.channels.get(id)));
function channelDetails({ last_message_id: _message, last_pin_timestamp: _pin, ...details }: Channel): Channel {
  return details;
}

export function useChannelDetails(channel: Channel): Channel {
  return useChannelStore(useShallow((s) => channelDetails(s.channels.get(channel.id) ?? channel)));
}

export function isCurrentChannel(channel: Channel): boolean {
  const current = getChannel(channel.id);
  return current != null && shallow(channelDetails(current), channelDetails(channel));
}

export const useGuildChannels = (guildId: string) => useChannelStore(() => getGuildChannels(guildId));
export const useChannelTree = (guildId: string) => useChannelStore(() => getChannelTree(guildId));
export const useActiveThreads = (guildId: string, parentId: string) =>
  useChannelStore(() => getActiveThreads(guildId, parentId));

on<ReadyPayload>("READY", (raw) => {
  const r = normalizeReady(raw);
  const s = state();
  const keep = new Set(r.guilds.filter((g) => g.partial).map((g) => g.id));
  if (keep.size === 0) {
    s.channels.clear();
    s.byGuild.clear();
    s.activeThreads.clear();
  } else {
    for (const c of s.channels.values()) {
      if (!c.guild_id || !keep.has(c.guild_id)) deleteChannel(c.id);
      else if (c.member?.muted) scheduleMuteExpiry(c.id, muteEnd(c.member), refreshThreadMute);
    }
  }
  s.privateIds.clear();
  s.privateVersion++;
  for (const c of r.privateChannels) putChannel(c);
  for (const g of r.guilds) applyGuild(g);
  touch(useChannelStore);
});

on<ReadySupplemental>("READY_SUPPLEMENTAL", (d) => {
  for (const c of d.lazy_private_channels ?? []) putChannel(c);
});

on<GatewayGuild>("GUILD_CREATE", (g) => applyGuild(normalizeGuild(g)));

on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", (d) => {
  if (d.unavailable === true) return;
  for (const c of [...state().channels.values()]) if (c.guild_id === d.id) deleteChannel(c.id);
  state().activeThreads.delete(d.id);
});

on<Channel>("CHANNEL_CREATE", (c) => putChannel(c));

on<Channel>(["CHANNEL_UPDATE", "THREAD_CREATE", "THREAD_UPDATE"], (c) => {
  const prev = state().channels.get(c.id);
  const patch = c.recipients != null || c.recipient_ids != null ? hydrateChannel(c, useUserStore.getState().users) : c;
  const next = { ...prev, ...patch, bitrate: c.bitrate ?? prev?.bitrate };
  if (prev?.type === ChannelType.DM && prev.safety_warnings?.length && patch.safety_warnings === undefined &&
      (next.type !== ChannelType.DM || next.recipient_ids?.length !== 1 || next.recipient_ids[0] !== prev.recipient_ids?.[0])) {
    delete next.safety_warnings;
  }
  putChannel(next);
});

on<{ id: string }>(["CHANNEL_DELETE", "THREAD_DELETE"], (c) => deleteChannel(c.id));

type VoiceInfo = Pick<Channel, "id" | "status" | "voice_start_time">;

function patchVoiceInfo(guildId: string, id: string, patch: Omit<VoiceInfo, "id">) {
  const channel = getChannel(id);
  if (!guildId || channel?.guild_id !== guildId || channel.type !== ChannelType.GUILD_VOICE) return;
  if (("status" in patch && (channel.status ?? null) !== patch.status) ||
      ("voice_start_time" in patch && (channel.voice_start_time ?? null) !== patch.voice_start_time)) {
    patchChannel(id, patch);
  }
}

on<VoiceInfo & { guild_id: string }>("VOICE_CHANNEL_STATUS_UPDATE", ({ guild_id, id, status }) => {
  patchVoiceInfo(guild_id, id, { status: status ?? null });
});

on<VoiceInfo & { guild_id: string }>("VOICE_CHANNEL_START_TIME_UPDATE", ({ guild_id, id, voice_start_time }) => {
  patchVoiceInfo(guild_id, id, { voice_start_time: voice_start_time ?? null });
});

on<{ guild_id: string; channels: VoiceInfo[] }>("CHANNEL_INFO", ({ guild_id, channels }) => {
  const ids = state().byGuild.get(guild_id);
  if (!ids || !Array.isArray(channels)) return;
  const byId = new Map<string, VoiceInfo>();
  for (const info of channels) byId.set(info.id, info);
  for (const id of ids) {
    if (getChannel(id)?.type !== ChannelType.GUILD_VOICE) continue;
    const info = byId.get(id);
    patchVoiceInfo(guild_id, id, { status: info?.status ?? null, voice_start_time: info?.voice_start_time ?? null });
  }
});

function ownMembership(id: string, member: ThreadMember) {
  return (member.id == null || member.id === id) && (member.user_id == null || member.user_id === getCurrentUserId());
}

function setThreadMember(id: string, member: ThreadMember | undefined, guildId?: string) {
  const thread = getChannel(id);
  if (!thread || !isThread(thread) || (guildId != null && thread.guild_id !== guildId)) return;
  if (member && !ownMembership(id, member)) return;
  patchChannel(id, { member });
  scheduleMuteExpiry(id, muteEnd(member), refreshThreadMute);
}

on<{ guild_id: string; channel_ids?: string[]; threads: Channel[]; members?: ThreadMember[] }>("THREAD_LIST_SYNC", (d) => {
  const listed = new Set(d.threads.map((t) => t.id));
  const scope = d.channel_ids == null ? null : new Set(d.channel_ids);
  for (const [parent, ids] of getActiveThreadsForGuild(d.guild_id)) {
    if (scope && !scope.has(parent)) continue;
    for (const id of ids) {
      if (!listed.has(id)) emit("THREAD_DELETE", { id, guild_id: d.guild_id, parent_id: parent });
    }
  }
  for (const t of d.threads) putChannel({ ...t, guild_id: d.guild_id });
  for (const member of d.members ?? []) {
    if (member.id != null && listed.has(member.id)) setThreadMember(member.id, member);
  }
});

on<ThreadMember & { id: string; guild_id?: string }>("THREAD_MEMBER_UPDATE", (m) => setThreadMember(m.id, m, m.guild_id));

on<{ id: string; guild_id?: string; added_members?: ThreadMember[]; removed_member_ids?: string[]; member_count?: number; member_ids_preview?: string[] }>(
  "THREAD_MEMBERS_UPDATE",
  (d) => {
    const me = getCurrentUserId();
    const thread = getChannel(d.id);
    if (me == null || !thread || !isThread(thread) || (d.guild_id != null && thread.guild_id !== d.guild_id)) return;
    const removed = d.removed_member_ids;
    const preview = d.member_ids_preview ?? (removed && thread.member_ids_preview?.filter((id) => !removed.includes(id)));
    if (d.member_count != null || preview) {
      patchChannel(d.id, { member_count: d.member_count ?? thread.member_count, member_ids_preview: preview ?? thread.member_ids_preview });
    }
    const added = d.added_members?.find((m) => m.user_id === me);
    if (added != null) setThreadMember(d.id, added);
    else if (d.removed_member_ids?.includes(me)) setThreadMember(d.id, undefined);
  },
);

on<{ channel_id: string; user: User }>("CHANNEL_RECIPIENT_ADD", (d) => {
  const c = state().channels.get(d.channel_id);
  if (c == null) return;
  patchChannel(d.channel_id, {
    recipients: [...(c.recipients ?? []).filter((u) => u.id !== d.user.id), d.user],
    recipient_ids: [...(c.recipient_ids ?? []).filter((id) => id !== d.user.id), d.user.id],
  });
});

on<{ channel_id: string; user: User }>("CHANNEL_RECIPIENT_REMOVE", (d) => {
  const c = state().channels.get(d.channel_id);
  if (c == null) return;
  patchChannel(d.channel_id, {
    recipients: c.recipients?.filter((u) => u.id !== d.user.id),
    recipient_ids: c.recipient_ids?.filter((id) => id !== d.user.id),
  });
});

on<Message>("MESSAGE_CREATE", (m) => {
  if (!isHistoryMessage(m)) return;
  const c = state().channels.get(m.channel_id);
  if (!c) return;
  const newer = compareIds(m.id, c.last_message_id) > 0;
  if (c.type === ChannelType.DM && c.flags && (c.flags & HAS_ONLY_SYSTEM_MESSAGES) && USER_MESSAGE_TYPES.has(m.type)) {
    patchChannel(c.id, { flags: c.flags & ~HAS_ONLY_SYSTEM_MESSAGES, last_message_id: newer ? m.id : c.last_message_id });
  } else if (newer) patchChannel(c.id, { last_message_id: m.id });
});

on<{ channel_id: string; last_pin_timestamp?: string | null }>("CHANNEL_PINS_UPDATE", (d) =>
  patchChannel(d.channel_id, { last_pin_timestamp: d.last_pin_timestamp ?? null }),
);

on<PassiveUpdate>("PASSIVE_UPDATE_V2", (d) => applyCursors(d.guild_id, d.updated_channels ?? []));

