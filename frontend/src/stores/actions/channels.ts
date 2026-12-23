import { announce } from "@/components/common/announce";
import { useDeadline } from "@/components/common/useDeadline";
import { ChannelType, type Channel, type ChannelOverride, type Message, type StickerItem, type ThreadMember, type User, type UserGuildSettings } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import { t } from "@/i18n";
import { isHistoryMessage } from "@/views/chat/constants";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { MAX_FILES } from "@/views/forum/files";
import { Permissions } from "@/utils/permissions";
import { canInteractInThread, canReadHistory, canRemoveThreadMember, channelBarrier, listedThread, useAccess } from "../channelAccess";
import { appliedPostTags, hasForumStarter, MAX_POST_TAGS } from "../forum";
import { getThreadMessageCount } from "../threadCount";
import { deletionBlock } from "./channelProtection";
import { codedLinkSession } from "../codedLinks";
import { batch, defineStore, touch } from "../core";
import { getFavoriteGroups } from "../favoritesSidebar";
import { getGuild, isJoinedGuild, isUnavailable } from "../guild";
import { canSendMessages } from "../guildVerification";
import { useLurkingStore } from "../lurking";
import { getMember } from "../member";
import { getChannelMessages, getMessage } from "../message";
import { checkDowntimeDenial, downtimeLogin } from "../restrictedHours";
import { can } from "../permission";
import { getRolePreview } from "../rolePreview";
import { canSendSticker } from "../stickerAccess";
import { managePermission, THREAD_ARCHIVE_OPTIONS, type NewChannelType } from "./channelSettings";
import { forumTagError, GAME_DESCRIPTION_LIMIT, gameForum, gamePostTitle, validForumAttachments } from "./forumCreate";
import { reviewedParty, type GamePostParty } from "./gamePost";
import { loadChannelApps, writeAppChannel, type ChannelAppSelection } from "./appChannels";
import { channelCreationLifetime, prepareChannelCreation, type ChannelCreationOptions } from "./channelCreation";
import { threadError } from "./threadErrors";
import { DiscordService } from "@/platform/native";
import type { APIResponse, DiscordError, UploadedAttachment } from "@/platform/types";
import { emit, on } from "../dispatcher";
import {
  getActiveThreads, getActiveThreadsForGuild, getChannel, getGuildChannels, hasJoinedThread, isArchivedThread, isForumLike,
  isForumPost, isHiddenConversation, isListedConversation, isModeratorReportChannel, isPostPinned, isPrivateChannel, isThread, isThreadParent, POST_PINNED,
} from "../channel";
import { beginBulkAck, canTrackUnreads, getMentionCount, hasUnread } from "../readState";
import { beginEventAck, type UnreadEvents } from "../eventReadState";
import { getCurrentUser, getCurrentUserId, upsertUser, upsertUsers } from "../user";
import { ChannelFlags, isMuteActive, isMuted, isOptInEnabled } from "../userGuildSettings";
import { api, deleteMessage, DiscordAPIError, messageContent, requestInSession } from "./messages";
import { updateGuildSettings } from "./misc";
import { queueWrite } from "./queueWrite";

export const MUTE_DURATIONS = [
  { value: 900, key: "8ot6gv" },
  { value: 3600, key: "UMWBZr" },
  { value: 10800, key: "QmYWtu" },
  { value: 28800, key: "EpAXPC" },
  { value: 86400, key: "755t4q" },
  { value: -1, key: "r3LawO" },
] as const;

export function muteSettings(seconds: number, now = Date.now()) {
  return {
    muted: true,
    mute_config: { selected_time_window: seconds, end_time: seconds > 0 ? new Date(now + seconds * 1000).toISOString() : null },
  };
}

type NotificationPatch = Partial<Omit<UserGuildSettings, "channel_overrides" | "guild_id" | "version">>;

export function updateGuildNotificationSettings(guildId: string, patch: NotificationPatch | ((flags: number) => NotificationPatch)) {
  const muted = isMuted(guildId);
  const saved = updateGuildSettings(guildId, (current) => typeof patch === "function" ? patch(current.flags) : patch);
  const now = isMuted(guildId);
  if (now !== muted) announce(t(now ? "0Q67BD" : "Vtxuz2"), "polite");
  return saved;
}

export function updateChannelOverrideSettings(guildId: string | null, channelId: string, patch: Partial<ChannelOverride> | ((flags: number) => Partial<ChannelOverride>)) {
  const saved = updateGuildSettings(guildId, (current) => ({
    channel_overrides: { [channelId]: typeof patch === "function" ? patch(current.channel_overrides[channelId]?.flags ?? 0) : patch },
  }));
  announce(t("MlIsJ8"));
  return saved;
}

export async function setForumPostAlerts(guildId: string, channelId: string, enabled: boolean) {
  const channel = getChannel(channelId);
  if (!channel || !isForumLike(channel) || channelBarrier(channel, guildId) === "denied") throw new Error(t("RW4lJz"));
  const { NEW_FORUM_THREADS_ON: on, NEW_FORUM_THREADS_OFF: off } = ChannelFlags;
  await updateChannelOverrideSettings(guildId, channelId, (flags) => ({ flags: (flags & ~(on | off)) | (enabled ? on : off) }));
}

export const leaveGuild = async (guildId: string, lurking = false, beforeWrite?: () => void) =>
  (await requestInSession("DELETE", `/users/@me/guilds/${guildId}`, { lurking }, undefined, undefined, undefined, beforeWrite)).body;

export function getChannelDeletion(channelId: string): "channel" | "message" | null {
  const channel = getChannel(channelId);
  if (!channel) return null;
  if (isPrivateChannel(channel)) return "channel";
  const guild = getGuild(channel.guild_id);
  if (!guild || guild.geo_restricted || isUnavailable(guild.id)) return null;
  const manager = can(managePermission(channel), channel);
  if (isModeratorReportChannel(channel) && (!manager || hasForumStarter(channelId))) return null;
  if (manager) return "channel";
  if (!isForumPost(channel, getChannel(channel.parent_id)) || channel.owner_id == null || channel.owner_id !== getCurrentUserId() ||
      !can(Permissions.VIEW_CHANNEL, channel)) return null;
  return getThreadMessageCount(channelId) < 1 ? "channel" : hasForumStarter(channelId) ? "message" : null;
}

export async function deleteChannel(channelId: string): Promise<void> {
  const channel = getChannel(channelId);
  if (!channel || getChannelDeletion(channelId) !== "channel") throw new Error(t("RW4lJz"));
  const guild = getGuild(channel.guild_id);
  if (guild && await deletionBlock(channelId)) throw new Error(t("TY/V+H"));
  await requestInSession("DELETE", `/channels/${channelId}`, undefined, undefined, undefined, undefined, () => {
    if (getChannel(channelId) !== channel || getGuild(channel.guild_id) !== guild || getChannelDeletion(channelId) !== "channel") {
      throw new Error(t("RW4lJz"));
    }
  });
}

export async function deletePostStarter(channelId: string): Promise<void> {
  if (getChannelDeletion(channelId) !== "message") throw new Error(t("RW4lJz"));
  await deleteMessage(channelId, channelId);
}

export async function bulkAck(channelIds: readonly string[], events?: readonly UnreadEvents[]): Promise<void> {
  const pending = beginBulkAck(channelIds);
  const eventAcks = events?.length ? batch(() => {
    const acks: ((accepted: boolean) => void)[] = [];
    for (const entry of events) {
      const settle = beginEventAck(entry);
      if (!settle) continue;
      acks.push(settle);
      pending.readStates.push({ channel_id: entry.guildId, message_id: entry.through, read_state_type: 1 });
    }
    return acks;
  }) : undefined;
  if (!pending.readStates.length) return;
  let accepted = false;
  try {
    await api("POST", "/read-states/ack-bulk", { read_states: pending.readStates });
    accepted = true;
  } finally {
    pending.settle(accepted);
    if (eventAcks?.length) batch(() => {
      for (const settle of eventAcks) settle(accepted);
    });
  }
}

export function unreadChannelIds(guildId: string) {
  const ids: string[] = [];
  const add = (id: string) => {
    if ((hasUnread(id) || getMentionCount(id) > 0) && canTrackUnreads(id)) ids.push(id);
  };
  for (const channel of getGuildChannels(guildId)) add(channel.id);
  for (const threads of getActiveThreadsForGuild(guildId).values()) {
    for (const id of threads) if (getChannel(id)?.member) add(id);
  }
  return ids;
}

export function unreadFavoriteIds() {
  const ids = new Set<string>();
  const add = (id: string) => {
    if ((hasUnread(id) || getMentionCount(id) > 0) && canTrackUnreads(id)) ids.add(id);
  };
  for (const { rows } of getFavoriteGroups()) for (const { channel } of rows) {
    add(channel.id);
    if (channel.guild_id && !isThread(channel)) for (const thread of getActiveThreads(channel.guild_id, channel.id)) if (thread.member) add(thread.id);
  }
  return Array.from(ids);
}

export function unreadCategoryIds(guildId: string, categoryId: string) {
  return unreadChannelIds(guildId).filter((id) => {
    const channel = getChannel(id);
    const parent = channel && isThread(channel) ? getChannel(channel.parent_id) : channel;
    return parent?.parent_id === categoryId && (parent === channel || !isMuteActive(channel?.member));
  });
}

export type SearchQuery = Record<string, string | number | boolean | (string | number | boolean)[] | undefined>;

export interface SearchResponse {
  total_results: number;
  messages: Message[][];
  doing_deep_historical_index?: boolean;
  documents_indexed?: number;
}

export type SearchResult = { status: "ok"; body: SearchResponse } | { status: "indexing"; retryAfterMs: number };

function toQuery(q: SearchQuery): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(q)) {
    if (v == null) continue;
    out[k] = (Array.isArray(v) ? v : [v]).map(String);
  }
  return out;
}

interface SearchTabsResponse {
  tabs: { messages: Omit<SearchResponse, "messages"> & { results: Message[][] } };
}

type SearchOrigin = { scope: "guild" | "dm"; id: string } | { scope: "allDMs" };

export function searchHitChannel(hit: Pick<Message, "channel_id" | "guild_id" | "flags">, origin: SearchOrigin, filter?: SearchQuery[string]): Channel | undefined {
  if (!isHistoryMessage(hit)) return;
  if (filter != null && !(Array.isArray(filter) ? filter.includes(hit.channel_id) : filter === hit.channel_id)) return;
  const channel = getChannel(hit.channel_id);
  if (!channel || (hit.guild_id != null && hit.guild_id !== channel.guild_id)) return;
  if (origin.scope === "guild") {
    if (channel.guild_id !== origin.id) return;
  } else if (origin.scope === "dm") {
    if (!isPrivateChannel(channel) || channel.id !== origin.id) return;
  } else if (!isListedConversation(channel)) return;
  return canReadHistory(channel) ? channel : undefined;
}

function searchResult(res: APIResponse<(SearchResponse | SearchTabsResponse) & DiscordError>, origin: SearchOrigin, query: SearchQuery): SearchResult {
  if (res.status === 202) {
    const after = Number(res.body?.retry_after);
    return { status: "indexing", retryAfterMs: Number.isFinite(after) && after > 0 ? after * 1000 : 5000 };
  }
  let body: SearchResponse;
  if ("tabs" in res.body) {
    const { total_results, results, doing_deep_historical_index, documents_indexed } = res.body.tabs.messages;
    body = { total_results, messages: results, doing_deep_historical_index, documents_indexed };
  } else body = res.body;
  const allowed = (m: Message) => searchHitChannel(m, origin, query.channel_id) != null;
  body.messages = body.messages.filter((group) => group.length > 0 && group.every(allowed));
  batch(() => {
    for (const group of body.messages) {
      for (const m of group) if (m.webhook_id == null) upsertUser(m.author);
    }
  });
  return { status: "ok", body };
}

export async function searchMessages(scope: "guild" | "dm", id: string, query: SearchQuery): Promise<SearchResult> {
  const path = scope === "guild" ? `/guilds/${id}/messages/search` : `/channels/${id}/messages/search`;
  return searchResult(await requestInSession<SearchResponse>("GET", path, null, toQuery(query)), { scope, id }, query);
}

export async function searchAllDMs(query: SearchQuery, sessionId: string, queryId: string): Promise<SearchResult> {
  const { channel_id, include_nsfw, pinned, ...filters } = query;
  const body = {
    include_nsfw: include_nsfw === true,
    channel_ids: channel_id,
    tabs: { messages: { ...filters, pinned: Array.isArray(pinned) ? pinned[0] : pinned } },
    track_exact_total_hits: true,
    search_session_id: sessionId,
    search_query_id: queryId,
  };
  return searchResult(await requestInSession<SearchTabsResponse>("POST", "/users/@me/messages/search/tabs", body), { scope: "allDMs" }, query);
}

export async function fetchMentions(o: { before?: string; limit?: number; guildId?: string | null; roles?: boolean; everyone?: boolean }): Promise<Message[]> {
  const messages = await api<Message[]>(
    "GET",
    "/users/@me/mentions",
    undefined,
    toQuery({ before: o.before, limit: o.limit ?? 25, guild_id: o.guildId ?? undefined, roles: o.roles ?? true, everyone: o.everyone ?? true }),
  );
  batch(() => {
    for (const m of messages) {
      const channel = getChannel(m.channel_id);
      if (!channel || isHiddenConversation(channel) || m.webhook_id != null) continue;
      if (m.guild_id != null && m.guild_id !== channel.guild_id) continue;
      if (canReadHistory(channel)) upsertUser(m.author);
    }
  });
  return messages;
}

export const deleteRecentMention = (messageId: string) => api("DELETE", `/users/@me/mentions/${messageId}`);

interface ThreadPage {
  threads: Channel[];
  members?: (ThreadMember & { id: string })[];
  first_messages?: Message[];
  has_more?: boolean;
  total_results?: number;
}

export interface ThreadSearchResponse {
  threads: Channel[];
  has_more: boolean;
  next_offset: number;
}

type ThreadChanges = { ids: Set<string>; starters: Set<string>; syncs: { guild_id: string; channel_ids?: string[] }[] };
const pendingThreads = new Set<ThreadChanges>();

on<{ id: string }>(["THREAD_CREATE", "THREAD_UPDATE", "THREAD_DELETE", "THREAD_MEMBER_UPDATE", "THREAD_MEMBERS_UPDATE", "CHANNEL_DELETE"], ({ id }) => {
  for (const changes of pendingThreads) changes.ids.add(id);
});
on<{ guild_id: string; channel_ids?: string[]; threads: Channel[] }>("THREAD_LIST_SYNC", ({ guild_id, channel_ids, threads }) => {
  for (const changes of pendingThreads) {
    changes.syncs.push({ guild_id, channel_ids });
    for (const thread of threads) changes.ids.add(thread.id);
  }
});

on<{ channel_id: string; id?: string; ids?: string[] }>(["MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE", "MESSAGE_DELETE_BULK"], (d) => {
  if (d.id !== d.channel_id && !d.ids?.includes(d.channel_id)) return;
  for (const changes of pendingThreads) changes.starters.add(d.channel_id);
});

async function threadRequest<T>(request: () => Promise<T>) {
  const changes: ThreadChanges = { ids: new Set(), starters: new Set(), syncs: [] };
  pendingThreads.add(changes);
  try {
    const result = await request();
    const changed = (thread: Channel) => changes.ids.has(thread.id) || changes.starters.has(thread.id) || changes.ids.has(thread.parent_id ?? "") ||
      (!isArchivedThread(thread) || thread.type === ChannelType.PRIVATE_THREAD) && changes.syncs.some((s) => s.guild_id === thread.guild_id &&
        (s.channel_ids == null || s.channel_ids.includes(thread.parent_id ?? "")));
    return { result, changed, changedStarter: (id: string) => changes.starters.has(id) };
  } finally {
    pendingThreads.delete(changes);
  }
}

let threadLookups = new Map<string, ReturnType<typeof threadRequest<Channel>>>();
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => { threadLookups = new Map(); });

export async function resolveThread(id: string, guildId: string, parentId?: string): Promise<Channel | undefined> {
  const session = threadLookups;
  let lookup = session.get(id);
  if (!lookup) {
    lookup = threadRequest(() => api<Channel>("GET", `/channels/${id}`));
    session.set(id, lookup);
  }
  try {
    const { result, changed } = await lookup;
    if (session !== threadLookups || result.id !== id || !isThread(result) || result.guild_id !== guildId ||
      (parentId && result.parent_id !== parentId)) return;
    const parent = getChannel(result.parent_id);
    if (!parent || !isThreadParent(parent) || channelBarrier(parent, guildId) === "denied") return;
    if (!changed(result) && !getChannel(id)) emit("THREAD_CREATE", result);
    const current = getChannel(id);
    if (current && isThread(current) && current.guild_id === guildId && current.parent_id === parent.id) return current;
  } finally {
    if (session.get(id) === lookup) session.delete(id);
  }
}

export interface ArchivedThreadsOptions {
  sortBy?: "last_message_time" | "creation_time";
  sortOrder?: "asc" | "desc";
  tags?: string[];
  tagSetting?: "match_some" | "match_all";
  offset?: number;
}

function readableThread(id: string, parentId: string): Channel | undefined {
  const thread = getChannel(id);
  if (thread && isThread(thread) && thread.parent_id === parentId && canReadHistory(thread)) return thread;
}

async function threadPage(channelId: string, o: ArchivedThreadsOptions, name?: string): Promise<ThreadSearchResponse> {
  const offset = o.offset ?? 0;
  const parent = getChannel(channelId);
  const empty = { threads: [], has_more: false, next_offset: offset };
  if (!parent?.guild_id || !canReadHistory(parent)) return empty;
  const query = toQuery({
    name, archived: name == null ? true : undefined,
    sort_by: o.sortBy ?? "last_message_time",
    sort_order: o.sortOrder ?? "desc",
    limit: 25, offset,
    tag: o.tags?.length ? o.tags.join(",") : undefined,
    tag_setting: o.tagSetting,
  });
  const { result, changed, changedStarter } = await threadRequest(() =>
    api<ThreadPage>("GET", `/channels/${channelId}/threads/search`, undefined, query));
  if (!canReadHistory(parent)) return empty;
  const ids = new Set<string>();
  const members = new Map(result.members?.filter((m) => !m.user_id || m.user_id === getCurrentUserId()).map((m) => [m.id, m]));
  batch(() => {
    for (const thread of result.threads) {
      if (!isThread(thread) || thread.parent_id !== channelId || thread.guild_id !== parent.guild_id || ids.has(thread.id)) continue;
      ids.add(thread.id);
      if (changed(thread)) continue;
      const member = members.get(thread.id) ?? thread.member;
      emit("THREAD_CREATE", { ...thread, member });
    }
  });
  const threads: Channel[] = [];
  for (const id of ids) {
    const current = listedThread(id, channelId);
    if (current && (name != null || isArchivedThread(current))) threads.push(current);
  }
  if (result.first_messages != null) {
    const starterIds = new Set(threads.filter((thread) => !changedStarter(thread.id) && readableThread(thread.id, channelId)).map((thread) => thread.id));
    emit("LOAD_THREAD_STARTERS", {
      ids: [...starterIds],
      messages: result.first_messages.filter((message) => message.id === message.channel_id && starterIds.has(message.channel_id)),
    });
  }
  const next_offset = offset + result.threads.length;
  const more = result.has_more ?? next_offset < (result.total_results ?? 0);
  return { threads, next_offset, has_more: more && next_offset > offset };
}

export function loadArchivedThreads(channelId: string, o: ArchivedThreadsOptions = {}): Promise<ThreadSearchResponse> {
  return threadPage(channelId, o);
}

export function searchThreads(channelId: string, name: string, o: ArchivedThreadsOptions = {}): Promise<ThreadSearchResponse> {
  return threadPage(channelId, o, name);
}

export interface ForumPostData {
  first_message?: Message | null;
  most_recent_message?: Message | null;
  owner?: { user?: User } | null;
}

export async function loadForumPosts(channelId: string, threadIds: string[]): Promise<Record<string, ForumPostData>> {
  const ids = threadIds.filter((id) => readableThread(id, channelId));
  if (!ids.length) return {};
  const { result: res, changedStarter } = await threadRequest(() =>
    api<{ threads: Record<string, ForumPostData> }>("POST", `/channels/${channelId}/post-data`, { thread_ids: ids }));
  const threads: Record<string, ForumPostData> = {};
  const starters: Record<string, ForumPostData> = {};
  for (const id of ids) {
    const post = res.threads?.[id];
    if (!post || !readableThread(id, channelId)) continue;
    if (post.first_message && post.first_message.channel_id !== id) continue;
    if (post.most_recent_message && post.most_recent_message.channel_id !== id) continue;
    threads[id] = post;
    if (!changedStarter(id)) starters[id] = post;
  }
  emit("LOAD_FORUM_POSTS", { threads: starters });
  upsertUsers(Object.values(threads).flatMap((t) => [t.first_message?.author, t.most_recent_message?.author, t.owner?.user]));
  return threads;
}

export async function loadGameStarter(parentId: string, id: string, signal: AbortSignal) {
  const session = threadLookups;
  function eligible() {
    const parent = getChannel(parentId);
    const post = readableThread(id, parentId);
    const cm = getChannelMessages(id);
    return !signal.aborted && session === threadLookups && parent?.guild_id && gameForum(parent) &&
      post?.type === ChannelType.PUBLIC_THREAD && post.guild_id === parent.guild_id && cm.ready && !cm.cached &&
      cm.hasMoreBefore && cm.gameStarter === undefined && !getMessage(id, id);
  }
  if (!eligible()) return;
  const login = downtimeLogin();
  const { result, changedStarter } = await threadRequest(() => DiscordService.fetchMessages<Message[] & DiscordError>(id, { around: id, limit: 1 }));
  if (!eligible()) return;
  checkDowntimeDenial(login, result);
  if (result.status !== 200) throw new DiscordAPIError(result.status, result.body);
  const first = result.body[0];
  if (changedStarter(id) || first && (first.channel_id !== id || first.guild_id != null && first.guild_id !== getChannel(id)?.guild_id)) {
    throw new Error(t("wU1tN4"));
  }
  const starter = first?.id === id ? first : null;
  emit("LOAD_GAME_STARTER", { channelId: id, starter });
  if (starter) upsertUser(starter.author);
}

export async function joinThread(thread: Channel, location = "Context Menu"): Promise<void> {
  try { await api("POST", `/channels/${thread.id}/thread-members/@me`, undefined, { location: [location] }); }
  catch (error) { throw threadError(error, "join", isForumPost(thread, getChannel(thread.parent_id))); }
}

export async function leaveThread(thread: Channel, location = "Context Menu"): Promise<void> {
  await api("DELETE", `/channels/${thread.id}/thread-members/@me`, undefined, { location: [location] });
}

export async function removeThreadMember(threadId: string, userId: string, location = "Context Menu"): Promise<void> {
  if (!canRemoveThreadMember(threadId, userId)) throw new Error(t("RW4lJz"));
  await api("DELETE", `/channels/${threadId}/thread-members/${userId}`, undefined, { location: [location] });
}

type ThreadSettings = { muted: boolean; mute_config?: ThreadMember["mute_config"] } | { flags: number };
let pendingThreadSettings = new Map<string, Promise<void>>();
let pendingPostTags = new Map<string, Promise<void>>();
on(["READY", "LOGOUT"], () => {
  pendingThreadSettings = new Map();
  pendingPostTags = new Map();
});

export function updateThreadSettings(thread: Channel, patch: ThreadSettings): Promise<void> {
  const id = thread.id;
  const queue = pendingThreadSettings;
  function activeThread() {
    const current = getChannel(id);
    if (queue !== pendingThreadSettings || !current || !isThread(current) || current.guild_id !== thread.guild_id) {
      throw new DOMException("Thread no longer available", "AbortError");
    }
    return current;
  }
  async function save() {
    const current = activeThread();
    if (!hasJoinedThread(current)) {
      if (hasJoinedThread(thread) || isArchivedThread(current) || !("flags" in patch)) throw new Error(t("fEptJP"));
      await joinThread(current, "Change Notification Settings");
    }
    const before = activeThread().member;
    const response = await api<ThreadMember | null>("PATCH", `/channels/${id}/thread-members/@me/settings`, patch).catch((error: unknown) => {
      throw error instanceof DiscordAPIError && error.status === 429 ? new Error(t("T15lqn")) : error;
    });
    if (activeThread().member !== before) return;
    if (response != null) {
      if (response.id != null && response.id !== id) throw new Error("Received settings for a different thread.");
      emit("THREAD_MEMBER_UPDATE", { ...response, id });
    } else if (before) {
      const flags = "flags" in patch ? ((before.flags ?? 0) & ~14) | patch.flags : before.flags;
      emit("THREAD_MEMBER_UPDATE", { ...before, ...patch, flags, id });
    }
  }
  return queueWrite(queue, id, save);
}

async function patchThread(thread: Channel, patch: { archived?: boolean; locked?: boolean; flags?: number; applied_tags?: string[] }) {
  const { result, changed } = await threadRequest(() => api<Channel>("PATCH", `/channels/${thread.id}`, patch));
  const current = getChannel(thread.id);
  if (!current || channelBarrier(current, thread.guild_id ?? null)) throw new DOMException("Thread no longer available", "AbortError");
  if (changed(thread)) return current;
  emit("THREAD_UPDATE", result);
  return result;
}

export async function archiveThread(thread: Channel, archived = true) {
  try { return await patchThread(thread, { archived }); }
  catch (error) {
    if (archived) throw error;
    throw threadError(error, "reopen", isForumPost(thread, getChannel(thread.parent_id)));
  }
}

export function canLockThread(thread: Channel | undefined): boolean {
  return thread != null && isThread(thread) && !isModeratorReportChannel(thread) && !channelBarrier(thread, thread.guild_id ?? null) &&
    can(Permissions.MANAGE_THREADS, thread);
}

export async function setThreadLocked(thread: Channel, locked: boolean) {
  if (!canLockThread(getChannel(thread.id))) throw new Error(t("/YzI63"));
  const archived = isArchivedThread(thread);
  if (archived) {
    try { await patchThread(thread, locked ? { archived: false } : { archived: false, locked }); }
    catch (error) { throw threadError(error, "reopen", isForumPost(thread, getChannel(thread.parent_id))); }
  }
  return patchThread(thread, { locked, archived });
}

export async function reopenThread(channelId: string) {
  const thread = getChannel(channelId);
  if (thread && isThread(thread) && isArchivedThread(thread) &&
    (!thread.thread_metadata?.locked || can(Permissions.MANAGE_THREADS, thread))) await archiveThread(thread, false);
}

export function canPinPost(post: Channel | undefined): boolean {
  if (!post?.guild_id || !isThread(post)) return false;
  const parent = getChannel(post.parent_id);
  return !!parent && isForumLike(parent) && !channelBarrier(post, post.guild_id) && can(Permissions.MANAGE_THREADS, post);
}

let changingPostPins = new Set<string>();
on(["READY", "LOGOUT"], () => { changingPostPins = new Set(); });

async function writePostPin(post: Channel, pinned: boolean) {
  const pending = changingPostPins;
  const flags = pinned ? (post.flags ?? 0) | POST_PINNED : (post.flags ?? 0) & ~POST_PINNED;
  emit("THREAD_UPDATE", { ...post, flags });
  try {
    await patchThread(post, pinned && isArchivedThread(post) ? { flags, archived: false } : { flags });
  } catch (error) {
    const current = getChannel(post.id);
    if (pending === changingPostPins && current?.flags === flags) emit("THREAD_UPDATE", { ...current, flags: post.flags });
    throw error;
  }
}

export async function togglePostPin(post: Channel, confirmReplacement: () => Promise<boolean>) {
  const { guild_id: guildId, parent_id: parentId } = post;
  const pending = changingPostPins;
  if (!guildId || !parentId || pending.has(parentId) || !canPinPost(post)) return;
  const pinned = isPostPinned(post);
  const currentTarget = () => {
    const target = getChannel(post.id);
    if (pending === changingPostPins && target?.parent_id === parentId && target.guild_id === guildId &&
        isPostPinned(target) === pinned && canPinPost(target)) return target;
  };
  const existingPin = () => getActiveThreads(guildId, parentId).find(isPostPinned);
  const previous = pinned ? undefined : existingPin();
  if (previous && !await confirmReplacement()) return;

  let target = currentTarget();
  if (!target || pending.has(parentId)) return;
  pending.add(parentId);
  try {
    if (previous) {
      const current = existingPin();
      if (current?.id !== previous.id || !canPinPost(current)) return;
      await writePostPin(current, false);
      target = currentTarget();
    }
    if (target && (!previous || !existingPin())) await writePostPin(target, !pinned);
  } finally {
    pending.delete(parentId);
  }
}

export function postTagAccess(post: Channel | undefined, parent: Channel | undefined) {
  if (!post?.guild_id || !parent || post.parent_id !== parent.id || post.guild_id !== parent.guild_id ||
      !isForumPost(post, parent) || isModeratorReportChannel(post) || isModeratorReportChannel(parent) ||
      !parent.available_tags?.length || channelBarrier(post, post.guild_id) || !canInteractInThread(post)) return null;
  if (can(Permissions.MANAGE_THREADS, parent)) return "manage";
  return post.owner_id != null && post.owner_id === getCurrentUserId() ? "owner" : null;
}

export function setPostTag(post: Channel, tagId: string, selected: boolean): Promise<void> {
  const queue = pendingPostTags;
  const change = () => {
    const current = getChannel(post.id);
    const parent = getChannel(post.parent_id);
    const access = postTagAccess(current, parent);
    const tag = parent?.available_tags?.find((item) => item.id === tagId);
    if (queue !== pendingPostTags || !current || current.guild_id !== post.guild_id || !parent ||
        !access || !tag || (tag.moderated && access !== "manage")) throw new Error(t("/YzI63"));
    const tags = appliedPostTags(current, parent).map((item) => item.id);
    if (tags.includes(tagId) === selected || (selected && tags.length >= MAX_POST_TAGS)) return;
    return { current, tags: selected ? [...tags, tagId] : tags.filter((id) => id !== tagId) };
  };
  const save = async () => {
    let next = change();
    if (next && isArchivedThread(next.current)) {
      await archiveThread(next.current, false);
      next = change();
      if (next && isArchivedThread(next.current)) throw new Error(t("/YzI63"));
    }
    if (next) await patchThread(next.current, { applied_tags: next.tags });
  };
  return queueWrite(queue, post.id, save);
}

export interface NewForumPost {
  name: string;
  content: string;
  appliedTags: string[];
  party?: GamePostParty;
  sticker?: StickerItem;
  attachments?: UploadedAttachment[];
  autoArchiveDuration?: number;
}

const useForumSession = defineStore(() => ({ v: 0, deadlines: new Map<string, number>() }));
on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => useForumSession.setState({ deadlines: new Map() }));
on<Channel>(["CHANNEL_UPDATE", "CHANNEL_DELETE"], ({ id, rate_limit_per_user: rate }) => {
  const { deadlines } = useForumSession.getState();
  const previous = deadlines.get(id);
  if (!previous) return;
  const now = Date.now();
  if (previous <= now || !getChannel(id) || rate === 0) deadlines.delete(id);
  else if (rate && previous > now + rate * 1000 + 100) deadlines.set(id, now + rate * 1000 + 100);
  else return;
  touch(useForumSession);
});

function forumCooldown(channel: Channel) {
  const deadline = useForumSession.getState().deadlines.get(channel.id);
  return deadline && deadline > Date.now() && (channel.rate_limit_per_user ?? 0) > 0 &&
    !can(Permissions.BYPASS_SLOWMODE, channel) ? deadline : 0;
}

export function useForumPostCooldown(channel: Channel): number {
  const read = () => forumCooldown(getChannel(channel.id) ?? channel);
  useAccess(read);
  const deadline = useForumSession(read);
  useDeadline(deadline || Infinity);
  return deadline;
}

function startForumCooldown(channel: Channel, seconds = channel.rate_limit_per_user) {
  if (!seconds || seconds <= 0 || !Number.isFinite(seconds) || !channel.rate_limit_per_user || can(Permissions.BYPASS_SLOWMODE, channel)) return;
  useForumSession.getState().deadlines.set(channel.id, Date.now() + seconds * 1000 + 100);
  touch(useForumSession);
}

function forumParent(channel: Channel) {
  const current = getChannel(channel.id);
  const member = getMember(channel.guild_id, getCurrentUserId());
  if (!snowflake(channel.id) || !snowflake(channel.guild_id) || !current || current.guild_id !== channel.guild_id ||
      current.type !== channel.type || !isForumLike(current) || isModeratorReportChannel(current) ||
      gameForum(channel) !== gameForum(current) || gameForum(current) && current.game_id !== channel.game_id ||
      !useLurkingStore.getState().connected || !isJoinedGuild(current.guild_id) || !member || member.pending ||
      getRolePreview(current.guild_id) || channelBarrier(current, current.guild_id) || !canSendMessages(current)) {
    throw new Error(t("IYKTTc"));
  }
  return current;
}

function checkForumPost(channel: Channel, post: NewForumPost, content: string, fileCount?: number) {
  const parent = forumParent(channel);
  if (forumCooldown(parent)) throw new Error(t("Whhv4w"));
  if (gameForum(parent)) {
    if (post.content.length > GAME_DESCRIPTION_LIMIT) throw new Error(t("l8rYLt"));
    if (fileCount || post.sticker || post.attachments?.length || post.name !== gamePostTitle(post.content)) throw new Error(t("4P+Xgt"));
  } else if (post.party) throw new Error(t("I9hCsP"));
  if (!post.name.trim()) throw new Error(t("71wuR0"));
  if (post.name.length > 100) throw new Error(t("ONSqYd", { min: 1, max: 100 }));
  if (content.length > messageLengthLimit(getCurrentUser()?.premium_type)) throw new Error(t("l8rYLt"));
  if (post.autoArchiveDuration != null && !THREAD_ARCHIVE_OPTIONS.some(({ minutes }) => minutes === post.autoArchiveDuration)) {
    throw new Error(t("4P+Xgt"));
  }
  const tagError = forumTagError(parent, post.appliedTags, can(Permissions.MANAGE_THREADS, parent));
  if (tagError) throw new Error(t(tagError));
  if (post.sticker !== undefined && !canSendSticker(parent.id, post.sticker)) throw new Error(t("byrr7l"));
  const count = fileCount ?? post.attachments?.length ?? 0;
  if (!Number.isInteger(count) || count < 0 || count > MAX_FILES) throw new Error(t("p4fn9m", { limit: MAX_FILES }));
  if (count && !can(Permissions.ATTACH_FILES, parent)) throw new Error(t("SgmSo9"));
  if (fileCount == null && post.attachments !== undefined && !validForumAttachments(parent, post.attachments)) throw new Error(t("AUIsQU"));
  if (!content && !count && !post.sticker) throw new Error(t("w/BT3G"));
}

export function assertForumPost(channel: Channel, post: NewForumPost, fileCount?: number): void {
  checkForumPost(channel, post, messageContent(post.content.trim()).content, fileCount);
}

export async function createForumPost(channel: Channel, post: NewForumPost, active?: () => boolean): Promise<Channel> {
  const account = getCurrentUserId();
  const session = channelCreationLifetime(), signal = codedLinkSession();
  const current = () => !signal.aborted && session();
  const { content, flags } = messageContent(post.content.trim());
  const draft = { ...post };
  const body = {
    name: draft.name.trim(),
    auto_archive_duration: draft.autoArchiveDuration ?? getChannel(channel.id)?.default_auto_archive_duration ?? 4320,
    applied_tags: draft.appliedTags,
    message: {
      content,
      ...(draft.sticker && { sticker_ids: [draft.sticker.id] }),
      ...(flags && { flags }),
      ...(draft.attachments?.length && { attachments: draft.attachments }),
    },
  };
  const beforeWrite = () => {
    if (!current() || active?.() === false) throw new DOMException(t("IYKTTc"), "AbortError");
    checkForumPost(channel, draft, content);
  };
  const send = (party?: GamePostParty) => requestInSession<Channel>(
    "POST", `/channels/${channel.id}/threads`, body, { use_nested_fields: ["true"] },
    party ? { gameInvite: party.invite } : undefined, signal, () => {
      beforeWrite();
      if (party && !reviewedParty(channel, party)) throw new Error(t("I9hCsP"));
    },
  );
  const { result, changed } = await threadRequest(async () => {
    try { return await send(draft.party); }
    catch (error) {
      if (!draft.party || !(error instanceof DiscordAPIError) || error.code !== 10020) throw error;
      return send();
    }
  }).catch((error: unknown) => {
    if (error instanceof DiscordAPIError && error.code === 20016 && current() && error.body.retry_after != null) {
      const parent = getChannel(channel.id);
      if (parent && parent.guild_id === channel.guild_id && parent.type === channel.type) startForumCooldown(parent, error.body.retry_after);
    }
    throw threadError(error, "create", true);
  });
  if (!current()) throw new DOMException(t("IYKTTc"), "AbortError");
  const parent = forumParent(channel), created = result.body;
  const matches = (post: Channel) => post.type === ChannelType.PUBLIC_THREAD && post.guild_id === parent.guild_id &&
    post.parent_id === parent.id && post.owner_id === account;
  if ((result.status !== 200 && result.status !== 201) || !snowflake(created?.id) || created.id === parent.id ||
      created.id === parent.guild_id || !matches(created)) throw new Error(t("fEptJP"));
  const existing = getChannel(created.id);
  if (existing ? !matches(existing) : changed(created)) throw new Error(t("fEptJP"));
  startForumCooldown(parent);
  if (!existing) emit("THREAD_CREATE", created);
  return existing ?? created;
}

export async function createGuildChannel(guildId: string, name: string, type: NewChannelType, parentId: string | null = null,
  isPrivate = false, application?: ChannelAppSelection, options: ChannelCreationOptions = {}): Promise<Channel> {
  const { body, assertWritable, active } = prepareChannelCreation(guildId, name, type, parentId, isPrivate, options);
  const assertCurrent = () => {
    if (!active()) throw new DOMException(t("RW4lJz"), "AbortError");
  };
  let created: Channel;
  if (type === ChannelType.GUILD_APP) {
    const target = { guildId, channelId: parentId, editing: false };
    if (options.clone) {
      const appId = options.clone.application_id;
      if (!appId || application) throw new Error(t("QwTRlN"));
      application = (await loadChannelApps(target, active)).select(appId);
    }
    if (!application) throw new Error(t("QwTRlN"));
    created = await writeAppChannel(application, target, body, assertWritable);
  } else {
    if (application) throw new Error(t("QwTRlN"));
    const path = `/guilds/${guildId}/channels`;
    const payload = options.gameId ? { ...body, game_id: options.gameId, available_tags: [{ name: "No Mic" }] } : body;
    const result = await requestInSession<Channel>("POST", path, payload, undefined, undefined, undefined, assertWritable);
    if (result.status !== 201) throw new Error(t("fEptJP"));
    created = result.body;
  }
  assertCurrent();
  if (!snowflake(created?.id) || created.guild_id !== guildId || created.type !== type || (created.parent_id ?? null) !== parentId ||
    created.id === options.clone?.id || created.id === parentId) throw new Error(t("fEptJP"));
  const existing = getChannel(created.id);
  if (existing && (existing.guild_id !== guildId || existing.type !== type || (existing.parent_id ?? null) !== parentId)) throw new Error(t("fEptJP"));
  if (!existing) emit("CHANNEL_CREATE", created);
  if (isOptInEnabled(guildId)) {
    void updateChannelOverrideSettings(guildId, created.id, flags => {
      assertCurrent();
      return { flags: flags | ChannelFlags.OPT_IN_ENABLED };
    }).catch(() => undefined);
  }
  return created;
}

export const requestForumUnreads = (guildId: string, channelId: string, threads: { threadId: string; ackMessageId: string | null }[]) =>
  DiscordService.gatewaySend(28, { guild_id: guildId, channel_id: channelId, threads: threads.slice(0, 180).map((t) => ({ thread_id: t.threadId, ack_message_id: t.ackMessageId })) });
