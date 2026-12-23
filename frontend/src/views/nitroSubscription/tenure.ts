import type { MessageKey } from "@/i18n";

interface TenureBadge { id: string; months: number; name: MessageKey; nitroName: MessageKey; asset: string }
const badge = (months: number, name: MessageKey, nitroName: MessageKey, asset: string): TenureBadge =>
  ({ id: `premium_tenure_${months}_month_v2`, months, name, nitroName, asset });
export const tenureBadges: readonly TenureBadge[] = [
  badge(1, "LR1C0a", "tx9Fvw", "242f4d0069d97414.svg"), badge(3, "rI1/3H", "xJNb5C", "a28ccbd2a55e8413.svg"),
  badge(6, "VkhVKS", "4scBFY", "45bb84c5fd852085.svg"), badge(12, "gzUfNS", "83Jw2B", "d343a0b3439e81d1.svg"),
  badge(24, "fuwTPm", "vRSCKv", "bb018f1613e8d528.svg"), badge(36, "qNhNk4", "mV86tk", "11a893d07ab86fe4.svg"),
  badge(60, "wvX+eD", "WcsLxW", "2801bd9ef48c1d87.svg"), badge(72, "/menIw", "Z/qgMK", "c20bd44dcc3b5ecb.svg"),
];

const DAY = 86_400_000;
function milestone(since: number, months: number): number {
  const date = new Date(since), day = date.getDate();
  date.setMonth(date.getMonth() + months + 1, 0);
  date.setDate(Math.min(day, date.getDate()));
  return date.getTime() + DAY;
}

export function tenureProgress(premiumSince: string | number, now = Date.now()) {
  const since = typeof premiumSince === "number" ? premiumSince : Date.parse(premiumSince);
  const earned = tenureBadges.findLast((item) => milestone(since, item.months) <= now);
  const next = tenureBadges.find((item) => milestone(since, item.months) > now);
  return { earned, next, days: Math.max(Math.floor((now - since) / DAY), 0), daysToNext: next && Math.max(0, Math.floor((milestone(since, next.months) - now) / DAY)) };
}

const HOUR = 3_600_000;
export function recentTenure(premiumSince: string | null | undefined, now = Date.now()) {
  const since = Date.parse(premiumSince ?? "");
  if (Number.isNaN(since)) return;
  const reached = (months: number) => {
    const date = new Date(since);
    date.setMonth(date.getMonth() + months);
    return date.getTime() + 30 * HOUR;
  };
  const index = tenureBadges.findLastIndex(({ months }) => reached(months) < now);
  const current = tenureBadges[index];
  if (current && now - reached(current.months) < 7 * DAY) return { current, previous: index > 0 ? tenureBadges[index - 1] : undefined };
}
