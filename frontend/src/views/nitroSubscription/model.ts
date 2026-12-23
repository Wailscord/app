import { t, type MessageKey } from "@/i18n";
import { boostPlanIds, boostQuantity, type BoostSubscription, type SubscriptionItem } from "@/views/guildSpace/boosts/policy";
import { externalSubscription, type InvoicePreview } from "@/views/billing/data";
import { nitroPlanNames, nitroPlanTier } from "@/views/billing/planNames";

const DAY = 86_400_000;
export const SubscriptionStatus = { UNPAID: 0, ACTIVE: 1, PAST_DUE: 2, CANCELED: 3, ENDED: 4, ACCOUNT_HOLD: 6, BILLING_RETRY: 7, PAUSED: 8, PAUSE_PENDING: 9 } as const;
export const PauseReason = { USER: 2, FRACTIONAL: 3, DEFERRED: 4, TEMPORARY_BAN: 5 } as const;
export type NitroTier = "basic" | "classic" | "nitro";

export interface NitroSubscription extends BoostSubscription {
  renewal_mutations?: { items: SubscriptionItem[]; payment_gateway_plan_id?: string | null } | null;
  created_at?: string;
  canceled_at?: string | null;
  trial_id?: string | null;
  trial_ends_at?: string | null;
  pause_ends_at?: string | null;
  metadata?: Record<string, unknown> | null;
  payment_gateway_plan_id?: string | null;
  latest_invoice?: { status: number; tax_inclusive?: boolean } | null;
}

const squadPlan = "1432523012455792640", yearlyBoost = "590665538238152709";
export const isNitroPlan = (planId: string) => nitroPlanTier([{ plan_id: planId }]) !== undefined;
export const isSquadPlan = (planId: string | undefined) => planId === squadPlan;
export const tierNames: Readonly<Record<NitroTier, MessageKey>> = { basic: "t9uG/o", classic: "FSOz78", nitro: "lG6a5x" };
const nonePlans = new Set(["628379151761408000", "628381571568631808", "944265614527037440", "944265636643602432"]);

export function planName(planId: string): string {
  if (isSquadPlan(planId)) return t("8bPDtb", { premiumGroupProductName: t("aFBQ3d") });
  return t(nitroPlanNames[planId] ?? "jdPblk");
}

export const premiumItem = (items: readonly SubscriptionItem[]) => items.find((item) => isNitroPlan(item.plan_id));
export function planItem(subscription: NitroSubscription): SubscriptionItem | undefined { return premiumItem(subscription.items); }
export function planTier(subscription: NitroSubscription): NitroTier | undefined {
  const tier = nitroPlanTier(subscription.items);
  return tier && (tier === 3 ? "basic" : tier === 1 ? "classic" : "nitro");
}
export const boostOnly = (subscription: NitroSubscription) => !planItem(subscription) && boostQuantity(subscription.items) > 0;
const renewalPlan = (subscription: NitroSubscription) => subscription.renewal_mutations && premiumItem(subscription.renewal_mutations.items);

export function isCanceled(subscription: NitroSubscription): boolean {
  if (subscription.status === SubscriptionStatus.CANCELED) return true;
  return subscription.renewal_mutations != null && !externalSubscription(subscription.payment_gateway) && !renewalPlan(subscription) && planItem(subscription) != null;
}
export function boostsCanceled(subscription: NitroSubscription): boolean {
  if (subscription.status === SubscriptionStatus.CANCELED) return true;
  const renewal = subscription.renewal_mutations;
  return !externalSubscription(subscription.payment_gateway) && renewal != null && boostQuantity(subscription.items) > 0 && boostQuantity(renewal.items) === 0;
}
export function pendingPlanChange(subscription: NitroSubscription): string | undefined {
  const next = renewalPlan(subscription)?.plan_id;
  return next && next !== planItem(subscription)?.plan_id && !nonePlans.has(next) ? next : undefined;
}
function externalPlanName(items: readonly SubscriptionItem[]): string | undefined {
  const plan = premiumItem(items)?.plan_id, boost = items.find((item) => boostPlanIds[item.plan_id]);
  const premiumDescription = plan && !nonePlans.has(plan) ? planName(plan) : undefined;
  const premiumGuildDescription = boost && t(boost.plan_id === yearlyBoost ? "H4KPuV" : "Pi5yMJ", { num: boost.quantity });
  return premiumDescription && premiumGuildDescription ? t("FN5T9r", { premiumDescription, premiumGuildDescription }) : premiumDescription ?? premiumGuildDescription;
}
export function pendingPlanName(subscription: NitroSubscription): string | undefined {
  const { renewal_mutations: renewal, payment_gateway_plan_id: current } = subscription;
  if (renewal && externalSubscription(subscription.payment_gateway) && (renewal.payment_gateway_plan_id ?? null) !== (current ?? null)) {
    return externalPlanName(renewal.items);
  }
  const next = pendingPlanChange(subscription);
  return next && planName(next);
}
export function switchBlocked(subscription: NitroSubscription): { reason?: MessageKey } | undefined {
  if (subscription.trial_ends_at) return { reason: "a9Mdb3" };
  if (subscription.renewal_mutations) return { reason: pendingPlanChange(subscription) ? "0rzJ4J" : "9dLQ0/" };
  if (subscription.status === SubscriptionStatus.PAST_DUE) return {};
}

export const pausedForCredit = (subscription: NitroSubscription) => subscription.status === SubscriptionStatus.PAUSED &&
  (subscription.pause_reason === PauseReason.FRACTIONAL || subscription.pause_reason === PauseReason.DEFERRED);

export const pauseDurations = [30, 60, 90] as const;
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;
export function availablePauses(subscription: NitroSubscription): number[] {
  if (subscription.status !== SubscriptionStatus.PAUSED) return [...pauseDurations];
  if (!subscription.pause_ends_at) return [];
  const used = Math.round(daysBetween(subscription.current_period_start, subscription.pause_ends_at));
  return pauseDurations.filter((days) => days > used);
}
export function pauseLength(subscription: NitroSubscription): number | undefined {
  return subscription.pause_ends_at ? Math.trunc(daysBetween(subscription.current_period_end, subscription.pause_ends_at)) : undefined;
}

function metadataDate(subscription: NitroSubscription, name: string): Date | undefined {
  const value = subscription.metadata?.[name];
  const date = typeof value === "string" ? new Date(value) : undefined;
  return date && Number.isFinite(date.getTime()) ? date : undefined;
}
export function gracePeriodEnd(subscription: NitroSubscription): Date {
  const gateway = subscription.payment_gateway;
  const apple = gateway === 3 || gateway === 6 || gateway === 9;
  const known = apple ? metadataDate(subscription, "apple_grace_period_expires_date") :
    gateway === 4 ? metadataDate(subscription, "google_grace_period_expires_date") : metadataDate(subscription, "grace_period_expires_date");
  const days = apple ? 28 : gateway === 4 || subscription.payment_source_id ? 30 : 3;
  return known ?? new Date(Date.parse(subscription.current_period_start) + days * DAY);
}
export const holdEnd = (subscription: NitroSubscription) =>
  new Date(Date.parse(subscription.current_period_start) + (subscription.status === SubscriptionStatus.BILLING_RETRY ? 7 : 30) * DAY);

export const gatewayName = (gateway: number | null | undefined) => gateway === 4 ? "Google" : "Apple";
export function gatewayLinks(gateway: number | null | undefined) {
  return gateway === 4 ? { manage: "https://play.google.com/store/account/subscriptions", payment: "https://play.google.com/store/paymentmethods" }
    : { manage: "https://support.apple.com/HT202039", payment: "https://support.apple.com/HT201266" };
}

export function invoiceAmount(invoice: InvoicePreview, plans: "nitro" | "boost"): number | undefined {
  return invoice.invoice_items?.find(({ subscription_plan_id: id }) => id != null && (plans === "boost" ? boostPlanIds[id] : isNitroPlan(id)))?.amount;
}
