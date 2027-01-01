import { ChannelType } from "@/discord/types";
import { DiscordService } from "@/platform/native";
import { getChannel, isActiveThread, isThread } from "../channel";
import { channelBarrier } from "../channelAccess";
import { afterBatch } from "../core";
import { on } from "../dispatcher";
import { getGuild, isUnavailable } from "../guild";
import { isMember } from "../member";

const GatewayOp = { REQUEST_GUILD_MEMBERS: 8, GUILD_SUBSCRIPTIONS_BULK: 37 } as const;

const sent = new Map<string, Set<string>>();
const pending = new Map<string, Set<string>>();
let flushQueued = false;

function flushRequests(): void {
  flushQueued = false;
  for (const [guildId, ids] of pending) {
    const missing = [...ids].filter((id) => !isMember(guildId, id));
    for (let i = 0; i < missing.length; i += 100) {
      const userIds = missing.slice(i, i + 100);
      DiscordService.gatewaySend(GatewayOp.REQUEST_GUILD_MEMBERS, { guild_id: [guildId], user_ids: userIds, presences: false }).catch(
        (err: unknown) => console.error("[members] request failed", err),
      );
    }
  }
  pending.clear();
}

export function requestMembers(guildId: string, userIds: Iterable<string>): void {
  const done = sent.get(guildId) ?? new Set<string>();
  sent.set(guildId, done);
  for (const id of userIds) {
    if (isMember(guildId, id) || done.has(id)) continue;
    done.add(id);
    const p = pending.get(guildId) ?? new Set<string>();
    p.add(id);
    pending.set(guildId, p);
  }
  if (pending.size > 0 && !flushQueued) {
    flushQueued = true;
    queueMicrotask(flushRequests);
  }
}

export function resetMemberRequests(): void {
  sent.clear();
  pending.clear();
}

interface GuildSubscription {
  typing?: boolean;
  activities?: boolean;
  threads?: boolean;
  channels?: Record<string, [number, number][]>;
  members?: string[];
  member_updates?: boolean;
  thread_member_lists?: string[];
}

const channelSubs = new Map<string, Map<string, [number, number][]>>();
const threadSubs = new Map<string, Set<string>>();
const subscribedGuilds = new Set<string>();
const memberUpdates = new Map<string, number>();
let queued: Record<string, GuildSubscription> = {};
let queuedTimer: ReturnType<typeof setTimeout> | undefined;

function enqueue(guildId: string, sub: GuildSubscription): void {
  queued[guildId] = { ...queued[guildId], ...sub };
  if (queuedTimer !== undefined) return;
  queuedTimer = setTimeout(() => {
    queuedTimer = undefined;
    const subs = queued;
    queued = {};
    sendSubscriptions(subs);
  }, 0);
}

function validThread(guildId: string, id: string): boolean {
  const thread = getChannel(id);
  const parent = getChannel(thread?.parent_id);
  return thread != null && isThread(thread) && thread.type !== ChannelType.ANNOUNCEMENT_THREAD &&
    parent != null && !isThread(parent) && isActiveThread(thread) && !channelBarrier(thread, guildId);
}

function pruneThreadSubscriptions(): void {
  for (const [guildId, lru] of threadSubs) {
    let changed = false;
    for (const id of lru) {
      if (validThread(guildId, id)) continue;
      lru.delete(id);
      changed = true;
    }
    if (changed) enqueue(guildId, { thread_member_lists: [...lru].reverse() });
  }
}

on([
  "THREAD_UPDATE", "THREAD_DELETE", "THREAD_LIST_SYNC", "THREAD_MEMBERS_UPDATE", "THREAD_MEMBER_UPDATE",
  "CHANNEL_UPDATE", "CHANNEL_DELETE", "GUILD_UPDATE", "GUILD_DELETE", "GUILD_ROLE_UPDATE", "GUILD_ROLE_DELETE",
  "GUILD_MEMBER_UPDATE", "GUILD_MEMBER_REMOVE", "USER_UPDATE", "CHANNEL_SPOILER_AGREE_CLEAR",
  "PASSIVE_UPDATE_V2",
], () => afterBatch(pruneThreadSubscriptions));
on("LOGOUT", resetSubscriptions);

function sendSubscriptions(subs: Record<string, GuildSubscription>): void {
  let chunk: Record<string, GuildSubscription> = {};
  let size = 0;
  const send = (s: Record<string, GuildSubscription>) =>
    DiscordService.gatewaySend(GatewayOp.GUILD_SUBSCRIPTIONS_BULK, { subscriptions: s }).catch((err: unknown) =>
      console.error("[members] guild subscription failed", err),
    );
  for (const [guildId, sub] of Object.entries(subs)) {
    const guild = getGuild(guildId);
    if (!guild || guild.geo_restricted || isUnavailable(guildId)) {
      subscribedGuilds.delete(guildId);
      channelSubs.delete(guildId);
      threadSubs.delete(guildId);
      continue;
    }
    if (sub.channels) {
      for (const id of Object.keys(sub.channels)) {
        const channel = getChannel(id);
        if (!channel || isThread(channel) || channelBarrier(channel, guildId)) {
          delete sub.channels[id];
          channelSubs.get(guildId)?.delete(id);
        }
      }
    }
    if (sub.thread_member_lists) {
      sub.thread_member_lists = sub.thread_member_lists.filter((id) => {
        if (validThread(guildId, id)) return true;
        threadSubs.get(guildId)?.delete(id);
        return false;
      });
    }
    const len = JSON.stringify([guildId, sub]).length;
    if (size + len > 15360) {
      void send(chunk);
      chunk = {};
      size = 0;
    }
    chunk[guildId] = sub;
    size += len;
  }
  if (size > 0) void send(chunk);
}

export function subscribeToGuild(guildId: string): void {
  if (subscribedGuilds.has(guildId)) return;
  subscribedGuilds.add(guildId);
  enqueue(guildId, { typing: true, activities: true, threads: true });
}

export function subscribeMemberUpdates(guildId: string): () => void {
  subscribeToGuild(guildId);
  const watchers = memberUpdates.get(guildId) ?? 0;
  memberUpdates.set(guildId, watchers + 1);
  if (!watchers) enqueue(guildId, { member_updates: true });
  return () => {
    const left = (memberUpdates.get(guildId) ?? 0) - 1;
    if (left > 0) memberUpdates.set(guildId, left);
    else if (memberUpdates.delete(guildId)) enqueue(guildId, { member_updates: false });
  };
}

export function memberListRanges(scrollTop: number, height: number, rowHeight: number): [number, number][] {
  const rows = (px: number, extra = 0) => Math.max(0, Math.ceil(Math.ceil(px / rowHeight)) + extra);
  const out: [number, number][] = [];
  const push = (start: number) => {
    const end = start + 99;
    out.push([start, end]);
    return end + 1;
  };
  const pad = rows(0.5 * height);
  let start = rows(scrollTop, -pad);
  const end = rows(scrollTop + height, pad);
  if (start > 0) start = Math.max(push(0), start);
  start = 100 * Math.floor(start / 100);
  while (start <= end) start = push(start);
  return out;
}

export function subscribeChannel(guildId: string, channelId: string, ranges: [number, number][] = [[0, 99]]): void {
  subscribeToGuild(guildId);
  const channel = getChannel(channelId);
  if (!channel || channelBarrier(channel, guildId)) return;
  if (isThread(channel) && channel.type !== ChannelType.ANNOUNCEMENT_THREAD) {
    if (!validThread(guildId, channelId)) return;
    const lru = threadSubs.get(guildId) ?? new Set<string>();
    const unchanged = lru.delete(channelId);
    lru.add(channelId);
    threadSubs.set(guildId, lru);
    if (unchanged) return;
    for (const id of lru) {
      if (lru.size <= 3) break;
      lru.delete(id);
    }
    enqueue(guildId, { thread_member_lists: [...lru].reverse() });
    return;
  }
  const target = channel.type === ChannelType.ANNOUNCEMENT_THREAD ? channel.parent_id : channelId;
  const parent = getChannel(target);
  if (!target || !parent || isThread(parent) || channelBarrier(parent, guildId)) return;
  const lru = channelSubs.get(guildId) ?? new Map<string, [number, number][]>();
  if (JSON.stringify(lru.get(target)) === JSON.stringify(ranges)) return;
  lru.delete(target);
  lru.set(target, ranges);
  if (lru.size > 5) {
    for (const id of lru.keys()) {
      lru.delete(id);
      break;
    }
  }
  channelSubs.set(guildId, lru);
  enqueue(guildId, { channels: Object.fromEntries(lru) });
}

export function resendSubscriptions(): void {
  clearTimeout(queuedTimer);
  queuedTimer = undefined;
  queued = {};
  const subs: Record<string, GuildSubscription> = {};
  for (const g of subscribedGuilds) subs[g] = { typing: true, activities: true, threads: true };
  for (const [g, lru] of channelSubs) subs[g] = { ...subs[g], channels: Object.fromEntries(lru) };
  for (const [g, lru] of threadSubs) subs[g] = { ...subs[g], thread_member_lists: [...lru].reverse() };
  for (const g of memberUpdates.keys()) subs[g] = { ...subs[g], member_updates: true };
  if (Object.keys(subs).length > 0) sendSubscriptions(subs);
}

export function resetSubscriptions(): void {
  clearTimeout(queuedTimer);
  queuedTimer = undefined;
  channelSubs.clear();
  threadSubs.clear();
  subscribedGuilds.clear();
  memberUpdates.clear();
  queued = {};
}
