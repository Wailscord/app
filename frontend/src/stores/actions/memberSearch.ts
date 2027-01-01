import { memberQuery, type MemberCursor, type MemberFilters, type MemberHit, type PageSize } from "@/discord/memberSearch";
import type { Member } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getGuild, getRole } from "../guild";
import { canSearchMembers } from "../memberSafety";
import { can } from "../permission";
import { requestInSession } from "./messages";
import { privatePanelSession } from "./privatePanelSession";

interface SearchResponse {
  guild_id: string;
  members: MemberHit[];
  total_result_count: number;
  page_result_count: number;
  retry_after?: number;
}

export interface MemberPage {
  rows: MemberHit[];
  total: number;
}

export interface MemberSearch {
  (page: number, signal: AbortSignal, indexing: () => void): Promise<MemberPage>;
  update(userId: string, member?: Partial<Member>): boolean;
}

function waitForIndex(seconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cancel = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, 1000 * seconds);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

function checkPage(data: SearchResponse, guild: string, limit: number, after?: MemberCursor) {
  const { members, guild_id, page_result_count, total_result_count } = data;
  if (guild_id !== guild || !Array.isArray(members) || members.length > limit || page_result_count !== members.length ||
    !Number.isSafeInteger(total_result_count) || total_result_count < members.length) throw new Error("Invalid member page");
  const seen = new Set<string>();
  for (const row of members) {
    const m = row?.member, user = m?.user;
    if (!snowflake(user?.id) || typeof user.username !== "string" || user.id === after?.user_id || seen.has(user.id) ||
      (m.guild_id != null && m.guild_id !== guild) || (m.user_id != null && m.user_id !== user.id) ||
      !Array.isArray(m.roles) || !m.roles.every(snowflake) || (m.joined_at !== null && !Number.isFinite(Date.parse(m.joined_at)))) {
      throw new Error("Invalid member result");
    }
    seen.add(user.id);
  }
}

function readableRows(members: MemberHit[], text: string, manager: boolean, showCodes: boolean) {
  const rows = text.length === 1 ? members.filter(({ member }) =>
    [member.nick, member.user.username, member.user.global_name].some((name) => name?.toLowerCase().includes(text))) : members;
  for (const row of rows) {
    if (!row.join_source_type && row.source_invite_code) row.join_source_type = 5;
    if (!manager || !showCodes) delete row.source_invite_code;
    if (!manager) {
      delete row.join_source_type;
      delete row.inviter_id;
      delete row.join_source_channel_id;
      delete row.join_source_application_id;
    }
  }
  return rows;
}

function indexDelay(delay: unknown, attempt: number) {
  if (attempt >= 3 || typeof delay !== "number" || !Number.isFinite(delay) || delay < 0 || delay > 2147483) throw new Error("Member index unavailable");
  return delay;
}

export function openMemberSearch(guildId: string, filters: MemberFilters, size: PageSize, showCodes: boolean): MemberSearch {
  const query = memberQuery(filters, size, Date.now());
  const text = filters.query.trim().toLowerCase();
  const manager = can(Permissions.MANAGE_GUILD, getGuild(guildId));
  const privileged = !!(filters.invite || filters.source || filters.joined || filters.created);
  const session = privatePanelSession(() => canSearchMembers(guildId) &&
    can(Permissions.MANAGE_GUILD, getGuild(guildId)) === manager && (!privileged || manager) && (!filters.invite || showCodes) &&
    filters.roles.every((id) => id !== guildId && !!getRole(guildId, id)));
  const chunks = new Map<number, MemberHit[]>();
  const cursors = new Map<number, MemberCursor>();
  let total = 0;

  async function load(index: number, signal: AbortSignal, indexing: () => void) {
    const cached = chunks.get(index);
    if (cached) return cached;
    const after = cursors.get(index);
    if (index && !after) throw new Error("No member cursor");
    const body = after ? { ...query, after } : query;
    for (let attempt = 0; ; attempt++) {
      session.assertCurrent();
      const response = await requestInSession<SearchResponse>("POST", `/guilds/${guildId}/members-search`, body, undefined, undefined, signal);
      signal.throwIfAborted();
      session.assertCurrent();
      const data = response.body;
      if (response.status === 202) {
        const delay = indexDelay(data?.retry_after, attempt);
        indexing();
        await waitForIndex(delay, signal);
        continue;
      }
      if (response.status !== 200 || !data) throw new Error("Unexpected member search response");
      checkPage(data, guildId, query.limit, after);
      const rows = readableRows(data.members, text, manager, showCodes);
      const last = rows.at(-1)?.member;
      total = rows.length < query.limit || text.length === 1 ? index * query.limit + rows.length : data.total_result_count;
      if (total > (index + 1) * query.limit) {
        if (!last?.joined_at) throw new Error("Missing member cursor date");
        cursors.set(index + 1, { guild_joined_at: Date.parse(last.joined_at), user_id: last.user.id });
      }
      if (chunks.size >= 2) {
        for (const key of chunks.keys()) if (Math.abs(index - key) > 1) chunks.delete(key);
      }
      chunks.set(index, rows);
      return rows;
    }
  }

  async function read(page: number, signal: AbortSignal, indexing: () => void): Promise<MemberPage> {
    session.assertCurrent();
    signal.throwIfAborted();
    const start = page * size, i = Math.floor(start / query.limit), offset = start % query.limit;
    const first = await load(i, signal, indexing);
    const rows = first.slice(offset, offset + size);
    if (rows.length < size && start + rows.length < total) {
      const next = await load(i + 1, signal, indexing);
      rows.push(...next.slice(0, size - rows.length));
    }
    signal.throwIfAborted();
    session.assertCurrent();
    return { rows, total };
  }

  function update(userId: string, member?: Partial<Member>) {
    for (const [index, rows] of chunks) {
      const at = rows.findIndex((row) => row.member.user.id === userId);
      if (at < 0) continue;
      const row = rows[at], old = row.member;
      if (member) chunks.set(index, rows.with(at, { ...row, member: { ...old, ...member, user: { ...old.user, ...member.user } } }));
      else {
        chunks.set(index, rows.toSpliced(at, 1));
        total--;
      }
      return true;
    }
    return false;
  }
  return Object.assign(read, { update });
}
