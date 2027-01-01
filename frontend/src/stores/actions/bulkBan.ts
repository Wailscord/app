import type { Member } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { defineStore, touch } from "../core";
import { on } from "../dispatcher";
import { getGuild, getRoles } from "../guild";
import { getMember } from "../member";
import { can } from "../permission";
import { getRolePreview } from "../rolePreview";
import { getCurrentUserId } from "../user";
import { api } from "./messages";

const NONE: ReadonlySet<string> = new Set();
const useBulkBans = defineStore(() => ({ v: 0, selected: new Map<string, ReadonlySet<string>>(), pending: new Set<string>() }));
const state = useBulkBans.getState;

export const useSelectedMembers = (guildId: string) => useBulkBans((s) => s.selected.get(guildId) ?? NONE);
export const getSelectedMembers = (guildId: string) => state().selected.get(guildId) ?? NONE;
export const useBulkBanPending = (guildId: string) => useBulkBans((s) => s.pending.has(guildId));

export function selectMembers(guildId: string, ids: Iterable<string>) {
  const selected = new Set(ids);
  if (selected.size) state().selected.set(guildId, selected);
  else state().selected.delete(guildId);
  touch(useBulkBans);
}

export function canBulkBan(guildId: string) {
  const guild = getGuild(guildId);
  return can(Permissions.MANAGE_GUILD, guild) && can(Permissions.BAN_MEMBERS, guild);
}

export function canBanListed(guildId: string, id: string, roleIds: Member["roles"]) {
  const guild = getGuild(guildId), me = getCurrentUserId();
  if (!guild || !me || id === me || id === guild.owner_id) return false;
  if (guild.owner_id === me && !getRolePreview(guildId)) return true;
  const roles = getRoles(guildId);
  const top = (ids: readonly string[]) => Math.max(0, ...ids.map((role) => roles.get(role)?.position ?? 0));
  return top(getRolePreview(guildId)?.roleIds ?? getMember(guildId, me)?.roles ?? []) > top(roleIds);
}

function finish(guildId: string) {
  state().pending.delete(guildId);
  state().selected.delete(guildId);
  touch(useBulkBans);
}

export async function banMembers(guildId: string, ids: readonly string[], deleteMessageSeconds: number, reason: string) {
  if (!canBulkBan(guildId) || !ids.length || !ids.every(snowflake)) throw new DOMException("Cannot ban these members", "AbortError");
  state().pending.add(guildId);
  touch(useBulkBans);
  try {
    await api("POST", `/guilds/${guildId}/bulk-ban/v2`, { user_ids: ids, delete_message_seconds: deleteMessageSeconds }, undefined, { auditLogReason: reason });
  } catch (error) {
    finish(guildId);
    throw error;
  }
}

on<{ guild_id: string }>("GUILD_BULK_BAN_UPDATE", ({ guild_id }) => finish(guild_id));
on<{ id: string }>("GUILD_DELETE", ({ id }) => finish(id));
on(["READY", "LOGOUT"], () => useBulkBans.setState({ selected: new Map(), pending: new Set() }));
