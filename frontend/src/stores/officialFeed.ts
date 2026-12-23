import { useCallback, useEffect } from "react";
import type { Message } from "@/discord/types";
import { compareIds, snowflake } from "@/utils/snowflake";
import { hasFlag, isHistoryMessage, isSystemMessage, MessageFlags } from "@/views/chat/constants";
import { api } from "./actions/messages";
import { getChannel, isPrivateChannel } from "./channel";
import { canReadHistory, canViewGuildContent, useAccess } from "./channelAccess";
import { afterBatch, defineStore, getOrCreate, touch } from "./core";
import { on } from "./dispatcher";
import { getMessage, onReactionChange } from "./message";
import { getOfficialGuild, useOfficialGuild } from "./officialMessages";
import type { Patch } from "./pageEdits";

interface Snapshot {
  messages: readonly Message[];
  loading: boolean;
  hasMore: boolean;
  error: boolean;
}
interface Page { messages: Message[]; has_more: boolean }
type Change = Patch | ((message: Message) => Message) | null;
interface Pending {
  controller: AbortController;
  changes: Map<string, { channelId: string; change: Change }[]>;
  removedChannels: Set<string>;
}
interface Feed {
  rows: Map<string, Message>;
  snapshot: Snapshot;
  before?: string;
  pending?: Pending;
}

const initial: Snapshot = { messages: [], loading: true, hasMore: false, error: false };
const useFeeds = defineStore(() => ({ v: 0, feeds: new Map<string, Feed>() }));
const feeds = () => useFeeds.getState().feeds;

function available(guildId: string) {
  return !!getOfficialGuild(guildId) && canViewGuildContent(guildId);
}

function readable(guildId: string, channelId: string) {
  const channel = getChannel(channelId);
  return channel?.guild_id === guildId && !isPrivateChannel(channel) && canReadHistory(channel);
}

function official(guildId: string, message: Patch): message is Message {
  return hasFlag(message.flags, MessageFlags.IS_GUILD_OFFICIAL) && isHistoryMessage(message) && !message.optimistic &&
    (message.guild_id == null || message.guild_id === guildId) && snowflake(message.id) && !!message.author?.id &&
    message.type != null && !isSystemMessage(message.type) && typeof message.content === "string" &&
    !!message.timestamp && Number.isFinite(Date.parse(message.timestamp)) && readable(guildId, message.channel_id);
}

function ordered(feed: Feed) {
  return [...feed.rows.values()].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || compareIds(b.id, a.id));
}

function publish(feed: Feed, patch: Partial<Snapshot>) {
  feed.snapshot = { ...feed.snapshot, ...patch };
  touch(useFeeds);
}

function discard(guildId: string, feed: Feed) {
  feeds().delete(guildId);
  feed.pending?.controller.abort();
  touch(useFeeds);
}

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  for (const [guildId, feed] of feeds()) discard(guildId, feed);
});

on<{ id: string }>("GUILD_DELETE", ({ id }) => {
  const feed = feeds().get(id);
  if (feed) discard(id, feed);
});

function reconcile() {
  for (const [guildId, feed] of feeds()) {
    if (!available(guildId)) {
      discard(guildId, feed);
      continue;
    }
    const size = feed.rows.size;
    for (const [id, message] of feed.rows) if (!readable(guildId, message.channel_id)) feed.rows.delete(id);
    if (size !== feed.rows.size) publish(feed, { messages: feed.snapshot.messages.filter((m) => feed.rows.has(m.id)) });
  }
}

on(["READY_SUPPLEMENTAL", "USER_UPDATE", "GUILD_CREATE", "GUILD_UPDATE", "GUILD_ROLE_CREATE",
  "GUILD_ROLE_UPDATE", "GUILD_ROLE_DELETE", "GUILD_MEMBER_REMOVE", "CURRENT_MEMBER_CHANGE", "CHANNEL_CREATE",
  "CHANNEL_UPDATE", "CHANNEL_DELETE", "THREAD_CREATE", "THREAD_UPDATE", "THREAD_DELETE", "THREAD_MEMBER_UPDATE",
  "THREAD_MEMBERS_UPDATE", "THREAD_LIST_SYNC", "CHANNEL_SPOILER_AGREE_CLEAR"], () => afterBatch(reconcile));
on<{ id: string }>(["CHANNEL_DELETE", "THREAD_DELETE"], ({ id }) => {
  for (const feed of feeds().values()) feed.pending?.removedChannels.add(id);
});

function apply(message: Message, change: Change) {
  if (!change) return null;
  return typeof change === "function" ? change(message) : { ...message, ...change };
}

function changeRow(channelId: string, id: string, change: Change) {
  if (!feeds().size) return;
  const guildId = getChannel(channelId)?.guild_id;
  if (!guildId) return;
  const feed = feeds().get(guildId);
  if (!feed || (change && typeof change !== "function" && change.guild_id != null && change.guild_id !== guildId)) return;
  const previous = feed.rows.get(id);
  if (previous && previous.channel_id !== channelId) return;
  if (feed.pending) getOrCreate(feed.pending.changes, id, () => []).push({ channelId, change });
  let next: Patch | null;
  if (previous) next = apply(previous, change);
  else {
    if (!change || typeof change === "function" || !hasFlag(change.flags, MessageFlags.IS_GUILD_OFFICIAL)) return;
    next = getMessage(channelId, id) ?? change;
  }
  if (next === previous) return;
  const { messages } = feed.snapshot;
  if (next && official(guildId, next)) {
    feed.rows.set(id, next);
    const edited = previous && previous.timestamp === next.timestamp;
    publish(feed, { messages: edited ? messages.with(messages.indexOf(previous), next) : ordered(feed) });
  } else if (previous) {
    feed.rows.delete(id);
    publish(feed, { messages: messages.toSpliced(messages.indexOf(previous), 1) });
  }
}

on<Message>("MESSAGE_CREATE", (message) => {
  if (hasFlag(message.flags, MessageFlags.IS_GUILD_OFFICIAL)) changeRow(message.channel_id, message.id, message);
});
on<Patch>("MESSAGE_UPDATE", (patch) => changeRow(patch.channel_id, patch.id, patch));
on<{ channel_id: string; id: string }>("MESSAGE_DELETE", ({ channel_id, id }) => changeRow(channel_id, id, null));
on<{ channel_id: string; ids: string[] }>("MESSAGE_DELETE_BULK", ({ channel_id, ids }) => {
  for (const id of ids) changeRow(channel_id, id, null);
});
onReactionChange(changeRow);

function merge(guildId: string, feed: Feed, page: Page, pending: Pending) {
  const size = feed.rows.size;
  let oldest: string | undefined;
  for (const message of page.messages) {
    if (!snowflake(message.id)) continue;
    if (!oldest || compareIds(message.id, oldest) < 0) oldest = message.id;
    if (feed.rows.has(message.id) || pending.removedChannels.has(message.channel_id) ||
      (message.guild_id != null && message.guild_id !== guildId) || !isHistoryMessage(message)) continue;
    let next: Message | null = message;
    const changes = pending.changes.get(message.id);
    if (changes) for (const { channelId, change } of changes) {
      if (next && channelId === message.channel_id) next = apply(next, change);
    }
    if (next && official(guildId, next)) feed.rows.set(next.id, next);
  }
  const advanced = oldest != null && (!feed.before || compareIds(oldest, feed.before) < 0);
  if (advanced) feed.before = oldest;
  publish(feed, { messages: size === feed.rows.size ? feed.snapshot.messages : ordered(feed),
    loading: false, hasMore: advanced && page.has_more });
}

export function getOfficialFeedMessage(guildId: string, messageId: string): Message | undefined {
  const message = feeds().get(guildId)?.rows.get(messageId);
  if (message && available(guildId) && readable(guildId, message.channel_id)) return message;
}

export function getOfficialFeed(guildId: string) {
  return feeds().get(guildId)?.snapshot;
}

export async function loadOfficialFeed(guildId: string, action: "initial" | "more" | "retry" = "initial") {
  if (!available(guildId)) return;
  let feed = feeds().get(guildId);
  if (action === "initial") {
    if (feed) return;
    feed = { rows: new Map(), snapshot: initial };
    feeds().set(guildId, feed);
  } else if (!feed || feed.pending || (action === "retry" ? !feed.snapshot.error : feed.snapshot.error || !feed.snapshot.hasMore)) return;
  const pending: Pending = { controller: new AbortController(), changes: new Map(), removedChannels: new Set() };
  feed.pending = pending;
  publish(feed, { loading: true, error: false });
  const query = feed.before ? { before: [feed.before] } : undefined;
  let page: Page;
  try {
    page = await api<Page>("GET", `/guilds/${guildId}/messages/official`, undefined, query, undefined, pending.controller.signal);
  } catch {
    if (!pending.controller.signal.aborted) {
      feed.pending = undefined;
      publish(feed, { loading: false, error: true });
    }
    return;
  }
  if (pending.controller.signal.aborted) return;
  feed.pending = undefined;
  if (!available(guildId)) discard(guildId, feed);
  else merge(guildId, feed, page, pending);
}

export function useOfficialFeed(guildId: string) {
  const guild = useOfficialGuild(guildId);
  const allowed = useAccess(() => canViewGuildContent(guildId)) && !!guild;
  const snapshot = useFeeds(() => getOfficialFeed(guildId));
  const start = allowed && !snapshot;
  useEffect(() => { if (start) void loadOfficialFeed(guildId); }, [guildId, start]);
  const loadMore = useCallback(() => void loadOfficialFeed(guildId, "more"), [guildId]);
  const retry = useCallback(() => void loadOfficialFeed(guildId, "retry"), [guildId]);
  return { ...(allowed && snapshot ? snapshot : initial), loadMore, retry };
}
