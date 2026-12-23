import { t } from "@/i18n";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { snowflake } from "@/utils/snowflake";
import { externalSubscription } from "../billing/data";
import { creditHours, nitroApplication } from "../guildSpace/boosts/manageData";
import { boostPlanIds } from "../guildSpace/boosts/policy";
import { nitroPlanTier } from "../billing/planNames";
import { planItem, SubscriptionStatus, type NitroSubscription } from "../nitroSubscription/model";
import { planMonths } from "../nitroSubscription/planMonths";

export interface NitroEntitlement {
  id: string; sku_id: string; type: number; consumed?: boolean; parent_id?: string | null; starts_at?: string | null; ends_at?: string | null;
  source_type?: number | null; gifter_user_id?: string | null; subscription_plan?: { id: string } | null;
}
export interface CreditGroup { key: string; planId: string; gifterId?: string; ids: string[] }
export type CreditedSubscription = Pick<NitroSubscription, "status" | "items" | "currency" | "current_period_end" | "pause_ends_at" | "payment_gateway" | "renewal_mutations">;

const HOUR = 3_600_000;
const partOfMonth = 11, giftSubscriptionGrant = 14, reverseTrial = 4;
const monthlyBoostPlans = new Set(["590665532894740483", "944037355453415424", "944037391444738048"]);
const byId = (a: string, b: string) => a.length - b.length || (a < b ? -1 : Number(a > b));

export async function loadNitroCredits(session: PrivatePanelSession): Promise<NitroEntitlement[]> {
  const rows = await session.request<NitroEntitlement[]>("GET", `/users/@me/applications/${nitroApplication}/entitlements`, undefined, { exclude_consumed: ["true"] });
  return rows.filter((row) => snowflake(row.id) && !row.consumed);
}

export function creditGroups(entitlements: readonly NitroEntitlement[]): CreditGroup[] {
  const plans = new Map<string, CreditGroup>(), gifts = new Map<string, CreditGroup>();
  for (const { id, subscription_plan: plan, parent_id: parent, source_type: source, gifter_user_id: gifterId } of entitlements) {
    if (!plan || !parent || !((planMonths(plan.id) ?? 12) < 12) && !monthlyBoostPlans.has(plan.id)) continue;
    const gift = gifterId && source === giftSubscriptionGrant;
    const key = gift ? `${gifterId}:${plan.id}` : plan.id, groups = gift ? gifts : plans;
    const group = groups.get(key);
    if (group) group.ids.push(id);
    else groups.set(key, { key, planId: plan.id, ids: [id], ...(gift && { gifterId }) });
  }
  const sent = [...gifts.values()];
  for (const group of sent) group.ids.sort(byId);
  return [...[...plans.values()].sort((a, b) => byId(a.planId, b.planId)), ...sent.sort((a, b) => byId(a.ids[0], b.ids[0]))];
}

export function nextCredits(entitlements: readonly NitroEntitlement[], months: number, now = Date.now()): Set<string> {
  const used = new Map<string, number>(), next = new Set<string>();
  const usable = entitlements.filter((row) => row.subscription_plan && row.parent_id && !(row.starts_at && Date.parse(row.starts_at) > now) && !(row.ends_at && Date.parse(row.ends_at) < now));
  for (const { id, sku_id: sku } of usable.toSorted((a, b) => byId(a.id, b.id))) {
    const count = used.get(sku) ?? 0;
    if (count < months) { next.add(id); used.set(sku, count + 1); }
  }
  return next;
}

export interface PartialNitro { active: boolean; paused: boolean; storedHours: number; end: number; currentId?: string; currentStart?: number; currentEnd?: number }

export function partialNitro(entitlements: readonly NitroEntitlement[], subscription: CreditedSubscription | undefined, onReverseTrial = false, now = Date.now()): PartialNitro {
  const storedHours = entitlements.reduce((hours, row) => hours + (creditHours[row.sku_id] ?? 0), 0);
  const current = entitlements.filter((row) => row.type === partOfMonth && row.starts_at && row.ends_at && Date.parse(row.ends_at) >= now && !(onReverseTrial && row.source_type === reverseTrial))
    .reduce<NitroEntitlement | undefined>((last, row) => !last || Date.parse(row.ends_at ?? "") > Date.parse(last.ends_at ?? "") ? row : last, undefined);
  const currentEnd = current?.ends_at ? Date.parse(current.ends_at) : undefined;
  return { active: !!current, paused: !!current && subscription?.status === SubscriptionStatus.PAUSED, storedHours, end: (currentEnd ?? now) + storedHours * HOUR,
    currentId: current?.id, currentStart: current?.starts_at ? Date.parse(current.starts_at) : undefined, currentEnd };
}

export function roundedTime(ms: number): { days: number; hours: number; minutes: number } {
  const total = Math.ceil(ms / 60_000);
  const days = Math.floor(total / 1440), rest = total % 60;
  const hours = Math.floor(total % 1440 / 60);
  if (days) return { days: hours ? days + 1 : days, hours: 0, minutes: 0 };
  const rounded = rest > 45 ? hours + 1 : hours;
  if (hours && rounded > 11) return { days: 1, hours: 0, minutes: 0 };
  return rounded ? { days: 0, hours: rounded, minutes: 0 } : { days: 0, hours: 0, minutes: rest };
}

export function timeLeft(ms: number): string {
  const { days, hours, minutes } = roundedTime(ms);
  return days ? t("fYmirx", { days }) : hours ? t("C3RO+g", { hours }) : t("r77oHc", { minutes });
}

interface CreditNote { group: CreditGroup; subscription?: CreditedSubscription; next: Set<string>; storedHours: number; squad: boolean; freePremium: boolean; planName: string }
export function creditNote({ group, subscription, next, storedHours, squad, freePremium, planName }: CreditNote): string | undefined {
  if (boostPlanIds[group.planId] || freePremium || externalSubscription(subscription?.payment_gateway)) return;
  if (squad) return t("5asczk");
  const current = subscription && planItem(subscription as NitroSubscription);
  if (!subscription || !current || nitroPlanTier([current]) !== nitroPlanTier([{ plan_id: group.planId }])) return t("eNXZ5O", { planName });
  if (!group.ids.some((id) => next.has(id))) return;
  const renews = subscription.status === SubscriptionStatus.PAUSED && subscription.pause_ends_at ? subscription.pause_ends_at : subscription.current_period_end;
  return t("5CNRRA", { date: new Date(Date.parse(renews) + storedHours * HOUR) });
}
