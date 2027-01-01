import { MEMBER_DIRECTORY, type MemberHit, type MemberQuery } from "@/discord/memberSearch";
import type { User } from "@/discord/types";
import { QUARANTINE_FLAGS } from "@/stores/permission";
import { hasPermission, Permissions } from "@/utils/permissions";
import { compareIds } from "@/utils/snowflake";
import { dispatch } from "../emitter";
import type { GuildFixture } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { guildPermissions, visibleGuild } from "../permissions";
import { iso } from "../util";
import { fail, ok, type Req } from "./core";

function matches(row: MemberHit, { and_query: and, or_query: or = {} }: MemberQuery) {
  const { member: m } = row;
  const user = m.user;
  const names = and.usernames?.or_query, ids = and.user_id?.or_query;
  if ((names || ids) && !ids?.includes(user.id) && !names?.some((part) =>
    [user.username, user.global_name, m.nick].some((name) => name?.toLowerCase().includes(part.toLowerCase())))) return false;
  if (and.role_ids && !and.role_ids.and_query.every((id) => m.roles.includes(id))) return false;
  const age = and.user_id?.range, joined = and.guild_joined_at?.range;
  if (age && (compareIds(user.id, age.gte) < 0 || age.lte && compareIds(user.id, age.lte) > 0)) return false;
  if (joined && (!m.joined_at || Date.parse(m.joined_at) < joined.gte || joined.lte && Date.parse(m.joined_at) > joined.lte)) return false;
  if (and.join_source_type && !and.join_source_type.or_query.includes(row.join_source_type ?? 0)) return false;
  if (and.source_invite_code && !and.source_invite_code.or_query.includes(row.source_invite_code ?? "")) return false;
  const any = or.safety_signals;
  return !any || !!(
    any.communication_disabled_until && m.communication_disabled_until && Date.parse(m.communication_disabled_until) >= any.communication_disabled_until.range.gte ||
    any.unusual_dm_activity_until && typeof m.unusual_dm_activity_until === "string" && Date.parse(m.unusual_dm_activity_until) >= any.unusual_dm_activity_until.range.gte ||
    any.automod_quarantined_username && ((m.flags ?? 0) & QUARANTINE_FLAGS) ||
    any.unusual_account_activity && (((user.public_flags ?? 0) | (user.flags ?? 0)) & (1 << 20))
  );
}

function source(user: User, owner: string) {
  const digit = Number(user.id.at(-1));
  const type = user.bot ? 1 : user.id === owner ? 0 : digit % 2 ? 3 : digit === 4 ? 7 : 5;
  return { join_source_type: type, ...(type !== 3 && type !== 0 && { inviter_id: owner }), ...((type === 5 || type === 7) && { source_invite_code: "lounge" }) };
}

export function supplemental(req: Req, users: Map<string, User>) {
  const guild = visibleGuild(req.params[0]);
  if (!guild || !hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD)) return fail(403, 50013, "Missing Permissions");
  const ids = req.body.user_ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 100) return fail(400, 50035, "Invalid user IDs");
  const selected = new Set(ids);
  const rows = [];
  for (const member of guild.members) {
    const id = member.user_id ?? member.user?.id;
    if (!id || !selected.has(id)) continue;
    const user = member.user ?? users.get(id);
    if (user) rows.push({ user_id: id, ...source(user, guild.properties.owner_id) });
  }
  return ok(rows);
}

const arrivals = new URLSearchParams(globalThis.location?.search).has("arrivals");
const visited = new Set<string>();
function welcomeMembers(guild: GuildFixture, users: Map<string, User>) {
  if (!arrivals || visited.has(guild.id)) return;
  visited.add(guild.id);
  const present = new Set(guild.members.map((member) => member.user_id ?? member.user?.id));
  const joining = [...users.values()].filter(({ id, bot }) => !bot && !present.has(id)).slice(0, 2);
  setTimeout(() => {
    for (const user of joining) {
      const member = { user, user_id: user.id, joined_at: iso(Date.now()), roles: [] };
      guild.members.push(member);
      guild.memberCount++;
      dispatch("GUILD_MEMBER_ADD", { ...member, guild_id: guild.id });
    }
  }, 3000);
}

export function searchMembers(req: Req, users: Map<string, User>) {
  const guild = visibleGuild(req.params[0]);
  const permissions = guild && guildPermissions(guild);
  if (!guild || !permissions || !(permissions & MEMBER_DIRECTORY)) return fail(403, 50013, "Missing Permissions");
  const query = req.body as MemberQuery;
  const { limit, sort = 1, after, and_query: and } = query;
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || !and) return fail(400, 50035, "Invalid search");
  const manager = hasPermission(permissions, Permissions.MANAGE_GUILD);
  if (!manager && (and.guild_joined_at || and.user_id?.range || and.join_source_type || and.source_invite_code)) {
    return fail(403, 50013, "Missing Permissions");
  }
  const results: MemberHit[] = [];
  for (const member of guild.members) {
    const id = member.user_id ?? member.user?.id;
    if (!id) continue;
    const user = member.user ?? users.get(id);
    if (!user) continue;
    const publicUser = id === ME.id ? { id, username: user.username, discriminator: user.discriminator,
      global_name: user.global_name, avatar: user.avatar } : user;
    const row: MemberHit = { member: { ...member, user: publicUser } };
    if (manager) Object.assign(row, source(user, guild.properties.owner_id));
    if (matches(row, query)) results.push(row);
  }
  const dir = sort === 1 || sort === 3 ? -1 : 1;
  const joined = (row: MemberHit) => row.member.joined_at ? Date.parse(row.member.joined_at) : 0;
  results.sort((a, b) => dir * ((sort <= 2 ? joined(a) - joined(b) : 0) || compareIds(a.member.user.id, b.member.user.id)));
  const start = after ? results.findIndex((r) => r.member.user.id === after.user_id && joined(r) === after.guild_joined_at) + 1 : 0;
  if (after && !start) return fail(400, 50035, "Invalid cursor");
  const members = results.slice(start, start + limit);
  welcomeMembers(guild, users);
  return ok({ guild_id: guild.id, members, page_result_count: members.length, total_result_count: results.length });
}
