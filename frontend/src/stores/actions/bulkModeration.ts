import type { Member, Role, User } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { useAccess } from "../channelAccess";
import { getGuildExperimentBucket, useGuildExperimentBucket } from "../experiments";
import { getGuild } from "../guild";
import { isMember } from "../member";
import { canSearchMembers } from "../memberSafety";
import { can } from "../permission";
import { canBulkBan, getSelectedMembers, selectMembers } from "./bulkBan";
import { api } from "./messages";

const experiment = murmurhash3("2026-10-guild-bulk-role-actions");
export const MAX_BULK_MEMBERS = 200, MAX_BULK_ROLE_MEMBERS = 100, MAX_BULK_ROLES = 10, MAX_LISTED_MEMBERS = 100;

const rights = {
  roles: Permissions.MANAGE_ROLES,
  kick: Permissions.MANAGE_GUILD | Permissions.KICK_MEMBERS,
  timeout: Permissions.MANAGE_GUILD | Permissions.MODERATE_MEMBERS,
};
type Action = keyof typeof rights;
export interface BulkResult { applied_user_ids: string[]; unchanged_user_ids: string[]; failed: unknown[] }

export function canBulkModerate(guildId: string, action: Action) {
  return getGuildExperimentBucket(guildId, experiment) === 1 && canSearchMembers(guildId) && can(rights[action], getGuild(guildId));
}

export function useBulkAccess(guildId: string) {
  useGuildExperimentBucket(guildId, experiment);
  const ban = useAccess(() => canBulkBan(guildId));
  const roles = useAccess(() => canBulkModerate(guildId, "roles"));
  const kick = useAccess(() => canBulkModerate(guildId, "kick"));
  const timeout = useAccess(() => canBulkModerate(guildId, "timeout"));
  const anyone = roles || kick || timeout;
  return { ban, roles, kick, timeout, anyone, select: ban || anyone };
}

async function moderate(guildId: string, action: Action, path: string, body: object, reason?: string) {
  if (!canBulkModerate(guildId, action)) throw new DOMException("Cannot change these members", "AbortError");
  return api<BulkResult>("POST", `/guilds/${guildId}/bulk/${path}`, body, undefined, reason ? { auditLogReason: reason } : undefined);
}

export async function kickMembers(guildId: string, ids: readonly string[], reason: string) {
  const result = await moderate(guildId, "kick", "kick", { user_ids: ids }, reason);
  const kicked = new Set(result.applied_user_ids);
  selectMembers(guildId, [...getSelectedMembers(guildId)].filter((id) => !kicked.has(id)));
  return result;
}

export const timeoutMembers = (guildId: string, ids: readonly string[], until: string | null, reason?: string) =>
  moderate(guildId, "timeout", "timeout", { user_ids: ids, communication_disabled_until: until }, reason);

export const changeMemberRoles = (guildId: string, ids: readonly string[], roles: readonly Role["id"][], action: "add" | "remove") =>
  moderate(guildId, "roles", "role", { role_ids: roles, action, user_ids: ids });

type Mismatch = "ambiguous" | "missing" | "outside";
interface Entry { text: string; id?: string; username: string; tag?: string }
export interface MemberList { ids: string[]; unmatched: { text: string; reason: Mismatch }[] }

export function memberListEntries(text: string): Entry[] {
  const entries = new Map<string, Entry>();
  for (const part of text.split(/[\s,]+/)) {
    const entry = part.replace(/^@/, ""), key = entry.toLowerCase();
    if (!entry || entries.has(key)) continue;
    const [, name = entry, tag] = /^(.+)#(\d{4}|0)$/.exec(entry) ?? [];
    entries.set(key, { text: entry, id: /^\d{17,20}$/.test(entry) ? entry : undefined, username: name.toLowerCase(), tag: tag && Number(tag) ? tag : undefined });
  }
  return [...entries.values()];
}

async function searchNames(guildId: string, entries: Entry[]) {
  const { members } = await api<{ members?: { member: Member & { user: User } }[] }>("POST", `/guilds/${guildId}/members-search`,
    { and_query: { usernames: { or_query: entries.map((entry) => entry.username) } }, limit: 1000 });
  if (!members) throw new Error("Member index unavailable");
  return members.map(({ member }) => member.user);
}

function matchName({ username, tag }: Entry, users: User[]) {
  return [...new Set(users.filter((user) => user.username.toLowerCase() === username && (!tag || user.discriminator === tag)).map((user) => user.id))];
}

async function findIds(guildId: string, ids: string[]) {
  const found = new Set(ids.filter((id) => isMember(guildId, id))), rest = ids.filter((id) => !found.has(id));
  if (rest.length) {
    const rows = await api<{ user_id: string }[]>("POST", `/guilds/${guildId}/members/supplemental`, { user_ids: rest });
    for (const row of rows) found.add(row.user_id);
  }
  return found;
}

export async function findListedMembers(guildId: string, entries: Entry[]): Promise<MemberList> {
  const known = await findIds(guildId, entries.flatMap(({ id }) => id ?? []));
  const names = entries.filter(({ id }) => !id), ids = new Set<string>(), unmatched: MemberList["unmatched"] = [];
  const matches = new Map<Entry, string[]>();
  for (let start = 0; start < names.length; start += 10) {
    const part = names.slice(start, start + 10), users = await searchNames(guildId, part);
    for (const entry of part) {
      const found = matchName(entry, users);
      matches.set(entry, found.length || part.length === 1 ? found : matchName(entry, await searchNames(guildId, [entry])));
    }
  }
  for (const entry of entries) {
    const found = entry.id ? known.has(entry.id) ? [entry.id] : [] : matches.get(entry) ?? [];
    if (found.length === 1) ids.add(found[0]);
    else unmatched.push({ text: entry.text, reason: found.length ? "ambiguous" : entry.id ? "outside" : "missing" });
  }
  return { ids: [...ids], unmatched };
}
