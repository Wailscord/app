import type { Member, User } from "./types";
import { Permissions as P } from "@/utils/permissions";
import { idFromTimestamp } from "@/utils/snowflake";

export const MEMBER_DIRECTORY = P.MANAGE_GUILD | P.MANAGE_ROLES | P.KICK_MEMBERS | P.BAN_MEMBERS | P.MODERATE_MEMBERS | P.MANAGE_NICKNAMES;
export const VIEW_BANS = P.BAN_MEMBERS | P.VIEW_AUDIT_LOG;
export const PAGE_SIZES = [12, 25, 50, 100] as const;
export type PageSize = typeof PAGE_SIZES[number];
export type MemberOrder = 1 | 2 | 3 | 4;
export type Signal = "dm" | "timeout" | "spam" | "quarantine";
export const DM_WINDOW = 2 * 86_400_000;

export interface DateRange { preset: number; after: number; before?: number }
export interface MemberFilters {
  query: string;
  roles: string[];
  signals: Signal[];
  joined?: DateRange;
  created?: DateRange;
  source?: number;
  invite?: string;
  sort?: MemberOrder;
}
export interface MemberHit {
  member: Member & { user: User };
  join_source_type?: number | null;
  source_invite_code?: string | null;
  integration_type?: string | null;
  inviter_id?: string | null;
  join_source_channel_id?: string | null;
  join_source_application_id?: string | null;
}
export interface MemberCursor { guild_joined_at: number; user_id: string }
interface Range<T> { gte: T; lte?: T }
interface Signals {
  unusual_dm_activity_until?: { range: Range<number> };
  communication_disabled_until?: { range: Range<number> };
  unusual_account_activity?: true;
  automod_quarantined_username?: true;
}
export type MemberQuery = {
  or_query: { safety_signals?: Signals };
  and_query: {
    usernames?: { or_query: string[] };
    user_id?: { or_query?: string[]; range?: Range<string> };
    role_ids?: { and_query: string[] };
    guild_joined_at?: { range: Range<number> };
    join_source_type?: { or_query: number[] };
    source_invite_code?: { or_query: string[] };
  };
  sort?: MemberOrder;
  limit: number;
  after?: MemberCursor;
};

export function userSearchTerms(text: string) {
  const names: string[] = [], ids: string[] = [];
  for (const token of text.split(",")) {
    const part = token.trim();
    if (part) (/^\d{17,19}$/.test(part) ? ids : names).push(part);
  }
  return { names, ids };
}

export function memberQuery(filters: MemberFilters, size: PageSize, now: number): MemberQuery {
  const and: MemberQuery["and_query"] = {};
  const query: MemberQuery = { or_query: {}, and_query: and, limit: Math.max(5 * size, 250) };
  const { query: text, signals, roles, joined, created, source, invite, sort } = filters;
  if (text.trim().length > 1) {
    const { names, ids } = userSearchTerms(text);
    if (names.length) and.usernames = { or_query: names };
    if (ids.length) and.user_id = { or_query: ids };
  }
  if (roles.length) and.role_ids = { and_query: roles };
  if (joined) and.guild_joined_at = { range: { gte: joined.after, lte: joined.before } };
  if (created) and.user_id = { ...and.user_id, range: { gte: idFromTimestamp(created.after),
    lte: created.before === undefined ? undefined : idFromTimestamp(created.before) } };
  if (source != null) and.join_source_type = { or_query: [source] };
  if (invite) and.source_invite_code = { or_query: [invite] };
  if (signals.length) {
    const any: Signals = {};
    if (signals.includes("dm")) any.unusual_dm_activity_until = { range: { gte: now - DM_WINDOW } };
    if (signals.includes("timeout")) any.communication_disabled_until = { range: { gte: now } };
    if (signals.includes("spam")) any.unusual_account_activity = true;
    if (signals.includes("quarantine")) any.automod_quarantined_username = true;
    query.or_query.safety_signals = any;
  }
  if (sort) query.sort = sort;
  return query;
}
