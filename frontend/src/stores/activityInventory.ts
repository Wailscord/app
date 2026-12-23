import { useCallback, useSyncExternalStore } from "react";
import type { User } from "@/discord/types";
import { AppService, NativeEvents, type ActivityInventoryEntry } from "@/platform/native";
import { timestampFromId } from "@/utils/snowflake";
import { getDMChannelId, useChannelStore } from "./channel";
import { afterBatch } from "./core";
import { useEmbeddedActivitiesStore } from "./embeddedActivities";
import { getStatus, usePresenceStore } from "./presence";
import { isBlockedOrIgnored, isFriend, useRelationshipStore } from "./relationship";
import { getUser, useUserStore } from "./user";
import { isChannelMuted, useUserGuildSettingsStore } from "./userGuildSettings";

interface ActivityHistory {
  friends: User[];
  trending: boolean;
}

interface Card {
  listeners: Set<() => void>;
  authors: Set<string>;
  trending: boolean;
  history: ActivityHistory;
}

const empty: ActivityHistory = { friends: [], trending: false };
const trendingOnly: ActivityHistory = { friends: [], trending: true };
const cards = new Map<string, Card>();
const muted = new Map<string, boolean>();
const liveAuthors = new Map<string, boolean>();
const noEntries: ActivityInventoryEntry[] = [];
let entries = noEntries;
let stop: (() => void) | undefined;

function participantMuted(id: string): boolean {
  const cached = muted.get(id);
  if (cached !== undefined) return cached;
  const channel = getDMChannelId(id);
  const result = channel != null && isChannelMuted(null, channel);
  muted.set(id, result);
  return result;
}

function resolveFriends() {
  for (const card of cards.values()) {
    const previous = card.history.friends;
    let changed: User[] | undefined;
    let count = 0;
    let rank = 0;
    for (const author of card.authors) {
      if (++rank > 5) break;
      if (!isFriend(author)) continue;
      const user = getUser(author);
      if (!user) continue;
      if (!changed && previous[count] !== user) changed = previous.slice(0, count);
      changed?.push(user);
      count++;
    }
    if (!count) {
      const history = card.trending ? trendingOnly : empty;
      if (card.history === history) continue;
      card.history = history;
    } else {
      if (!changed && previous.length === count) continue;
      card.history = { friends: changed ?? previous.slice(0, count), trending: false };
    }
    for (const notify of card.listeners) notify();
  }
}

function online(authorId: string): boolean {
  const status = getStatus(authorId);
  return status !== "offline" && status !== "invisible";
}

function refreshPresence() {
  for (const [id, visible] of liveAuthors) {
    if (online(id) !== visible) {
      refresh();
      return;
    }
  }
}

function refresh() {
  for (const card of cards.values()) {
    card.authors.clear();
    card.trending = false;
  }
  liveAuthors.clear();
  if (!entries.length) return resolveFriends();
  const now = Date.now();
  const pending = new Set<string>();
  for (const entry of entries) if (cards.has(entry.applicationId)) pending.add(entry.id);
  for (const entry of entries) {
    if (!pending.size) break;
    if (!pending.has(entry.id) || entry.expiresAt != null && entry.expiresAt <= now) continue;
    if (isBlockedOrIgnored(entry.authorId) || entry.participants.some(participantMuted)) continue;
    if (entry.live) {
      const visible = online(entry.authorId);
      liveAuthors.set(entry.authorId, visible);
      if (!visible) continue;
    }
    pending.delete(entry.id);
    const card = cards.get(entry.applicationId);
    if (!card || card.authors.has(entry.authorId)) continue;
    card.authors.add(entry.authorId);
    if (entry.trending) card.trending = true;
  }
  resolveFriends();
}

function refreshMutes() {
  muted.clear();
  refresh();
}

function watchSession() {
  const { accountId, sessionId } = useEmbeddedActivitiesStore.getState();
  if (!accountId || !sessionId) return;
  let active = true;
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function expire() {
    const now = Date.now();
    let next = Infinity;
    for (const { expiresAt } of entries) if (expiresAt != null && expiresAt > now && expiresAt < next) next = expiresAt;
    if (next !== Infinity) timer = setTimeout(expire, Math.min(next - now, 2_147_483_647));
    refresh();
  }

  function discard() {
    clearTimeout(timer);
    entries = noEntries;
    refreshMutes();
  }

  const read = async () => {
    if (!active) return;
    const request = ++revision;
    if (entries.length) discard();
    let result: ActivityInventoryEntry[];
    try {
      result = await AppService.activityInventory(accountId, sessionId);
    } catch {
      return;
    }
    if (!active || request !== revision || !result.length) return;
    entries = result.sort((a, b) => timestampFromId(b.id) - timestampFromId(a.id));
    expire();
  };
  const off = NativeEvents.onActivityInventory(read);
  void read();
  return () => {
    active = false;
    off();
    discard();
  };
}

function watch() {
  let session = watchSession();
  let privateVersion = useChannelStore.getState().privateVersion;
  const subscriptions = [
    useEmbeddedActivitiesStore.subscribe((current, previous) => {
      if (current.epoch === previous.epoch && current.accountId === previous.accountId && current.sessionId === previous.sessionId) return;
      session?.();
      session = watchSession();
    }),
    usePresenceStore.subscribe(() => {
      if (liveAuthors.size) afterBatch(refreshPresence);
    }),
    useRelationshipStore.subscribe(() => afterBatch(refresh)),
    useUserStore.subscribe(() => afterBatch(resolveFriends)),
    useUserGuildSettingsStore.subscribe(() => afterBatch(refreshMutes)),
    useChannelStore.subscribe((state) => {
      if (state.privateVersion === privateVersion) return;
      privateVersion = state.privateVersion;
      afterBatch(refreshMutes);
    }),
  ];
  return () => {
    for (const off of subscriptions) off();
    session?.();
  };
}

export function subscribeActivityHistory(applicationId: string, notify: () => void) {
  let card = cards.get(applicationId);
  if (!card) {
    card = { listeners: new Set(), authors: new Set(), trending: false, history: empty };
    cards.set(applicationId, card);
    if (!stop) stop = watch();
    else if (entries.length) refresh();
  }
  card.listeners.add(notify);
  return () => {
    card.listeners.delete(notify);
    if (card.listeners.size) return;
    cards.delete(applicationId);
    if (cards.size) return;
    stop?.();
    stop = undefined;
  };
}

export function getActivityHistory(applicationId: string): ActivityHistory {
  return cards.get(applicationId)?.history ?? empty;
}

export function useActivityHistory(applicationId: string): ActivityHistory {
  const subscribe = useCallback((notify: () => void) => subscribeActivityHistory(applicationId, notify), [applicationId]);
  return useSyncExternalStore(subscribe, () => getActivityHistory(applicationId), () => empty);
}
