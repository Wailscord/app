import { t, type MessageKey } from "@/i18n";
import type { UserProfile } from "@/stores/actions/misc";

const DAY = 86_400_000;
const content = "https://cdn.discordapp.com/assets/content/";

interface TenureTier { months: number; name: MessageKey; art: string; large: string }

const tiers: readonly TenureTier[] = [
  { months: 1, name: "tx9Fvw", art: "/assets/242f4d0069d97414.svg", large: "d8df65e0c94fd9d1f5028b4b252710fede2f4059d419d32b6f70f253f0c27999" },
  { months: 3, name: "xJNb5C", art: "/assets/a28ccbd2a55e8413.svg", large: "d0e033cda164abbfc02c39e70afcccb410954ceb63544178608eff0323092ccd" },
  { months: 6, name: "4scBFY", art: "/assets/45bb84c5fd852085.svg", large: "a67846bf44a97eeaf00209a31f30146f2c3685abb207ec89f1aa97404efb7883" },
  { months: 12, name: "83Jw2B", art: "/assets/d343a0b3439e81d1.svg", large: "10b3c17fdd7d4f454e9c2335a94e48f05a1ed9c23e5f48101e5b9895f8055bb7" },
  { months: 24, name: "vRSCKv", art: "/assets/bb018f1613e8d528.svg", large: "1468c2db0e265bed25bdcae7f6fe586a66493cd7c8cf0ca9228dc8b899e22d1b" },
  { months: 36, name: "mV86tk", art: "/assets/11a893d07ab86fe4.svg", large: "5d4f18789f059f49d6bb2519692c96e36479ddac46af90030e6bb0473199f0ed" },
  { months: 60, name: "WcsLxW", art: "/assets/2801bd9ef48c1d87.svg", large: "ecfc2da5e1ee0563dc487d35e1aad74f083dd2f18e5798028ffbc96f255d6840" },
  { months: 72, name: "Z/qgMK", art: "/assets/c20bd44dcc3b5ecb.svg", large: "7fbfa17e5011425252d9ff6c1f286f41560c8acc58cb543b3c895031ffda5289" },
];

export interface Tenure {
  status: "earned" | "upcoming" | "withheld";
  since: Date;
  title: string;
  description?: string;
  art: string;
  icon: string;
  progress?: number;
}

function addMonths(date: Date, months: number): number {
  const out = new Date(date);
  out.setMonth(out.getMonth() + months);
  if (out.getDate() !== date.getDate()) out.setDate(0);
  return out.getTime();
}

const reached = (since: Date, { months }: TenureTier) => addMonths(since, months) + DAY;
export const tenureLabel = (months: number) => months < 12 ? t("erUSmA", { months }) : t("qOdyDe", { years: months / 12 });

function remaining(since: Date, next: TenureTier, now: number): string | undefined {
  const left = Math.max(0, reached(since, next) - now), nextBadgeName = t(next.name);
  const days = Math.floor(left / DAY), months = Math.round(left / (30.44 * DAY));
  if (days <= 30) return t("NEXoaI", { days, nextBadgeName });
  if (months <= 3) return t("KDV8oD", { months, nextBadgeName });
}

export function nitroTenure(profile: Pick<UserProfile, "badges" | "premium_since">, credits: boolean, now = Date.now()): Tenure | undefined {
  const since = new Date(profile.premium_since ?? "");
  if (Number.isNaN(since.getTime())) return;
  const worn = (profile.badges as { id?: unknown }[] | undefined)?.flatMap(({ id }) => {
    const months = typeof id === "string" ? /^premium_tenure_(\d+)_month_v2$/.exec(id)?.[1] : undefined;
    return tiers.find((tier) => tier.months === Number(months)) ?? [];
  }).at(-1);
  const byDate = tiers.findLast((tier) => now >= reached(since, tier));
  const tier = worn ?? byDate;
  if (!tier) {
    const [next] = tiers;
    return { status: "upcoming", since, title: t(next.name), art: next.art, icon: next.art,
      description: t("a1eKDi", { days: Math.max(0, Math.floor((reached(since, next) - now) / DAY)) }), progress: progress(since, next, now) };
  }
  if (!worn && credits) return { status: "withheld", since, title: t(tier.name), art: tier.art, icon: tier.art, description: tenureLabel(tier.months) };
  const next = tiers[tiers.indexOf(tier) + 1];
  return { status: "earned", since, title: t(tier.name), art: `${content}${tier.large}.png`, icon: tier.art,
    description: next && remaining(since, next, now) || tenureLabel(tier.months), progress: next && progress(since, next, now) };
}

function progress(since: Date, next: TenureTier, now: number) {
  const start = since.getTime();
  return Math.max(0, Math.min(1, (now - start - DAY) / (addMonths(since, next.months) - start)));
}
