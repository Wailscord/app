import type { Channel, Message } from "@/discord/types";
import { getChannel, getForumParent } from "./channel";
import { defineStore, touch, type Versioned } from "./core";
import { on } from "./dispatcher";
import { canTrackUnreads, getReadState, hasUnread, useReadStateStore } from "./readState";
import { useThreadMessageCount } from "./threadCount";

interface ForumUnreadState extends Versioned {
  counts: Map<string, number>;
  requested: Set<string>;
}

const useForumUnreads = defineStore<ForumUnreadState>(() => ({ v: 0, counts: new Map(), requested: new Set() }));
const state = () => useForumUnreads.getState();

function openedUnread(id: string) {
  const { persisted, ackMessageId } = getReadState(id);
  return persisted && ackMessageId != null && hasUnread(id) && canTrackUnreads(id);
}

function setCount(id: string, count: number) {
  if (state().counts.get(id) === count) return;
  state().counts.set(id, count);
  touch(useForumUnreads);
}

export function missingForumUnreads(ids: readonly string[]) {
  const { counts, requested } = state();
  const missing: { threadId: string; ackMessageId: string | null }[] = [];
  for (const threadId of ids) {
    if (missing.length === 180) break;
    if (counts.has(threadId) || requested.has(threadId) || !openedUnread(threadId)) continue;
    requested.add(threadId);
    missing.push({ threadId, ackMessageId: getReadState(threadId).ackMessageId });
  }
  return missing;
}

export function forumUnreadCount(id: string, total: number): number | string | null {
  if (!openedUnread(id)) return null;
  const count = state().counts.get(id);
  if (!count) return "1+";
  const shown = Math.min(count, total);
  return shown >= 25 ? "25+" : shown;
}

export function useForumUnreadCount(id: string) {
  const total = useThreadMessageCount(id);
  useReadStateStore(() => openedUnread(id));
  return useForumUnreads(() => forumUnreadCount(id, total));
}

on("READY", () => {
  state().counts.clear();
  state().requested.clear();
  touch(useForumUnreads);
});

on<Channel & { newly_created?: boolean }>("THREAD_CREATE", ({ id, newly_created }) => {
  if (newly_created) setCount(id, 0);
});

on<Message>("MESSAGE_CREATE", ({ channel_id }) => {
  const count = state().counts.get(channel_id);
  if (count !== undefined) setCount(channel_id, count + 1);
});

on<{ permission_denied?: boolean; threads: { thread_id: string; count?: number | null }[] }>("FORUM_UNREADS", ({ permission_denied, threads }) => {
  if (permission_denied) return;
  for (const { thread_id, count } of threads) if (count != null) setCount(thread_id, count);
});

on<{ channel_id: string }>("MESSAGE_ACK", ({ channel_id }) => {
  const channel = getChannel(channel_id);
  if (state().counts.has(channel_id) || channel && getForumParent(channel)) setCount(channel_id, getReadState(channel_id).unreadCount);
});
