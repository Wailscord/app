import { ChannelType, type Channel, type Member } from "@/discord/types";
import { Permissions, hasPermission, parsePermissions } from "@/utils/permissions";
import { murmurhash3 } from "@/utils/murmurhash";
import { afterBatch, batch, defineStore, getOrCreate, touch, type Versioned } from "./core";
import { on } from "./dispatcher";
import { getChannel, isThread } from "./channel";
import { getEveryoneRole, getSortedRoles } from "./guild";
import { getHoistRoleId, getMember, putMember } from "./member";
import { getCurrentUserId, getUser, upsertUser } from "./user";
import { getStatus, putPresence } from "./presence";
import { channelBarrier } from "./channelAccess";
import type { PresenceRef } from "./normalize";
import { compareIds } from "@/utils/snowflake";

export interface GroupRow {
  type: "GROUP";
  id: string;
  count: number;
  index?: number;
}

export interface MemberRow {
  type: "MEMBER";
  userId: string;
}

export type MemberListRow = GroupRow | MemberRow;

export interface MemberList {
  guildId: string;
  listId: string;
  rows: (MemberListRow | undefined)[];
  groups: GroupRow[];
  memberCount: number;
  onlineCount: number;
  version: number;
}

type Item = { group?: { id: string; count?: number }; member?: Member };

export type ListOp =
  | { op: "SYNC"; range: [number, number]; items: Item[] }
  | { op: "INVALIDATE"; range: [number, number] }
  | { op: "INSERT"; index: number; item: Item }
  | { op: "UPDATE"; index: number; item: Item }
  | { op: "DELETE"; index: number };

interface ThreadList {
  guildId: string;
  userIds: Set<string>;
  list: MemberList;
  inputs: unknown[];
}

interface MemberListState extends Versioned {
  lists: Map<string, Map<string, MemberList>>;
  threads: Map<string, Map<string, ThreadList>>;
}

export const useMemberListStore = defineStore<MemberListState>(() => ({ v: 0, lists: new Map(), threads: new Map() }));

function toRow(item: Item): MemberListRow | undefined {
  if (item.group != null) return { type: "GROUP", id: item.group.id, count: item.group.count ?? 0 };
  const id = item.member?.user?.id ?? item.member?.user_id;
  return id == null ? undefined : { type: "MEMBER", userId: id };
}

export function emptyList(guildId: string, listId: string): MemberList {
  return { guildId, listId, rows: [], groups: [{ type: "GROUP", id: "unknown", count: 0, index: 0 }], memberCount: 0, onlineCount: 0, version: 0 };
}

export function applyOps(rows: (MemberListRow | undefined)[], ops: ListOp[]): void {
  for (const op of ops) {
    switch (op.op) {
      case "SYNC":
        op.items.forEach((item, i) => {
          rows[op.range[0] + i] = toRow(item);
        });
        break;
      case "INVALIDATE":
        for (let i = op.range[0]; i <= op.range[1]; i++) {
          if (rows[i] == null) break;
          rows[i] = undefined;
        }
        break;
      case "INSERT": {
        const row = toRow(op.item);
        if (row != null) rows.splice(op.index, 0, row);
        break;
      }
      case "UPDATE": {
        const row = toRow(op.item);
        if (row != null) rows[op.index] = row;
        break;
      }
      case "DELETE":
        if (rows[op.index] != null) rows.splice(op.index, 1);
        break;
    }
  }
}

export function setGroups(rows: (MemberListRow | undefined)[], groups: { id: string; count?: number }[]): GroupRow[] {
  let index = 0;
  const out = groups.map((g) => {
    const count = Math.max(0, g.count ?? 0);
    const row: GroupRow = { type: "GROUP", id: g.id, count, index };
    index += count + 1;
    return row;
  });
  rows.length = index;
  return out;
}

export function computeListId(channel: Channel | undefined): string {
  if (channel == null) return "everyone";
  if (typeof channel.member_list_id === "string") return channel.member_list_id;
  let c: Channel | undefined = channel;
  if (isThread(channel)) c = channel.type === 12 ? undefined : getChannel(channel.parent_id);
  const everyone = c?.guild_id != null ? getEveryoneRole(c.guild_id) : undefined;
  const overwrites = c?.permission_overwrites ?? [];
  const publicView =
    c != null &&
    everyone != null &&
    hasPermission(parsePermissions(everyone.permissions), Permissions.VIEW_CHANNEL) &&
    !overwrites.some((o) => hasPermission(parsePermissions(o.deny), Permissions.VIEW_CHANNEL));
  if (publicView) return "everyone";
  const parts: string[] = [];
  for (const o of channel.permission_overwrites ?? []) {
    if (hasPermission(parsePermissions(o.allow), Permissions.VIEW_CHANNEL)) parts.push(`allow:${o.id}`);
    else if (hasPermission(parsePermissions(o.deny), Permissions.VIEW_CHANNEL)) parts.push(`deny:${o.id}`);
  }
  return String(murmurhash3(parts.sort().join(",")));
}

export function getMemberList(guildId: string, listId: string): MemberList | undefined {
  return useMemberListStore.getState().lists.get(guildId)?.get(listId);
}

export function getMemberListForChannel(guildId: string, channelId: string): MemberList | undefined {
  const channel = getChannel(channelId);
  if (channel == null || channel.guild_id !== guildId) return undefined;
  if (isThread(channel)) {
    if (channel.type !== ChannelType.ANNOUNCEMENT_THREAD) {
      if (!accessibleThread(guildId, channelId)) return undefined;
      const threads = useMemberListStore.getState().threads.get(guildId);
      if (!threads) return undefined;
      const entry = threads.get(channelId);
      if (entry != null) {
        threads.delete(channelId);
        threads.set(channelId, entry);
      }
      return entry?.list;
    }
    return getMemberList(guildId, computeListId(getChannel(channel.parent_id)));
  }
  return getMemberList(guildId, computeListId(channel));
}

export const useMemberList = (guildId: string, channelId: string) =>
  useMemberListStore(() => getMemberListForChannel(guildId, channelId));

on<{ guild_id: string; id: string; ops: ListOp[]; groups: { id: string; count?: number }[]; member_count?: number; online_count?: number }>(
  "GUILD_MEMBER_LIST_UPDATE",
  (d) => {
    const lists = getOrCreate(useMemberListStore.getState().lists, d.guild_id, () => new Map<string, MemberList>());
    const prev = lists.get(d.id) ?? emptyList(d.guild_id, d.id);
    applyOps(prev.rows, d.ops);
    const groups = setGroups(prev.rows, d.groups);
    lists.set(d.id, {
      ...prev,
      groups,
      memberCount: d.member_count ?? prev.memberCount,
      onlineCount: d.online_count ?? prev.onlineCount,
      version: prev.version + 1,
    });
    touch(useMemberListStore);
  },
);

on(["READY"], () => {
  useMemberListStore.getState().lists.clear();
  useMemberListStore.getState().threads.clear();
  touch(useMemberListStore);
});

on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", (g) => {
  const s = useMemberListStore.getState();
  const ordinary = s.lists.delete(g.id);
  if (s.threads.delete(g.id) || ordinary) touch(useMemberListStore);
});

interface ThreadListMember {
  user_id: string;
  member?: Member;
  presence?: PresenceRef;
}

function accessibleThread(guildId: string, threadId: string): Channel | undefined {
  const thread = getChannel(threadId);
  const parent = getChannel(thread?.parent_id);
  if (!thread || thread.guild_id !== guildId || !isThread(thread) || thread.type === ChannelType.ANNOUNCEMENT_THREAD ||
      thread.thread_metadata?.archived === true || !parent || isThread(parent) || channelBarrier(thread, guildId)) return undefined;
  return thread;
}

function hydrateThreadMembers(guildId: string, members: ThreadListMember[]): void {
  for (const entry of members) {
    if (entry.member != null && (entry.member.user?.id ?? entry.member.user_id ?? entry.user_id) === entry.user_id) {
      if (entry.member.user != null) upsertUser(entry.member.user);
      putMember(guildId, { ...entry.member, user_id: entry.user_id }, true);
    }
    const p = entry.presence;
    if (p != null && (p.user?.id ?? p.user_id ?? entry.user_id) === entry.user_id) {
      putPresence({ ...p, user: { id: entry.user_id } }, guildId);
    }
  }
}

function rebuildThread(threadId: string, entry: ThreadList, force = false): boolean {
  const thread = accessibleThread(entry.guildId, threadId);
  if (!thread) return false;
  const parent = getChannel(thread.parent_id);
  const roles = getSortedRoles(entry.guildId);
  const inputs: unknown[] = [thread, parent, ...roles];
  for (const userId of entry.userIds) {
    inputs.push(userId, getMember(entry.guildId, userId), getUser(userId), getStatus(userId));
  }
  if (!force && inputs.length === entry.inputs.length && inputs.every((value, i) => value === entry.inputs[i])) return false;
  entry.inputs = inputs;
  const sections = new Map<string, { userId: string; name: string }[]>();
  let memberCount = 0;
  let onlineCount = 0;
  for (const userId of entry.userIds) {
    const member = getMember(entry.guildId, userId);
    const user = getUser(userId);
    if (!user || !user.username) continue;
    const status = getStatus(userId);
    const online = status !== "offline" && status !== "invisible";
    const section = online ? getHoistRoleId(entry.guildId, userId) ?? "online" : "offline";
    getOrCreate(sections, section, () => []).push({ userId, name: (member?.nick ?? user.global_name ?? user.username).toLowerCase() });
    memberCount++;
    if (online) onlineCount++;
  }
  const rows: MemberListRow[] = [];
  const groups: GroupRow[] = [];
  for (const id of [...roles.filter((r) => r.hoist).map((r) => r.id), "online", "offline"]) {
    const members = sections.get(id);
    if (!members?.length) continue;
    members.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : compareIds(a.userId, b.userId)));
    const group: GroupRow = { type: "GROUP", id, count: members.length, index: rows.length };
    groups.push(group);
    rows.push(group);
    for (const { userId } of members) rows.push({ type: "MEMBER", userId });
  }
  entry.list = { guildId: entry.guildId, listId: threadId, rows, groups, memberCount, onlineCount, version: entry.list.version + 1 };
  return true;
}

function refreshThreads(onlyGuildId?: string, userId?: string, channelId?: string): void {
  let changed = false;
  for (const [guildId, threads] of useMemberListStore.getState().threads) {
    if (onlyGuildId != null && guildId !== onlyGuildId) continue;
    for (const [threadId, entry] of threads) {
      if (userId != null && userId !== getCurrentUserId() && !entry.userIds.has(userId)) continue;
      if (channelId != null && threadId !== channelId && getChannel(threadId)?.parent_id !== channelId) continue;
      if (!accessibleThread(guildId, threadId)) {
        threads.delete(threadId);
        changed = true;
      } else if (rebuildThread(threadId, entry)) changed = true;
    }
    if (!threads.size) useMemberListStore.getState().threads.delete(guildId);
  }
  if (changed) touch(useMemberListStore);
}

on<{ guild_id: string; thread_id: string; members: ThreadListMember[] }>("THREAD_MEMBER_LIST_UPDATE", (d) => {
  afterBatch(() => {
    if (!accessibleThread(d.guild_id, d.thread_id)) return;
    batch(() => {
      hydrateThreadMembers(d.guild_id, d.members);
      const threads = getOrCreate(useMemberListStore.getState().threads, d.guild_id, () => new Map<string, ThreadList>());
      const previous = threads.get(d.thread_id);
      const entry: ThreadList = {
        guildId: d.guild_id,
        userIds: new Set(d.members.map((m) => m.user_id)),
        list: previous?.list ?? emptyList(d.guild_id, d.thread_id),
        inputs: [],
      };
      threads.delete(d.thread_id);
      threads.set(d.thread_id, entry);
      if (threads.size > 3) {
        for (const oldest of threads.keys()) {
          threads.delete(oldest);
          break;
        }
      }
      afterBatch(() => {
        rebuildThread(d.thread_id, entry, true);
        touch(useMemberListStore);
      });
    });
  });
});

on<{ guild_id: string; id: string; added_members?: ThreadListMember[]; removed_member_ids?: string[] }>("THREAD_MEMBERS_UPDATE", (d) => {
  afterBatch(() => {
    if (!accessibleThread(d.guild_id, d.id)) {
      if (useMemberListStore.getState().threads.get(d.guild_id)?.delete(d.id)) touch(useMemberListStore);
      return;
    }
    const entry = useMemberListStore.getState().threads.get(d.guild_id)?.get(d.id);
    batch(() => {
      hydrateThreadMembers(d.guild_id, d.added_members ?? []);
      if (entry == null) return;
      for (const m of d.added_members ?? []) entry.userIds.add(m.user_id);
      for (const id of d.removed_member_ids ?? []) entry.userIds.delete(id);
      afterBatch(() => {
        rebuildThread(d.id, entry, true);
        touch(useMemberListStore);
      });
    });
  });
});

on<{ guild_id: string; user: { id: string } }>("GUILD_MEMBER_REMOVE", (d) => {
  for (const entry of useMemberListStore.getState().threads.get(d.guild_id)?.values() ?? []) entry.userIds.delete(d.user.id);
  afterBatch(() => refreshThreads(d.guild_id));
});

on<{ guildId: string; userId: string }>("MEMBER_CHANGE", (d) => {
  afterBatch(() => refreshThreads(d.guildId, d.userId));
});

on<{ userId: string | null }>(["USER_CHANGE", "PRESENCE_CHANGE"], ({ userId }) => {
  if (userId != null) afterBatch(() => refreshThreads(undefined, userId));
});

on<{ guild_id: string }>(["GUILD_ROLE_CREATE", "GUILD_ROLE_UPDATE", "GUILD_ROLE_DELETE", "THREAD_LIST_SYNC"], (d) => {
  afterBatch(() => refreshThreads(d.guild_id));
});

on<{ id: string }>(["GUILD_UPDATE", "GUILD_CREATE"], (d) => {
  afterBatch(() => refreshThreads(d.id));
});

on<{ id: string }>(["CHANNEL_UPDATE", "CHANNEL_DELETE", "THREAD_UPDATE", "THREAD_DELETE", "THREAD_MEMBER_UPDATE"], (d) => {
  afterBatch(() => refreshThreads(undefined, undefined, d.id));
});

on<{ channelId: string }>("CHANNEL_SPOILER_AGREE_CLEAR", ({ channelId }) => {
  afterBatch(() => refreshThreads(undefined, undefined, channelId));
});
