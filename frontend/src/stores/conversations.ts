import { useLayoutEffect } from "react";
import { ChannelType, type Message } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { DiscordAPIError } from "./actions/messages";
import { privatePanelSession } from "./actions/privatePanelSession";
import { getChannel, useChannelStore } from "./channel";
import { canReadHistory, restrictedSpace, subscribeAgreements, useAccess } from "./channelAccess";
import { mergePage, viewport, type Entry, type Page, type Window } from "./conversations/paging";
import { changedMessage, cleanMessage, conversation, hydrateMessages, matchesSource, visibleMessages,
  type Change, type Changes, type MessageCache } from "./conversations/records";
import { defineStore, getOrCreate, touch } from "./core";
import { on } from "./dispatcher";
import { getGuildExperimentBucket, getUserExperimentBucket, useExperimentStore } from "./experiments";
import { getGuild, isJoinedGuild, useGuildStore } from "./guild";
import { useLurkingStore } from "./lurking";
import { getMember, useMemberStore } from "./member";
import { onReactionChange } from "./message";
import type { Patch } from "./pageEdits";
import { useReadStateStore } from "./readState";
import { isBlockedOrIgnored, useRelationshipStore } from "./relationship";
import { currentUserInRestrictedHours, useRestrictedHours } from "./restrictedHours";
import { getRolePreview, useRolePreviewStore } from "./rolePreview";
import { getCurrentUser, useUserStore } from "./user";

export interface ChannelConversation {
  id: string;
  channelId: string;
  guildId: string;
  title: string;
  briefSummary: string;
  keyPoints: readonly string[];
  startId: string;
  endId: string;
  messageIds: readonly string[];
  userIds: readonly string[];
  count: number;
  messages?: readonly Message[];
  full?: boolean;
  loading?: boolean;
  failed?: boolean;
}

const utility = murmurhash3("2026-03-conversation-highlighting-utility");
const staff = murmurhash3("2026-04-topical-navigation-staff-control");
const topical = murmurhash3("2026-06-topical-navigation-guild");
const SUMMARIES_DISABLED = 1 << 11;
type Access = "highlights" | "topics";

function access(channelId: string): Access | undefined {
  const channel = getChannel(channelId);
  if (!snowflake(channelId) || !channel || (channel.type !== ChannelType.GUILD_TEXT && channel.type !== ChannelType.GUILD_ANNOUNCEMENT) ||
    !snowflake(channel.guild_id) || ((channel.flags ?? 0) & SUMMARIES_DISABLED) || restrictedSpace(channel)) return;
  const guild = getGuild(channel.guild_id);
  if (!guild || !Array.isArray(guild.features) || !guild.features.includes("CONVERSATIONS_EXTRACTION_PROCESSING") ||
    !isJoinedGuild(guild.id) || guild.rules_channel_id === channelId || getRolePreview(guild.id)) return;
  const highlights = getUserExperimentBucket(utility) === 2;
  if (!highlights && (guild.features.includes("SUMMARIES_ENABLED_GA") || getUserExperimentBucket(staff) !== 1 ||
    getGuildExperimentBucket(guild.id, topical) !== 1)) return;
  const user = getCurrentUser(), member = getMember(guild.id, user?.id);
  if (!user || !member || member.pending || !useUserStore.getState().authSession || !useLurkingStore.getState().connected ||
    useRestrictedHours.getState().active || user.restricted_schedule && currentUserInRestrictedHours() || !canReadHistory(channel)) return;
  return highlights ? "highlights" : "topics";
}

export function useConversationAccess(channelId: string): Access | undefined {
  const select = () => access(channelId);
  useExperimentStore(select);
  useLurkingStore(select);
  useRestrictedHours(select);
  return useAccess(select);
}

interface Snapshot {
  rows: readonly ChannelConversation[];
  selected?: ChannelConversation;
}
interface Feed extends Window, MessageCache {
  subscribers: number;
  view: Snapshot;
  pending: Map<string, Changes>;
  missing: Set<string>;
  denied?: boolean;
  backoff?: number;
  timer?: ReturnType<typeof setTimeout>;
  choice?: object;
  detail?: { id: string; promise: Promise<ChannelConversation | undefined> };
}

const idle: Snapshot = { rows: [] };
const useCache = defineStore(() => ({ v: 0, feeds: new Map<string, Feed>(), scope: {} }));
const state = useCache.getState;
const path = (feed: Feed) => `/channels/${feed.channelId}/conversations`;

function currentFeed(channelId: string) {
  const feed = state().feeds.get(channelId);
  if (feed?.subscribers && !feed.denied && getChannel(channelId)?.guild_id === feed.guildId && access(channelId)) return feed;
}

function clearBackoff(feed: Feed) {
  clearTimeout(feed.timer);
  feed.timer = feed.backoff = undefined;
}

function discard(feed: Feed) {
  clearBackoff(feed);
  feed.pending.clear();
  feed.messages.clear();
  feed.deleted.clear();
  feed.missing.clear();
  feed.choice = feed.detail = feed.selected = undefined;
  feed.rows = [];
  feed.view = idle;
}

function recheck(reset = false) {
  let dropped = false;
  for (const [id, feed] of state().feeds) {
    if (!reset && getChannel(id)?.guild_id === feed.guildId && access(id)) continue;
    discard(feed);
    state().feeds.delete(id);
    dropped = true;
  }
  if (dropped) useCache.setState({ scope: {} });
}

for (const store of [useChannelStore, useGuildStore, useMemberStore, useExperimentStore, useRolePreviewStore, useRestrictedHours]) {
  store.subscribe(() => recheck());
}
subscribeAgreements(() => recheck());
useUserStore.subscribe((s, prev) => recheck(s.currentUserId !== prev.currentUserId || s.authSession !== prev.authSession ||
  s.authenticatorRevision !== prev.authenticatorRevision));
useLurkingStore.subscribe((s, prev) => recheck(s.generation !== prev.generation || s.sessionId !== prev.sessionId));

export function useChannelConversations(channelId: string, enabled: boolean) {
  const mode = useConversationAccess(channelId);
  const show = !!mode && enabled;
  const scope = useCache((s) => s.scope);
  const view = useCache((s) => show ? s.feeds.get(channelId)?.view ?? idle : idle);
  useLayoutEffect(() => {
    if (!show || scope !== state().scope) return;
    const guildId = getChannel(channelId)?.guild_id;
    if (!guildId || !access(channelId)) return;
    const { feeds } = state();
    const feed = getOrCreate(feeds, channelId, (): Feed => ({ channelId, guildId, subscribers: 0, rows: [], view: idle,
      pending: new Map(), messages: new Map(), deleted: new Set(), missing: new Set() }));
    feed.subscribers++;
    return () => {
      if (--feed.subscribers === 0) queueMicrotask(() => {
        if (feed.subscribers || feeds.get(channelId) !== feed) return;
        discard(feed);
        feeds.delete(channelId);
      });
    };
  }, [channelId, scope, show]);
  return { scope, mode, ...view };
}

export function useMessageConversation(channelId: string, messageId: string): string | undefined {
  const highlights = useConversationAccess(channelId) === "highlights";
  return useCache((s) => highlights ? s.feeds.get(channelId)?.view.rows.find((row) => row.messageIds.includes(messageId))?.id : undefined);
}

function find(feed: Feed, id: string) {
  return feed.selected?.row.id === id ? feed.selected : feed.rows.find((entry) => entry.row.id === id);
}

function project(feed: Feed, entry: Entry) {
  if (entry.view) return entry.view;
  const { row, hydrated } = entry;
  const userIds = row.userIds.some(isBlockedOrIgnored) ? row.userIds.filter((id) => !isBlockedOrIgnored(id)) : row.userIds;
  const messageIds = feed.deleted.size ? row.messageIds.filter((id) => !feed.deleted.has(id)) : row.messageIds;
  entry.view = { ...row, userIds, messageIds, messages: hydrated && visibleMessages(feed, hydrated),
    full: entry.full, loading: !!entry.loading, failed: !!entry.failed };
  return entry.view;
}

function publish(feed: Feed) {
  feed.view = { rows: feed.rows.map((entry) => project(feed, entry)), selected: feed.selected && project(feed, feed.selected) };
  touch(useCache);
}

function* retained(feed: Feed) {
  yield* feed.rows;
  if (feed.selected && !feed.rows.includes(feed.selected)) yield feed.selected;
}

function prune(feed: Feed) {
  for (const key of feed.pending.keys()) if (key.startsWith("messages:") && !find(feed, key.slice(9))) feed.pending.delete(key);
  if (!feed.messages.size) return;
  const keep = new Set<string>();
  for (const entry of retained(feed)) {
    if (!entry.hydrated) continue;
    for (const id of entry.hydrated) {
      keep.add(id);
      const target = feed.messages.get(id)?.message_reference?.message_id;
      if (target) keep.add(target);
    }
  }
  for (const id of feed.messages.keys()) if (!keep.has(id)) feed.messages.delete(id);
}

function invalidateMessages(feed: Feed, ids: ReadonlySet<string>) {
  for (const entry of retained(feed)) {
    if (entry.row.messageIds.some((id) => ids.has(id)) || entry.hydrated?.some((id) => {
      const target = feed.messages.get(id)?.message_reference?.message_id;
      return target && ids.has(target);
    })) entry.view = undefined;
  }
}

useRelationshipStore.subscribe(() => {
  for (const feed of state().feeds.values()) {
    for (const entry of retained(feed)) entry.view = undefined;
    publish(feed);
  }
});

function removeMessages(channelId: string, ids: string[]) {
  const feed = state().feeds.get(channelId);
  if (!feed) return;
  for (const id of ids) {
    feed.deleted.add(id);
    feed.messages.delete(id);
  }
  invalidateMessages(feed, new Set(ids));
  prune(feed);
  publish(feed);
}

function changeMessage(channelId: string, id: string, change: Change) {
  const feed = state().feeds.get(channelId);
  if (!feed || feed.deleted.has(id) || typeof change !== "function" && !matchesSource(feed, change)) return;
  for (const changes of feed.pending.values()) getOrCreate(changes, id, () => []).push(change);
  const previous = feed.messages.get(id);
  if (!previous) return;
  const next = cleanMessage(feed, changedMessage(previous, change));
  if (!next) return removeMessages(channelId, [id]);
  if (previous === next) return;
  feed.messages.set(id, next);
  invalidateMessages(feed, new Set([id]));
  publish(feed);
}

on<Patch>("MESSAGE_UPDATE", (patch) => changeMessage(patch.channel_id, patch.id, patch));
onReactionChange(changeMessage);
on<{ channel_id: string; id: string }>("MESSAGE_DELETE", (d) => removeMessages(d.channel_id, [d.id]));
on<{ channel_id: string; ids: string[] }>("MESSAGE_DELETE_BULK", (d) => removeMessages(d.channel_id, d.ids));
on<{ channelId: string; around?: string }>("LOAD_MESSAGES_SUCCESS", ({ channelId, around }) => {
  const feed = state().feeds.get(channelId);
  if (feed && around) feed.oldest = feed.newest = feed.top = undefined;
});

function begin(feed: Feed, key: string) {
  const changes: Changes = new Map();
  feed.pending.set(key, changes);
  const current = () => feed.pending.get(key) === changes && currentFeed(feed.channelId) === feed;
  const finish = () => { if (feed.pending.get(key) === changes) feed.pending.delete(key); };
  return { current, changes, finish };
}

function denied(feed: Feed, error: unknown, id?: string) {
  if (!(error instanceof DiscordAPIError)) return false;
  if (error.status === 401 || error.status === 403) {
    discard(feed);
    feed.denied = true;
  } else if (error.status === 404 && id) {
    feed.missing.add(id);
    feed.pending.delete(`messages:${id}`);
    feed.rows = feed.rows.filter((entry) => entry.row.id !== id);
    if (feed.selected?.row.id === id) feed.selected = undefined;
    prune(feed);
  } else return false;
  publish(feed);
  return true;
}

function record(feed: Feed, raw: unknown, changes: Changes) {
  const row = conversation(feed, raw);
  if (!row || feed.missing.has(row.id)) return;
  const entry: Entry = find(feed, row.id) ?? { row };
  if (entry.hydrated && (row.messageIds.length !== entry.row.messageIds.length ||
    row.messageIds.some((id, i) => entry.row.messageIds[i] !== id))) {
    const members = new Set(row.messageIds);
    entry.hydrated = entry.hydrated.filter((id) => members.has(id));
    entry.full = false;
  }
  entry.row = row;
  entry.view = undefined;
  const { messages } = raw as { messages?: Message[] };
  if (Array.isArray(messages) && !entry.full && !entry.hydrated) {
    const result = hydrateMessages(feed, row, messages, undefined, false, changes);
    entry.hydrated = result.ids;
    invalidateMessages(feed, result.updated);
  }
  return entry;
}

async function fetchPage(feed: Feed, page: Page) {
  const key = `page:${page.direction}:${page.anchor ?? ""}:${!!page.jump}`;
  if (feed.pending.has(key)) return;
  if (page.jump) for (const other of feed.pending.keys()) if (other.startsWith("page:")) feed.pending.delete(other);
  const read = begin(feed, key);
  const query: Record<string, string[]> = { limit: ["25"] };
  if (page.anchor) query[page.direction] = [page.anchor];
  try {
    const body = await privatePanelSession(read.current).request<{ channel_id?: string; guild_id?: string; conversations: unknown[] }>(
      "GET", path(feed), undefined, query);
    if (!read.current()) return;
    if (!Array.isArray(body?.conversations) || !matchesSource(feed, body)) throw new Error("Invalid conversations page");
    const incoming: Entry[] = [];
    for (const raw of body.conversations) {
      const entry = record(feed, raw, read.changes);
      if (entry) incoming.push(entry);
    }
    clearBackoff(feed);
    mergePage(feed, page, incoming);
    prune(feed);
    if (feed.selected && !feed.selected.full && !feed.selected.loading && !feed.selected.failed) {
      void hydrate(feed, feed.selected, "full");
    } else publish(feed);
  } catch (error) {
    if (!read.current() || denied(feed, error)) return;
    clearTimeout(feed.timer);
    feed.backoff = Math.min(180_000, (feed.backoff ?? 2000) * (1 + 2 * Math.random()));
    const retry = error instanceof DiscordAPIError && error.status === 429 ? Number(error.body.retry_after) || 0 : 0;
    feed.timer = setTimeout(() => {
      feed.timer = undefined;
      if (currentFeed(feed.channelId) === feed) fetchViewport(feed, true);
    }, Math.max(feed.backoff, retry * 1000));
  } finally { read.finish(); }
}

function fetchViewport(feed: Feed, changed: boolean) {
  const last = useReadStateStore.getState().states.get(feed.channelId)?.lastMessageId ?? getChannel(feed.channelId)?.last_message_id;
  const page = viewport(feed, changed, last);
  if (page) void fetchPage(feed, page);
}

export function updateConversationViewport(channelId: string, topId: string | null): void {
  const feed = currentFeed(channelId);
  if (!feed || topId !== null && !snowflake(topId)) return;
  const changed = feed.top !== topId;
  feed.top = topId;
  if (!feed.timer) fetchViewport(feed, changed);
}

async function hydrate(feed: Feed, entry: Entry, mode: "preview" | "full") {
  const full = mode === "full";
  if (entry.full || entry.loading === "full" || !full && (entry.loading || entry.hydrated)) return;
  const { id } = entry.row;
  const read = begin(feed, `messages:${id}`);
  entry.loading = mode;
  entry.failed = entry.view = undefined;
  publish(feed);
  try {
    const query: Record<string, string[]> = full ? { include_message_references: ["true"], include_reactions: ["true"] } : { limit: ["4"] };
    const body = await privatePanelSession(read.current).request<{
      channel_id?: string; guild_id?: string; conversation_id?: string; messages: Message[]; reference_messages?: Message[];
    }>("GET", `${path(feed)}/${id}/messages`, undefined, query);
    if (!read.current()) return;
    if (!Array.isArray(body?.messages) || !matchesSource(feed, body) || body.conversation_id != null && body.conversation_id !== id ||
      body.reference_messages != null && !Array.isArray(body.reference_messages)) throw new Error("Invalid conversation messages");
    const result = hydrateMessages(feed, entry.row, body.messages, body.reference_messages, full, read.changes);
    entry.hydrated = result.ids;
    entry.full = full;
    invalidateMessages(feed, result.updated);
    prune(feed);
  } catch (error) {
    if (!read.current() || denied(feed, error, id)) return;
    entry.failed = mode;
  } finally {
    if (read.current()) {
      entry.loading = entry.view = undefined;
      publish(feed);
    }
    read.finish();
  }
}

export function previewConversation(channelId: string, id: string): void {
  const feed = currentFeed(channelId);
  const entry = feed && find(feed, id);
  if (feed && entry && !entry.failed) void hydrate(feed, entry, "preview");
}

export function retryConversation(channelId: string, id: string): void {
  const feed = currentFeed(channelId);
  const entry = feed && find(feed, id);
  if (feed && entry?.failed) void hydrate(feed, entry, entry.failed);
}

async function readDetail(feed: Feed, id: string) {
  const read = begin(feed, "detail");
  try {
    const body = await privatePanelSession(read.current).request<unknown>("GET", `${path(feed)}/${id}`);
    if (!read.current()) return;
    const row = conversation(feed, body);
    if (row?.id === id && !feed.missing.has(id)) return row;
  } catch (error) {
    if (read.current()) denied(feed, error, id);
  } finally { read.finish(); }
}

export async function selectConversation(channelId: string, id: string, messageId?: string): Promise<ChannelConversation | undefined> {
  const feed = currentFeed(channelId);
  if (!feed || !snowflake(id) || feed.missing.has(id) || messageId !== undefined && !snowflake(messageId)) return;
  const choice = feed.choice = {};
  let entry = find(feed, id);
  if (!entry && messageId) {
    if (feed.detail?.id !== id) feed.detail = { id, promise: readDetail(feed, id) };
    const row = await feed.detail.promise;
    if (feed.choice !== choice || currentFeed(channelId) !== feed) return;
    if (row) entry = find(feed, id) ?? { row };
  }
  feed.detail = undefined;
  feed.pending.delete("detail");
  if (!entry || messageId && (entry.row.count <= 1 || feed.deleted.has(messageId) || !entry.row.messageIds.includes(messageId))) return;
  feed.selected = entry;
  prune(feed);
  if (entry.full || entry.loading === "full") publish(feed);
  else void hydrate(feed, entry, "full");
  return project(feed, entry);
}

export function clearConversation(channelId: string): void {
  const feed = state().feeds.get(channelId);
  if (!feed) return;
  feed.choice = feed.detail = feed.selected = undefined;
  feed.pending.delete("detail");
  prune(feed);
  publish(feed);
}
