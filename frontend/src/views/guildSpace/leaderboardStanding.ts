import { t, type MessageKey } from "@/i18n";

const MINUTE = 60_000, DAY = 86_400_000;
export const STAT_LABELS = { 1: "8aHNu0", 2: "ZwDYuP", 3: "JeFo7p" } as const satisfies Record<number, MessageKey>;
export const statName = (stat: number) => t(Object.hasOwn(STAT_LABELS, stat) ? STAT_LABELS[stat as keyof typeof STAT_LABELS] : "btBTIw");

export interface LeaderboardData {
  winning_week?: string | null; winning_stat?: number | null; winning_value?: number | null; winning_streak?: number | null;
  current_leader_week?: string | null; current_leader_stat?: number | null;
}
export interface LeaderboardStanding { kind: "winner" | "streak" | "leader"; stat: string; title: string; detail?: string }

function within(week: string | null | undefined, days: number, now: number) {
  const start = Date.parse(week ?? "");
  return !Number.isNaN(start) && now - start <= days * DAY;
}
function winningDetail({ winning_streak: streak, winning_stat: stat, winning_value: value }: LeaderboardData): string | undefined {
  if ((streak ?? 0) > 1) return t("ZCFDN+", { streakCount: streak });
  if (value == null || !Number.isFinite(value) || value < 0) return;
  if (stat === 1) {
    const total = Math.floor(value / MINUTE), hours = Math.floor(total / 60), minutes = total % 60;
    return hours ? t("GC7N5H", { hours, minutes }) : t("/272et", { minutes });
  }
  return stat === 2 ? t("IXdbVJ", { days: value }) : stat === 3 ? t("/VAMco", { count: value }) : undefined;
}
export function leaderboardStanding(data: LeaderboardData | null | undefined, now = Date.now()): LeaderboardStanding | undefined {
  if (!data) return;
  if (within(data.winning_week, 14, now)) {
    const stat = statName(data.winning_stat ?? 0), streak = (data.winning_streak ?? 0) > 1;
    return { kind: streak ? "streak" : "winner", stat, title: streak ? t("/Z2sDF") : stat, detail: winningDetail(data) };
  }
  if (!within(data.current_leader_week, 8, now)) return;
  const stat = statName(data.current_leader_stat ?? 0);
  return { kind: "leader", stat, title: stat, detail: t("jCZgxQ") };
}
