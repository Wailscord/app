import type { Channel, Member, Presence, PresenceStatus, User } from "@/discord/types";
import { Permissions, hasPermission, parsePermissions } from "@/utils/permissions";
import type { GuildFixture } from "./fixtures/guilds";
import { MY_ACTIVITIES, MY_STATUS, PRESENCES, type PresenceFixture } from "./fixtures/presences";
import { ALL_USERS, ME } from "./fixtures/users";

export type ListItem = { group: { id: string; count: number } } | { member: Member & { user: User; presence: Record<string, unknown> } };

export interface ListGroup {
  id: string;
  count: number;
}

export interface MemberListUpdate {
  guild_id: string;
  id: string;
  member_count: number;
  online_count: number;
  groups: ListGroup[];
  ops: { op: "SYNC"; range: [number, number]; items: ListItem[] }[];
}

const USERS = new Map(ALL_USERS.map((u) => [u.id, u]));

export const OFFLINE_GROUP_LIMIT = 1000;

export function presenceOf(userId: string): PresenceFixture {
  if (userId === ME.id) return { user_id: userId, status: MY_STATUS, client_status: { desktop: MY_STATUS }, activities: MY_ACTIVITIES };
  return PRESENCES.get(userId) ?? { user_id: userId, status: "offline", client_status: {}, activities: [] };
}

function canView(g: GuildFixture, m: Member, channel: Channel | undefined): boolean {
  if (channel == null || m.user_id === g.properties.owner_id) return true;
  const roles = g.roles.filter((r) => r.id === g.id || m.roles.includes(r.id));
  let perms = roles.reduce((p, r) => p | parsePermissions(r.permissions), 0n);
  if (hasPermission(perms, Permissions.ADMINISTRATOR)) return true;
  const ow = channel.permission_overwrites ?? [];
  const everyone = ow.find((o) => o.id === g.id);
  if (everyone != null) perms = (perms & ~parsePermissions(everyone.deny)) | parsePermissions(everyone.allow);
  let allow = 0n;
  let deny = 0n;
  for (const o of ow) {
    if (o.type === 0 && o.id !== g.id && m.roles.includes(o.id)) {
      allow |= parsePermissions(o.allow);
      deny |= parsePermissions(o.deny);
    }
  }
  perms = (perms & ~deny) | allow;
  const own = ow.find((o) => o.type === 1 && o.id === m.user_id);
  if (own != null) perms = (perms & ~parsePermissions(own.deny)) | parsePermissions(own.allow);
  return hasPermission(perms, Permissions.VIEW_CHANNEL);
}

const displayName = (m: Member, u: User) => (m.nick ?? u.global_name ?? u.username).toLowerCase();

export function memberListRows(g: GuildFixture, channel: Channel | undefined): { rows: ListItem[]; groups: ListGroup[]; online: number } {
  const hoisted = g.roles.filter((r) => r.hoist).sort((a, b) => b.position - a.position);
  const buckets = new Map<string, ListItem[]>([...hoisted.map((r): [string, ListItem[]] => [r.id, []]), ["online", []], ["offline", []]]);
  const sorted: { m: Member; u: User; status: PresenceStatus }[] = [];
  for (const m of g.members) {
    const u = m.user ?? (m.user_id != null ? USERS.get(m.user_id) : undefined);
    if (u == null || !canView(g, m, channel)) continue;
    sorted.push({ m, u, status: presenceOf(u.id).status });
  }
  sorted.sort((a, b) => displayName(a.m, a.u).localeCompare(displayName(b.m, b.u)));
  let online = 0;
  for (const { m, u, status } of sorted) {
    const p = presenceOf(u.id);
    const { user_id: _id, ...rest } = m;
    const item: ListItem = { member: { ...rest, user: u, presence: { user: { id: u.id }, status: p.status, client_status: p.client_status, activities: p.activities, broadcast: null } } };
    if (status === "offline" || status === "invisible") {
      buckets.get("offline")?.push(item);
      continue;
    }
    online++;
    const hoist = hoisted.find((r) => m.roles.includes(r.id));
    buckets.get(hoist?.id ?? "online")?.push(item);
  }
  if (g.memberCount >= OFFLINE_GROUP_LIMIT) buckets.delete("offline");
  const rows: ListItem[] = [];
  const groups: ListGroup[] = [];
  for (const [id, items] of buckets) {
    if (items.length === 0) continue;
    groups.push({ id, count: items.length });
    rows.push({ group: { id, count: items.length } }, ...items);
  }
  return { rows, groups, online };
}

export function buildMemberListUpdate(g: GuildFixture, listId: string, channel: Channel | undefined, ranges: [number, number][]): MemberListUpdate {
  const { rows, groups, online } = memberListRows(g, channel);
  return {
    guild_id: g.id,
    id: listId,
    member_count: g.memberCount,
    online_count: online,
    groups,
    ops: ranges.map(([a, b]) => ({ op: "SYNC", range: [a, b], items: rows.slice(a, b + 1) })),
  };
}

export interface ThreadMemberListUpdate {
  guild_id: string;
  thread_id: string;
  members: { user_id: string; member: Member & { user: User }; presence: Presence }[];
}

export function buildThreadMemberListUpdate(g: GuildFixture, thread: Channel, participants: Iterable<string>): ThreadMemberListUpdate {
  const members: ThreadMemberListUpdate["members"] = [];
  for (const id of participants) {
    const member = g.members.find((m) => m.user_id === id);
    const user = USERS.get(id);
    if (!member || !user) continue;
    const { user_id: _id, ...rest } = member;
    const { user_id: _presenceId, ...presence } = presenceOf(id);
    members.push({ user_id: id, member: { ...rest, user }, presence: { ...presence, user: { id }, guild_id: g.id } });
  }
  return { guild_id: g.id, thread_id: thread.id, members };
}

export function buildMembersChunk(g: GuildFixture, userIds: string[], nonce?: string): Record<string, unknown> {
  const members: (Member & { user: User })[] = [];
  const notFound: string[] = [];
  for (const id of userIds) {
    const m = g.members.find((x) => x.user_id === id);
    const u = USERS.get(id);
    if (m == null || u == null) {
      notFound.push(id);
      continue;
    }
    const { user_id: _id, ...rest } = m;
    members.push({ ...rest, user: u });
  }
  return { guild_id: g.id, members, chunk_index: 0, chunk_count: 1, not_found: notFound, nonce };
}
