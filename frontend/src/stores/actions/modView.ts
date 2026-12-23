import type { Message, Role } from "@/discord/types";
import { getGuild, getRoles } from "../guild";
import { isAgeRestrictedChannel } from "../channel";
import { getMember } from "../member";
import { canSearchMembers } from "../memberSafety";
import { getOfficialGuild } from "../officialMessages";
import { can, computePermissions } from "../permission";
import { getCurrentUser, getUser } from "../user";
import { ELEVATED, hasPermission, parsePermissions, Permissions as P, type PermissionName } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { searchHitChannel, type SearchResponse } from "./channels";
import { requestInSession } from "./messages";
import { auditPage, type AuditResponse } from "./moderation";
import { privatePanelSession } from "./privatePanelSession";
import { riskyPermissions, visibleRolePermissions } from "./rolePolicy";

export type ActivityKind = "messages" | "links" | "media";
const media = ["png", "jpg", "webp", "mov", "mp4", "qt", "gif", "mp3", "wav", "flac", "ogg", "opus"];
const kinds = ["messages", "links", "media"] as const;
interface CountTab { total_results: number; messages?: Message[][] | Message[]; results?: Message[][] }
interface CountsResponse { tabs: Record<ActivityKind, CountTab> }
export type ActivityCounts = Record<ActivityKind, number>;
interface JoinInfo {
  user_id: string; join_source_type?: number; source_invite_code?: string; integration_type?: string; inviter_id?: string;
  join_source_channel_id?: string; join_source_application_id?: string;
}
const moderationMask = riskyPermissions.reduce((mask, name) => mask | P[name], ELEVATED | P.MANAGE_WEBHOOKS);

export interface Grant {
  name: PermissionName;
  elevated: boolean;
  moderator: boolean;
  owner: boolean;
  roles: Role[];
}

export function memberGrants(guildId: string, userId: string) {
  const guild = getGuild(guildId), member = getMember(guildId, userId);
  const grants = new Map<PermissionName, Grant>();
  if (!guild || !member || !canSearchMembers(guildId)) return grants;
  const permissions = computePermissions(guild, userId) & visibleRolePermissions(guild, !!getOfficialGuild(guildId));
  const roles = getRoles(guildId);
  const sources: { role: Role; bits: bigint }[] = [];
  for (const id of [...member.roles, guild.id]) {
    const role = roles.get(id);
    if (role) sources.push({ role, bits: parsePermissions(role.permissions) });
  }
  for (const name of Object.keys(P) as PermissionName[]) {
    const bit = P[name];
    if (!hasPermission(permissions, bit)) continue;
    const from = sources.filter(({ bits }) => !!(bits & (bit | P.ADMINISTRATOR))).map(({ role }) => role);
    grants.set(name, { name, roles: from, owner: userId === guild.owner_id, elevated: !!(bit & ELEVATED), moderator: !!(bit & moderationMask) });
  }
  return grants;
}

function filter(kind: ActivityKind, user: string) {
  return { author_id: [user], ...(kind === "media" ? { attachment_extension: media } : kind === "links" ? { has: ["link"] } : {}) };
}

function extract(page: CountTab, limit: number, matches: (hit: Message) => boolean) {
  const messages = page?.messages ?? page?.results;
  if (!Number.isSafeInteger(page?.total_results) || !Array.isArray(messages) || messages.length > limit || page.total_results < messages.length) {
    throw new Error("Invalid activity page");
  }
  const hits: Message[] = [];
  for (const group of messages) {
    const hit = Array.isArray(group) ? group.find((m) => m?.hit === true) ?? (group.length === 1 ? group[0] : null) : group;
    if (!hit || hit.hit === false || !matches(hit)) throw new Error("Activity outside member review");
    hits.push(hit);
  }
  return hits;
}

export function openMemberReview(guildId: string, userId: string, current: () => boolean) {
  const session = privatePanelSession(() => current() && snowflake(userId) && !!getUser(userId) && canSearchMembers(guildId));
  session.assertCurrent();
  const path = `/guilds/${guildId}`;
  const origin = { scope: "guild", id: guildId } as const;
  const manager = () => can(P.MANAGE_GUILD, getGuild(guildId));
  const audit = () => can(P.VIEW_AUDIT_LOG, getGuild(guildId));
  const includeNsfw = () => getCurrentUser()?.nsfw_allowed === true;
  function matches(hit: Message) {
    if (!hit || hit.author?.id !== userId || !snowflake(hit.id)) return false;
    const channel = searchHitChannel(hit, origin);
    return !!channel && (!isAgeRestrictedChannel(channel) || includeNsfw());
  }
  async function counts() {
    const tab = (kind: ActivityKind) => ({ ...filter(kind, userId), limit: 1, cursor: null });
    const response = await session.request<CountsResponse>("POST", `${path}/messages/search/tabs`, {
      tabs: { messages: tab("messages"), links: tab("links"), media: tab("media") },
      track_exact_total_hits: true, include_nsfw: includeNsfw(),
    });
    session.assertCurrent();
    const values: ActivityCounts = { messages: 0, links: 0, media: 0 };
    for (const kind of kinds) {
      const page = response.tabs[kind];
      if (!extract(page, 1, matches).length && page.total_results) throw new Error("Missing member activity sample");
      values[kind] = page.total_results;
    }
    return values;
  }
  async function history(kind: ActivityKind, offset: number, limit: number, signal: AbortSignal) {
    session.assertCurrent();
    const response = await requestInSession<SearchResponse>("GET", `${path}/messages/search`, null, {
      ...filter(kind, userId), include_nsfw: [String(includeNsfw())], offset: [String(offset)], limit: [String(limit)],
    }, undefined, signal);
    signal.throwIfAborted();
    session.assertCurrent();
    if (response.status === 202) {
      const seconds = Number(response.body.retry_after);
      return { status: "indexing" as const, delay: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 5000 };
    }
    return { status: "ok" as const, hits: extract(response.body, limit, matches), total: response.body.total_results };
  }
  async function logs() {
    session.assertCurrent();
    if (!audit()) throw new DOMException("Audit unavailable", "AbortError");
    const result = await session.request<AuditResponse>("GET", `${path}/audit-logs`, undefined, { target_id: [userId], limit: ["50"] });
    session.assertCurrent();
    if (!audit()) throw new DOMException("Audit unavailable", "AbortError");
    const page = auditPage(result);
    if (page.entries.some((entry) => entry.target_id !== userId)) throw new Error("Audit outside member review");
    return page;
  }
  async function source(showCode: boolean) {
    session.assertCurrent();
    if (!manager()) throw new DOMException("Join method unavailable", "AbortError");
    const rows = await session.request<JoinInfo[]>("POST", `${path}/members/supplemental`, { user_ids: [userId] }, undefined, () => {
      if (!manager()) throw new DOMException("Join method unavailable", "AbortError");
    });
    session.assertCurrent();
    if (!manager() || !Array.isArray(rows) || rows.length > 1 || (rows.length === 1 && rows[0]?.user_id !== userId)) {
      throw new Error("Invalid join method");
    }
    const info = rows[0];
    return { join_source_type: info?.join_source_type || (info?.source_invite_code ? 5 : 0), integration_type: info?.integration_type,
      inviter_id: info?.inviter_id, join_source_channel_id: info?.join_source_channel_id, join_source_application_id: info?.join_source_application_id,
      source_invite_code: showCode && typeof info?.source_invite_code === "string" ? info.source_invite_code : undefined };
  }
  return { guildId, userId, origin, counts, history, logs, source, matches, assertCurrent: session.assertCurrent };
}
export type MemberReview = ReturnType<typeof openMemberReview>;
