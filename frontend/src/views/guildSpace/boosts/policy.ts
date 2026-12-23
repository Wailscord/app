import type { BoostSlot } from "./model";
import type { MessageKey } from "@/i18n/keys";

export interface SubscriptionItem { id?: string; plan_id: string; quantity: number }
export interface BoostSubscription {
  user_id: string;
  id: string; type: number; status: number; currency: string; payment_source_id?: string | null; payment_gateway?: number | null;
  current_period_start: string; current_period_end: string; items: SubscriptionItem[];
  renewal_mutations?: { items: SubscriptionItem[] } | null;
  pause_reason?: number | null;
}
export const boostSKU = "590663762298667008";
export const boostPlanIds: Readonly<Record<string, true>> = { "590665532894740483": true, "590665538238152709": true, "944037355453415424": true, "944037391444738048": true };
const premiumPlanSKUs: Readonly<Record<string, string>> = {
  "978380692553465866": "978380684370378762", "1024422698568122368": "978380684370378762",
  "511651871736201216": "521846918637420545", "511651876987469824": "521846918637420545",
  "511651880837840896": "521847234246082599", "511651885459963904": "521847234246082599",
  "642251038925127690": "521847234246082599", "944037208325619722": "521847234246082599", "1432523012455792640": "521847234246082599",
  "511651856145973248": "521842865731534868", "511651860671627264": "521842865731534868",
};
const discountedPlans: Readonly<Record<string, true>> = {
  "511651880837840896": true, "511651885459963904": true, "642251038925127690": true, "944037208325619722": true,
  "1432523012455792640": true, "511651856145973248": true, "511651860671627264": true,
};
export function boostPlanSKU(planId: string): string | undefined { return boostPlanIds[planId] ? boostSKU : premiumPlanSKUs[planId]; }
export function hasBoostDiscount(items: readonly SubscriptionItem[]): boolean {
  const premium = items.find((item) => premiumPlanSKUs[item.plan_id] != null);
  return premium != null && discountedPlans[premium.plan_id] === true;
}
export function ownedBoostSubscription<T extends BoostSubscription>(subscriptions: readonly T[], account: string): T | null {
  return subscriptions.find((item) => item.user_id === account && item.type === 1 && item.status !== 0 && item.status !== 4) ?? null;
}
export function boostSubscriptionEligibility(subscription: BoostSubscription | null): "apple" | "google" | "paused" | "renewal" | null {
  if (!subscription) return null;
  if (subscription.payment_gateway === 3 || subscription.payment_gateway === 9) return "apple";
  if (subscription.payment_gateway === 4) return "google";
  if ((subscription.status === 8 || subscription.status === 9) && !(subscription.status === 8 && (subscription.pause_reason === 3 || subscription.pause_reason === 4))) return "paused";
  if (subscription.renewal_mutations) return "renewal";
  return null;
}
export function boostSubscriptionItems(subscription: BoostSubscription | null, plan: { id: string }, quantity: number): SubscriptionItem[] {
  const current = subscription?.items ?? [];
  const previous = subscription?.status === 3 ? 0 : boostQuantity(current);
  const items = current.filter((item) => !boostPlanIds[item.plan_id]);
  const existing = current.find((item) => item.plan_id === plan.id);
  return [...items, { ...(existing?.id ? { id: existing.id } : {}), plan_id: plan.id, quantity: previous + quantity }];
}
export function adjustedBoostItems(subscription: BoostSubscription, plan: { id: string }, change: number): SubscriptionItem[] {
  const next = subscription.renewal_mutations?.items ?? subscription.items;
  const current = subscription.status === 3 ? 0 : boostQuantity(next);
  const quantity = current + change;
  if (quantity < 0) throw new RangeError("No Server Boost is left to cancel");
  const items: SubscriptionItem[] = next.filter((item) => item.plan_id !== plan.id);
  if (quantity) items.push({ plan_id: plan.id, quantity });
  return items.map((item) => ({ ...subscription.items.find((old) => old.plan_id === item.plan_id), ...item }));
}
export function boostQuantity(items: readonly SubscriptionItem[]): number {
  return items.find((item) => boostPlanIds[item.plan_id])?.quantity ?? 0;
}
const planNameKeys: Readonly<Record<string, MessageKey>> = { "590665532894740483": "h80cx/", "590665538238152709": "ZHkls0", "944037355453415424": "EZHHB6", "944037391444738048": "X2KDO2" };
export function boostPlanNameKey(planId: string): MessageKey {
  const key = planNameKeys[planId];
  if (!key) throw new RangeError("Unsupported Server Boost plan");
  return key;
}
export interface BoostAllocation {
  existingSlotIds: string[];
  baselineSlotIds: string[];
  purchasedQuantity: number;
}
export function sameBoostAllocation(left: BoostAllocation, right: BoostAllocation): boolean {
  return left.purchasedQuantity === right.purchasedQuantity &&
    left.existingSlotIds.length === right.existingSlotIds.length && left.existingSlotIds.every((id) => right.existingSlotIds.includes(id)) &&
    left.baselineSlotIds.length === right.baselineSlotIds.length && left.baselineSlotIds.every((id) => right.baselineSlotIds.includes(id));
}
export function purchasedBoostSlotIds(allocation: BoostAllocation, slots: readonly BoostSlot[], subscriptionId: string): string[] | null {
  const created = slots.filter((slot) => slot.subscription_id === subscriptionId && !allocation.baselineSlotIds.includes(slot.id));
  if (created.length !== allocation.purchasedQuantity) return null;
  return [...allocation.existingSlotIds, ...created.map((slot) => slot.id)];
}
export function boostSlotsAssigned(slots: readonly BoostSlot[], ids: readonly string[], guildId: string): boolean {
  return ids.length > 0 && ids.every((id) => slots.some((slot) => slot.id === id && slot.premium_guild_subscription?.guild_id === guildId && slot.premium_guild_subscription.ended !== true));
}
