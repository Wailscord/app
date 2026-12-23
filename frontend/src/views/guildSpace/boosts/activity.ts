import { snowflake, timestampFromId } from "@/utils/snowflake";

export interface AppliedBoost {
  id: string;
  guild_id: string;
  user_id?: string;
  user?: { id: string; username: string } | null;
  ended: boolean;
  ends_at?: string | null;
}

export type BoostActivity = {
  id: string;
  userId: string;
  username?: string;
  timestamp: number;
} & ({ phase: "gave" | "expired" } | { phase: "expiring"; end: number });

const warningPeriod = 3 * 24 * 60 * 60 * 1000;
export function boostActivity(guildId: string, rows: readonly AppliedBoost[], now: number): BoostActivity[] {
  const events: BoostActivity[] = [];
  for (const row of rows) {
    const userId = row.user?.id ?? row.user_id;
    if (row.guild_id !== guildId || !snowflake(row.id) || !snowflake(userId)) continue;
    const end = row.ends_at ? Date.parse(row.ends_at) : NaN;
    const event = { id: row.id, userId, username: row.user?.username };
    if (row.ended || end <= now) {
      events.push({ ...event, phase: "expired", timestamp: Number.isFinite(end) ? end : timestampFromId(row.id) });
    } else if (end - now <= warningPeriod) {
      events.push({ ...event, phase: "expiring", timestamp: end - warningPeriod, end });
    } else {
      events.push({ ...event, phase: "gave", timestamp: timestampFromId(row.id) });
    }
  }
  return events.sort((a, b) => b.timestamp - a.timestamp);
}
