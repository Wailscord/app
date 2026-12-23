import { compareIds, snowflake, timestampFromId } from "@/utils/snowflake";
import { canUseProjects } from "@/stores/projectAccess";

export interface Project {
  id: string;
  name: string;
  owner_user_id: string;
  guild_id?: string;
  preview_guild_id?: string;
  application_id?: string;
  preview_application_id?: string;
  install_scope: "user" | "guild";
  flags: number;
  has_full_access: boolean;
  updated_at?: string;
  supported_surfaces: readonly number[];
  preview_supported_surfaces: readonly number[];
  running: boolean;
  unread: boolean;
  owned: boolean;
  participating: boolean;
}

export function projectGuild(p: Project) {
  return p.install_scope === "guild" ? p.guild_id ?? p.preview_guild_id : undefined;
}

export function canPinApp(p: Project) {
  if (!p.owned || p.install_scope !== "user" || (p.flags & 8)) return false;
  const supported = (n: number) => n === 1 || n === 2 || n === 8;
  return p.supported_surfaces.some(supported) || p.preview_supported_surfaces.some(supported);
}

const surfaces = (v: unknown) => Array.isArray(v) ? v.filter((n): n is number => Number.isSafeInteger(n)) : [];

export function projectSummary(value: unknown, account: string, mentions: ReadonlyMap<string, number>, scope?: string): Project | undefined {
  if (!value || typeof value !== "object") return;
  const row = value as Partial<Project>;
  const { id, name, owner_user_id, install_scope, guild_id, preview_guild_id, application_id, preview_application_id } = row;
  if (!snowflake(id) || !snowflake(owner_user_id) || typeof name !== "string" || !name.trim() ||
    install_scope !== "user" && install_scope !== "guild" || guild_id != null && !snowflake(guild_id) ||
    preview_guild_id != null && !snowflake(preview_guild_id) || application_id != null && !snowflake(application_id) ||
    preview_application_id != null && !snowflake(preview_application_id)) return;
  const guild = install_scope === "guild" ? guild_id ?? preview_guild_id : undefined;
  if (install_scope === "guild" && (!guild || !canUseProjects(guild)) || scope != null && guild !== scope) return;
  const owned = owner_user_id === account, participating = mentions.has(id), flags = row.flags ?? 0;
  if (!Number.isSafeInteger(flags) || flags < 0 || flags > 0xffffffff) return;
  if (!owned) {
    if (row.has_full_access !== true || !participating && !scope) return;
    if (guild && (!guild_id || !(flags & 1))) return;
  }
  return {
    id, name, owner_user_id, install_scope, guild_id: guild_id ?? undefined, preview_guild_id: preview_guild_id ?? undefined,
    application_id: application_id ?? undefined, preview_application_id: preview_application_id ?? undefined,
    flags, has_full_access: row.has_full_access === true, owned, participating, running: row.running === true,
    unread: (mentions.get(id) ?? 0) > 0, updated_at: typeof row.updated_at === "string" ? row.updated_at : undefined,
    supported_surfaces: surfaces(row.supported_surfaces), preview_supported_surfaces: surfaces(row.preview_supported_surfaces),
  };
}

export function byRecent(a: Project, b: Project) {
  return projectTime(b) - projectTime(a) || compareIds(b.id, a.id);
}

export function projectTime(p: Project) {
  return Math.max(timestampFromId(p.id), p.updated_at && Date.parse(p.updated_at) || 0);
}
