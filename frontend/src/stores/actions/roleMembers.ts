import type { Member, Role } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { canViewGuildContent } from "../channelAccess";
import { batch, defineStore, touch } from "../core";
import { emit, on } from "../dispatcher";
import { getGuild, getRole, isJoinedGuild } from "../guild";
import { getMember, type StoredMember } from "../member";
import { can } from "../permission";
import { getRolePreview } from "../rolePreview";
import { getCurrentUserId } from "../user";
import { requestMembers } from "./members";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";
import { getRoleAccess } from "./roles";

export const MAX_ROLE_ADDITIONS = 30;
interface Counts { at: number; values: ReadonlyMap<string, number> }
const useCounts = defineStore(() => ({ v: 0, guilds: new Map<string, Counts>() }));
const loaded = new Map<string, number>();
const pending = new Map<string, Promise<void>>();

on(["LOGOUT", "READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  loaded.clear();
  pending.clear();
  useCounts.getState().guilds.clear();
  touch(useCounts);
});
on<{ id: string }>("GUILD_DELETE", ({ id }) => {
  if (useCounts.getState().guilds.delete(id)) touch(useCounts);
  pending.delete(id);
  for (const key of loaded.keys()) if (key.startsWith(`${id}:`)) loaded.delete(key);
});

on<{ guild_id: string; role: Role }>("GUILD_ROLE_CREATE", ({ guild_id, role }) => {
  const guilds = useCounts.getState().guilds;
  const current = guilds.get(guild_id);
  if (current?.values.has(role.id)) return;
  const values = new Map(current?.values);
  values.set(role.id, 0);
  guilds.set(guild_id, { at: current?.at ?? -Infinity, values });
  touch(useCounts);
});
on<{ guild_id: string; role_id: string }>("GUILD_ROLE_DELETE", ({ guild_id, role_id }) => {
  loaded.delete(`${guild_id}:${role_id}`);
  const guilds = useCounts.getState().guilds;
  const current = guilds.get(guild_id);
  if (!current?.values.has(role_id)) return;
  const values = new Map(current.values);
  values.delete(role_id);
  guilds.set(guild_id, { ...current, values });
  touch(useCounts);
});

export function useRoleCounts(guildId: string) {
  return useCounts((s) => s.guilds.get(guildId)?.values);
}

function canRead(guildId: string) {
  const guild = getGuild(guildId);
  return !!guild && isJoinedGuild(guildId) && canViewGuildContent(guildId) && !!getMember(guildId, getCurrentUserId()) &&
    (can(Permissions.MANAGE_GUILD, guild) || can(Permissions.MANAGE_ROLES, guild));
}

function invalid(): never {
  throw new Error(t("4sILBU"));
}

export async function loadRoleCounts(guildId: string, allowed = () => canRead(guildId)) {
  const session = privatePanelSession(allowed);
  session.assertCurrent();
  const previous = useCounts.getState().guilds.get(guildId);
  if (previous && Date.now() - previous.at < 120_000) return;
  const request = pending.get(guildId);
  if (request) return request;
  const result = session.request<Record<string, number>>("GET", `/guilds/${guildId}/roles/member-counts`).then((body) => {
    if (pending.get(guildId) !== result) return;
    session.assertCurrent();
    if (!body || typeof body !== "object" || Array.isArray(body)) invalid();
    const values = new Map<string, number>();
    for (const [id, count] of Object.entries(body)) {
      if (!snowflake(id) || !Number.isSafeInteger(count) || count < 0) invalid();
      values.set(id, count);
    }
    const latest = useCounts.getState().guilds.get(guildId);
    if (latest && latest !== previous) {
      for (const [id, count] of latest.values) if (!previous?.values.has(id) && !values.has(id)) values.set(id, count);
    }
    useCounts.getState().guilds.set(guildId, { at: Date.now(), values });
    touch(useCounts);
  });
  pending.set(guildId, result);
  try { await result; }
  finally { if (pending.get(guildId) === result) pending.delete(guildId); }
}

export async function loadRoleMembers(guildId: string, roleId: string, mounted: () => boolean, allowed = () => canRead(guildId)) {
  const session = privatePanelSession(() => mounted() && allowed() && roleId !== guildId && !!getRole(guildId, roleId));
  session.assertCurrent();
  const key = `${guildId}:${roleId}`;
  if (Date.now() - (loaded.get(key) ?? -Infinity) < 10_000) return;
  const ids = await roleMemberIds(session, guildId, roleId);
  loaded.set(key, Date.now());
  requestMembers(guildId, ids);
}

export async function roleMemberIds(session: PrivatePanelSession, guildId: string, roleId: string) {
  const ids = await session.request<string[]>("GET", `/guilds/${guildId}/roles/${roleId}/member-ids`);
  if (!Array.isArray(ids) || ids.length > 100 || !ids.every(snowflake) || new Set(ids).size !== ids.length) invalid();
  session.assertCurrent();
  return ids;
}

export function refreshRoleCounts(guildId: string, roleId: string) {
  loaded.delete(`${guildId}:${roleId}`);
  pending.delete(guildId);
  const current = useCounts.getState().guilds.get(guildId);
  if (current) current.at = -Infinity;
  return loadRoleCounts(guildId);
}

function apply(guildId: string, roleId: string, members: StoredMember[], add: boolean) {
  batch(() => {
    for (const before of members) {
      const id = before.user_id;
      if (getMember(guildId, id) !== before || (id === getCurrentUserId() && add)) continue;
      const roles = add ? [...before.roles, roleId] : before.roles.filter((r) => r !== roleId);
      emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: id, roles });
    }
    loaded.delete(`${guildId}:${roleId}`);
    pending.delete(guildId);
    const counts = useCounts.getState().guilds.get(guildId);
    const count = counts?.values.get(roleId);
    if (counts && count != null) {
      const values = new Map(counts.values);
      values.set(roleId, Math.max(0, count + (add ? members.length : -members.length)));
      useCounts.getState().guilds.set(guildId, { ...counts, values });
      touch(useCounts);
    }
  });
}

function mutation(guildId: string, role: Role, members: StoredMember[], add: boolean, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && !getRolePreview(guildId) && canRead(guildId) && getRole(guildId, role.id) === role);
  function check() {
    if (role.managed || !getRoleAccess(guildId)?.canEdit(role) || members.some((member) => getMember(guildId, member.user_id) !== member ||
      !snowflake(member.user_id) || member.roles.includes(role.id) === add)) throw new Error(t("RW4lJz"));
  }
  session.assertCurrent();
  check();
  return { session, check };
}

export async function changeRoleMember(guildId: string, role: Role, userId: string, add: boolean, mounted = () => true) {
  const member = getMember(guildId, userId);
  if (!member) throw new Error(t("RW4lJz"));
  const targets = [member];
  const { session, check } = mutation(guildId, role, targets, add, mounted);
  await session.request(add ? "PUT" : "DELETE", `/guilds/${guildId}/members/${userId}/roles/${role.id}`, undefined, undefined, check);
  session.assertCurrent();
  apply(guildId, role.id, targets, add);
}

export async function addRoleMembers(guildId: string, role: Role, selected: readonly string[], mounted: () => boolean) {
  if (!selected.length || selected.length > MAX_ROLE_ADDITIONS || new Set(selected).size !== selected.length) invalid();
  const members = selected.map((id) => getMember(guildId, id) ?? invalid());
  const { session, check } = mutation(guildId, role, members, true, mounted);
  const ids = members.map((m) => m.user_id);
  const result = await session.request<Record<string, Member>>("PATCH", `/guilds/${guildId}/roles/${role.id}/members`, { member_ids: ids }, undefined, check);
  session.assertCurrent();
  if (!result || typeof result !== "object" || Array.isArray(result)) invalid();
  for (const [id, member] of Object.entries(result)) {
    if (!ids.includes(id) || member?.user?.id !== id || (member.user_id != null && member.user_id !== id) ||
      (member.guild_id != null && member.guild_id !== guildId) || !Array.isArray(member.roles) || !member.roles.includes(role.id)) invalid();
  }
  const added = members.filter((m) => Object.hasOwn(result, m.user_id));
  apply(guildId, role.id, added, true);
  return ids.filter((id) => !Object.hasOwn(result, id));
}
