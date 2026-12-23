import { userSearchTerms, VIEW_BANS } from "@/discord/memberSearch";
import type { User } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { compareIds, snowflake } from "@/utils/snowflake";
import { canViewGuildContent } from "../channelAccess";
import { getGuild, isJoinedGuild, isUnavailable } from "../guild";
import { can, computePermissions } from "../permission";
import { getRolePreview } from "../rolePreview";
import { api } from "./messages";
import { privatePanelSession } from "./privatePanelSession";

export interface GuildBan {
  user: User;
  reason: string | null;
}

export interface AuditChange {
  key: string;
  old_value?: unknown;
  new_value?: unknown;
}

export interface AuditOptions {
  id?: string;
  type?: string;
  role_name?: string;
  channel_id?: string;
  member_id?: string;
  application_id?: string;
  integration_type?: string;
  count?: string;
  unique_count?: string;
  unique_overflow?: string;
  members_removed?: string;
  delete_member_days?: string;
  status?: string;
  event_exception_id?: string;
  auto_moderation_rule_name?: string;
  auto_moderation_rule_trigger_type?: string;
}

export interface AuditEntry {
  id: string;
  action_type: number;
  user_id: string | null;
  target_id: string | null;
  reason?: string | null;
  changes?: AuditChange[];
  options?: AuditOptions;
}

type NamedTarget = { id: string; name: string };

export interface AuditResponse {
  audit_log_entries: AuditEntry[];
  users: User[];
  threads?: NamedTarget[];
  webhooks?: NamedTarget[];
  integrations?: (NamedTarget & { application?: { id: string } | null })[];
  guild_scheduled_events?: NamedTarget[];
  auto_moderation_rules?: NamedTarget[];
  application_commands?: (NamedTarget & { type?: number; name_localized?: string | null })[];
}

export interface AuditSource {
  users: Map<string, User>;
  names: Map<string, string>;
}
export type AuditPage = AuditSource & { entries: AuditEntry[]; more: boolean };
export type AuditFilter = { userId?: string; action?: number };
export type ModerationPage<T> = { rows: T[]; next?: string };

const AUDIT_PAGE = 50;

function requirePermission(guildId: string, permission: bigint) {
  if (isUnavailable(guildId) || !can(permission, getGuild(guildId))) throw new Error(t("RW4lJz"));
}

export function validUser(user: User) {
  return snowflake(user?.id) && typeof user.username === "string" && (user.global_name == null || typeof user.global_name === "string") &&
    (user.avatar == null || typeof user.avatar === "string");
}

function validEntry(entry: AuditEntry) {
  if (!snowflake(entry?.id) || !Number.isInteger(entry.action_type)) return false;
  if (entry.user_id != null && !snowflake(entry.user_id)) return false;
  if (entry.target_id != null && typeof entry.target_id !== "string") return false;
  if (entry.options?.channel_id != null && !snowflake(entry.options.channel_id)) return false;
  if (entry.reason != null && typeof entry.reason !== "string") return false;
  return entry.changes == null || (Array.isArray(entry.changes) && entry.changes.every((change) => typeof change?.key === "string"));
}

const BAN_BATCH = 1000;
const SEARCH_LIMIT = 10;

export function canReadBans(id: string) {
  const guild = getGuild(id);
  return !!guild && snowflake(id) && isJoinedGuild(id) && canViewGuildContent(id) && !getRolePreview(id) &&
    (computePermissions(guild) & VIEW_BANS) !== 0n;
}

function requireBanAccess(id: string) {
  if (!canReadBans(id)) throw new Error(t("RW4lJz"));
}

function validBan(ban: GuildBan) {
  return validUser(ban?.user) && (ban.reason == null || typeof ban.reason === "string");
}

export async function fetchGuildBans(guildId: string, after?: string): Promise<ModerationPage<GuildBan>> {
  requireBanAccess(guildId);
  if (after !== undefined && !snowflake(after)) throw new Error(t("4sILBU"));
  const rows = await api<GuildBan[]>("GET", `/guilds/${guildId}/bans`, undefined, { limit: [String(BAN_BATCH)], ...(after && { after: [after] }) });
  requireBanAccess(guildId);
  if (!Array.isArray(rows) || rows.length > BAN_BATCH || rows.some((ban, i) => !validBan(ban) ||
    compareIds(ban.user.id, i ? rows[i - 1].user.id : after) <= 0)) throw new Error(t("4sILBU"));
  return { rows, next: rows.length === BAN_BATCH ? rows[BAN_BATCH - 1].user.id : undefined };
}

export function banSearch(text: string) {
  const { names, ids } = userSearchTerms(text);
  const query = names[0];
  const lower = query?.toLowerCase();
  return { query, ids, matches: ({ user }: GuildBan) => ids.includes(user.id) ||
    (lower !== undefined && (user.username.toLowerCase().includes(lower) || user.global_name?.toLowerCase().includes(lower) === true)) };
}

export async function searchGuildBans(guildId: string, search: ReturnType<typeof banSearch>) {
  requireBanAccess(guildId);
  const { query, ids } = search;
  if (query && query.length > 32 && (query.length > 64 || Array.from(query).length > 32)) throw new Error(t("7wPxFB"));
  if ((!query && !ids.length) || ids.length > SEARCH_LIMIT || !ids.every(snowflake)) throw new Error(t("4l5wd2"));
  const rows = await api<GuildBan[]>("GET", `/guilds/${guildId}/bans/search`, undefined, {
    limit: [String(SEARCH_LIMIT)], ...(query && { query: [query] }), ...(ids.length && { user_ids: ids }),
  });
  requireBanAccess(guildId);
  if (!Array.isArray(rows) || rows.length > SEARCH_LIMIT || !rows.every(validBan)) throw new Error(t("4sILBU"));
  return rows;
}

export async function revokeBan(guildId: string, userId: string, current: () => boolean): Promise<void> {
  if (!snowflake(userId)) throw new Error(t("30mdIx"));
  const session = privatePanelSession(() => canReadBans(guildId) && can(Permissions.BAN_MEMBERS, getGuild(guildId)));
  await session.request("DELETE", `/guilds/${guildId}/bans/${userId}`, undefined, undefined, () => {
    if (!current()) throw new DOMException("Ban selection changed", "AbortError");
  });
}

export async function fetchAuditLog(guildId: string, { userId, action }: AuditFilter = {}, before?: string): Promise<AuditPage> {
  requirePermission(guildId, Permissions.VIEW_AUDIT_LOG);
  const result = await api<AuditResponse>("GET", `/guilds/${guildId}/audit-logs`, undefined, {
    limit: [String(AUDIT_PAGE)], ...(before && { before: [before] }), ...(userId && { user_id: [userId] }), ...(action != null && { action_type: [String(action)] }),
  });
  requirePermission(guildId, Permissions.VIEW_AUDIT_LOG);
  return auditPage(result, before);
}

function targetNames(result: AuditResponse) {
  const names = new Map<string, string>();
  for (const group of [result.threads, result.webhooks, result.integrations, result.guild_scheduled_events, result.auto_moderation_rules]) {
    if (!Array.isArray(group)) continue;
    for (const item of group) if (typeof item?.name === "string") names.set(item.id, item.name);
  }
  for (const { name, application } of result.integrations ?? []) if (application) names.set(application.id, name);
  for (const { id, type, name, name_localized } of result.application_commands ?? []) {
    names.set(id, `${type === 1 ? "/\u2060" : ""}${name_localized || name}`);
  }
  return names;
}

export function auditPage(result: AuditResponse, before?: string): AuditPage {
  const entries = result?.audit_log_entries;
  if (!Array.isArray(entries) || entries.length > AUDIT_PAGE || !Array.isArray(result.users) || !result.users.every(validUser)) throw new Error(t("4sILBU"));
  let previous = before;
  for (const entry of entries) {
    if (!validEntry(entry) || (previous && compareIds(entry.id, previous) >= 0)) throw new Error(t("4sILBU"));
    previous = entry.id;
  }
  return { entries, users: new Map(result.users.map((user) => [user.id, user])), names: targetNames(result), more: entries.length === AUDIT_PAGE };
}
