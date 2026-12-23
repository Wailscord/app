import type { Member, User } from "@/discord/types";
import { t } from "@/i18n";
import { compareIds, snowflake } from "@/utils/snowflake";
import { occurrenceFor } from "../eventRecurrence";
import { getGuildEvent, type EventRSVP, type ScheduledEvent } from "../events";
import { getCurrentUserId, getUser } from "../user";
import { canViewEvent } from "./events";
import { api } from "./messages";

export interface EventMember {
  guild_scheduled_event_id: string;
  user: User | Pick<User, "id">;
  member?: Member | null;
}

interface MemberRow extends Partial<EventRSVP> {
  user?: User;
  member?: Member | null;
}

const limit = 100;

export async function loadEventMembers(guildId: string, eventId: string, after?: string, occurrenceId?: string) {
  const account = getCurrentUserId();
  const event = getGuildEvent(guildId, eventId);
  function checkAccess(current: ScheduledEvent | undefined) {
    if (!account || getCurrentUserId() !== account || !current || current.channel_id !== event?.channel_id || !canViewEvent(current) ||
      (occurrenceId != null && occurrenceFor(current, occurrenceId)?.canceled !== false)) {
      throw new Error(t("Pj7Xrv"));
    }
  }

  checkAccess(event);
  const query: Record<string, string[]> = { limit: [String(limit)], with_member: ["true"] };
  if (after) query.after = [after];
  const path = `/guilds/${guildId}/scheduled-events/${eventId}`;
  const [base, overrides] = await Promise.all([
    api<MemberRow[]>("GET", `${path}/users`, undefined, query),
    occurrenceId == null ? undefined : api<MemberRow[]>("GET", `${path}/${occurrenceId}/users`, undefined, query),
  ]);
  checkAccess(getGuildEvent(guildId, eventId));

  const rows = new Map<string, MemberRow>();
  let next: string | undefined;
  function merge(page: MemberRow[], exceptionId?: string) {
    let last: string | undefined;
    for (const row of page) {
      const id = row.user_id ?? row.user?.id ?? row.member?.user?.id ?? row.member?.user_id;
      if (!snowflake(id) || row.guild_scheduled_event_id !== eventId || (row.guild_id != null && row.guild_id !== guildId) ||
        (row.guild_scheduled_event_exception_id != null && row.guild_scheduled_event_exception_id !== exceptionId) ||
        (row.user != null && row.user.id !== id) || (row.member?.user != null && row.member.user.id !== id) ||
        (row.member?.user_id != null && row.member.user_id !== id)) throw new Error(t("obChXk"));
      if (compareIds(id, after) <= 0) continue;
      if (compareIds(id, last) > 0) last = id;
      if (exceptionId && row.response === 0) rows.delete(id);
      else if (!rows.has(id)) rows.set(id, row);
    }
    if (page.length === limit && last && (!next || compareIds(last, next) < 0)) next = last;
  }
  merge(base);
  if (overrides) merge(overrides, occurrenceId);

  const members: EventMember[] = [];
  for (const [id, row] of rows) {
    if (next && compareIds(id, next) > 0) continue;
    const user = row.user ?? row.member?.user ?? getUser(id) ?? { id };
    members.push({ guild_scheduled_event_id: eventId, user, member: row.member });
  }
  if (overrides) members.sort((a, b) => compareIds(a.user.id, b.user.id));
  if (members.length > limit) {
    members.length = limit;
    next = members[limit - 1].user.id;
  }
  return { members, next };
}
