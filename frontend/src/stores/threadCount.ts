import type { Channel, Message } from "@/discord/types";
import { compareIds } from "@/utils/snowflake";
import { isHistoryMessage, MessageType } from "@/views/chat/constants";
import { getChannel, getForumParent, isThread, useChannelStore } from "./channel";
import { defineStore, touch, type Versioned } from "./core";
import { on } from "./dispatcher";
import { getCurrentUserId } from "./user";
import type { ClientMessage } from "./message";

const MAX_COUNT = 100000;
const CREATE_WINDOW = 128;

interface ThreadCount {
  guildId: string | undefined;
  parentId: string | null | undefined;
  count: number;
  throughId: string | null;
  creates: Set<string>;
  deleted: Set<string>;
  optimistic: Map<string, string>;
}

interface ThreadCountState extends Versioned {
  threads: Map<string, ThreadCount>;
}

const useThreadCountStore = defineStore<ThreadCountState>(() => ({ v: 0, threads: new Map() }));
const state = () => useThreadCountStore.getState();
const clamp = (count: number) => Math.max(0, Math.min(MAX_COUNT, count));

function thread(channelId: string): Channel | undefined {
  const channel = getChannel(channelId);
  if (!channel || !isThread(channel)) return;
  if (channel.parent_id) {
    const parent = getChannel(channel.parent_id);
    if (!parent || parent.guild_id !== channel.guild_id) return;
  }
  return channel;
}

function matches(entry: ThreadCount, channel: Channel): boolean {
  return entry.guildId === channel.guild_id && entry.parentId === channel.parent_id;
}

function initialize(channel: Channel): ThreadCount {
  let entry = state().threads.get(channel.id);
  if (!entry || !matches(entry, channel)) {
    entry = {
      guildId: channel.guild_id,
      parentId: channel.parent_id,
      count: clamp(channel.message_count ?? 0),
      throughId: channel.last_message_id ?? null,
      creates: new Set(),
      deleted: new Set(),
      optimistic: new Map(),
    };
    state().threads.set(channel.id, entry);
    touch(useThreadCountStore);
  }
  return entry;
}

export function getThreadMessageCount(channelId: string): number {
  const channel = thread(channelId);
  if (!channel) return 0;
  const entry = state().threads.get(channelId);
  return entry && matches(entry, channel) ? entry.count : clamp(channel.message_count ?? 0);
}

export function useThreadMessageCount(channelId: string): number {
  useChannelStore((s) => s.channels.get(channelId));
  return useThreadCountStore(() => getThreadMessageCount(channelId));
}

function discover(id: string): void {
  const channel = thread(id);
  if (channel) initialize(channel);
}

let channelCount = useChannelStore.getState().channels.size;
useChannelStore.subscribe((s) => {
  if (channelCount === s.channels.size) return;
  channelCount = s.channels.size;
  for (const id of state().threads.keys()) {
    if (!thread(id)) state().threads.delete(id);
  }
  for (const channel of s.channels.values()) {
    if (isThread(channel)) discover(channel.id);
  }
  touch(useThreadCountStore);
});

on("READY", () => {
  state().threads.clear();
  for (const channel of useChannelStore.getState().channels.values()) {
    if (isThread(channel)) discover(channel.id);
  }
  touch(useThreadCountStore);
});

on<{ id: string }>(["THREAD_CREATE", "CHANNEL_CREATE"], ({ id }) => discover(id));
on<{ id: string }>("GUILD_CREATE", ({ id }) => {
  for (const channel of useChannelStore.getState().channels.values()) {
    if (channel.guild_id === id && isThread(channel)) discover(channel.id);
  }
});

function authoritative(update: Partial<Channel> & { id: string }): void {
  const channel = thread(update.id);
  if (!channel || (update.guild_id != null && update.guild_id !== channel.guild_id)) return;
  const entry = initialize(channel);
  if (update.message_count == null) return;
  entry.count = clamp(update.message_count);
  if (update.last_message_id != null && compareIds(update.last_message_id, entry.throughId) > 0) {
    entry.throughId = update.last_message_id;
    for (const id of entry.creates) if (compareIds(id, entry.throughId) <= 0) entry.creates.delete(id);
  }
  touch(useThreadCountStore);
}

on<Channel>("THREAD_UPDATE", authoritative);
on<{ guild_id: string; threads: Channel[] }>("THREAD_LIST_SYNC", ({ guild_id, threads }) => {
  for (const channel of threads) authoritative({ ...channel, guild_id });
});

on<{ id: string }>(["CHANNEL_DELETE", "THREAD_DELETE"], ({ id }) => {
  let changed = state().threads.delete(id);
  for (const [threadId, entry] of state().threads) {
    if (entry.parentId === id) changed = state().threads.delete(threadId) || changed;
  }
  if (changed) touch(useThreadCountStore);
});
on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", ({ id, unavailable }) => {
  if (unavailable) return;
  let changed = false;
  for (const [threadId, entry] of state().threads) {
    if (entry.guildId === id) changed = state().threads.delete(threadId) || changed;
  }
  if (changed) touch(useThreadCountStore);
});

on<ClientMessage>("MESSAGE_CREATE_OPTIMISTIC", (message) => {
  const channel = thread(message.channel_id);
  if (!channel || getCurrentUserId() == null || !message.author) return;
  initialize(channel).optimistic.set(message.id, message.author.id);
});

type CreateMessage = ClientMessage & { optimistic?: boolean; isPushNotification?: boolean; sendMessageOptions?: unknown };
on<CreateMessage>("MESSAGE_CREATE", (message) => {
  const channel = thread(message.channel_id);
  if (!channel || getCurrentUserId() == null || !message.author ||
      (message.guild_id != null && message.guild_id !== channel.guild_id) ||
      !isHistoryMessage(message) || message.optimistic || message.isPushNotification || message.sendMessageOptions != null ||
      message.type === MessageType.THREAD_STARTER_MESSAGE || (message.id === channel.id && getForumParent(channel))) return;
  const entry = initialize(channel);
  if (message.nonce != null && entry.optimistic.get(String(message.nonce)) === message.author.id) {
    entry.optimistic.delete(String(message.nonce));
  }
  if (entry.deleted.has(message.id) || compareIds(message.id, entry.throughId) <= 0 || entry.creates.has(message.id)) return;
  entry.creates.add(message.id);
  if (entry.creates.size > CREATE_WINDOW) {
    let oldest = message.id;
    for (const id of entry.creates) if (compareIds(id, oldest) < 0) oldest = id;
    entry.creates.delete(oldest);
    entry.throughId = oldest;
  }
  entry.count = clamp(entry.count + 1);
  touch(useThreadCountStore);
});

type DeleteMessage = { channel_id: string; guild_id?: string; local?: boolean };
function removeMessages(event: DeleteMessage, ids: readonly string[]): void {
  const channel = thread(event.channel_id);
  if (!channel || getCurrentUserId() == null || (event.guild_id != null && event.guild_id !== channel.guild_id)) return;
  const entry = initialize(channel);
  let removed = 0;
  for (const id of ids) {
    if (entry.deleted.has(id)) continue;
    if (entry.optimistic.delete(id) || event.local || id === channel.id) {
      entry.deleted.add(id);
      continue;
    }
    entry.deleted.add(id);
    removed++;
  }
  if (!removed) return;
  entry.count = clamp(entry.count - removed);
  touch(useThreadCountStore);
}

on<DeleteMessage & Pick<Message, "id">>("MESSAGE_DELETE", (event) => removeMessages(event, [event.id]));
on<DeleteMessage & { ids: string[] }>("MESSAGE_DELETE_BULK", (event) => removeMessages(event, event.ids));
