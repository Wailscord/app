import { api, DiscordAPIError } from "@/stores/actions/messages";
import { t } from "@/i18n";
import { billingAccess, billingSessionId, purchaseFields, type InvoicePreview } from "@/views/billing/data";
import { prepareSavedPayment } from "@/views/billing/provider";
import { checkoutPlan, loadBoostBilling, type BoostPlan } from "./checkoutData";
import { itemsPrice } from "./itemsPrice";
import type { BoostSlot } from "./model";
import { adjustedBoostItems, boostPlanIds, ownedBoostSubscription, type BoostSubscription, type SubscriptionItem } from "./policy";
import { refreshBoostSlots, updateBoostSlot } from "./slots";

export const nitroApplication = "521842831262875670";
export const creditHours: Readonly<Record<string, number>> = { "1271583180566036480": 1, "1298745361602449479": 24, "1333912750274904064": 72 };
const invalidWhilePaused = 100094;

export interface BoostManagement {
  account: string; session: number; subscription: BoostSubscription; plans: BoostPlan[];
  end: Date; paused: boolean;
}

interface Entitlement { sku_id: string; type: number; consumed?: boolean; ends_at?: string | null }
async function creditsEnd(account: string, session: number): Promise<Date> {
  const [active, stored] = await Promise.all([
    api<Entitlement[]>("GET", "/users/@me/entitlements", undefined, { with_sku: ["false"], with_application: ["false"], entitlement_type: ["11"], exclude_ended: ["true"] }),
    api<Entitlement[]>("GET", `/users/@me/applications/${nitroApplication}/entitlements`, undefined, { exclude_consumed: ["true"] }),
  ]);
  billingAccess(null, account, session);
  let end = Date.now();
  for (const item of active) if (item.ends_at) end = Math.max(end, Date.parse(item.ends_at));
  for (const item of stored) if (!item.consumed) end += (creditHours[item.sku_id] ?? 0) * 3600_000;
  return new Date(end);
}

export async function loadBoostManagement(account: string): Promise<BoostManagement> {
  const session = billingSessionId();
  const { subscriptions, plans } = await loadBoostBilling(null, account);
  const subscription = ownedBoostSubscription(subscriptions, account);
  if (!subscription) throw new Error(t("5mlOCW"));
  const paused = subscription.status === 8 && subscription.pause_reason === 3;
  const end = paused ? await creditsEnd(account, session) : new Date(subscription.current_period_end);
  return { account, session, subscription, plans, paused, end };
}

function nextItems({ subscription, plans }: BoostManagement, change: 1 | -1): SubscriptionItem[] {
  const plan = checkoutPlan({ plans }, { ...subscription, items: subscription.renewal_mutations?.items ?? subscription.items });
  return adjustedBoostItems(subscription, plan, change);
}

export interface BoostCancellation { items: SubscriptionItem[]; current: InvoicePreview; renewal: InvoicePreview; change: number; plan: BoostPlan }
export async function previewBoostCancellation(manage: BoostManagement): Promise<BoostCancellation> {
  const { account, session, subscription, plans } = manage;
  billingAccess(null, account, session);
  const items = nextItems(manage, -1);
  const path = `/users/@me/billing/subscriptions/${subscription.id}/preview`;
  const [current, renewal] = await Promise.all([
    api<InvoicePreview>("PATCH", path, { payment_source_id: null, renewal: true, apply_entitlements: false, currency: subscription.currency }),
    api<InvoicePreview>("PATCH", path, { items, payment_source_id: null, renewal: true, apply_entitlements: false }),
  ]);
  billingAccess(null, account, session);
  const base = subscription.items.find((item) => !boostPlanIds[item.plan_id]) ?? subscription.items[0];
  const plan = plans.find((item) => item.id === base.plan_id);
  if (!plan) throw new Error(t("5mlOCW"));
  return { items, current, renewal, plan, change: items.length ? renewal.total - current.total : -current.total };
}

export async function changeBoost(manage: BoostManagement, slotId: string, action: "cancel" | "uncancel", progress: { done?: boolean }): Promise<void> {
  const { account, session, subscription, plans } = manage;
  billingAccess(null, account, session);
  const items = nextItems(manage, action === "cancel" ? -1 : 1);
  const price = itemsPrice(items, plans, subscription.currency, subscription.payment_source_id);
  const payment = await prepareSavedPayment(null, account, undefined, true);
  billingAccess(null, account, session);
  if (!progress.done) {
    const slot = await api<BoostSlot>("POST", `/users/@me/guilds/premium/subscription-slots/${slotId}/${action}`);
    billingAccess(null, account, session);
    progress.done = true;
    updateBoostSlot(slot);
  }
  await api("PATCH", `/users/@me/billing/subscriptions/${subscription.id}`, { ...payment, ...purchaseFields(),
    expected_invoice_price: { amount: 0, currency: subscription.currency }, expected_renewal_price: price, items });
  billingAccess(null, account, session);
  void refreshBoostSlots();
}

export function pausedByCredits(error: unknown): boolean {
  return error instanceof DiscordAPIError && error.code === invalidWhilePaused;
}

export function boostSlotCanceled(slot: BoostSlot, subscription: BoostSubscription | undefined): boolean {
  return slot.canceled || subscription?.id === slot.subscription_id && subscription.status === 3;
}

export async function applyBoosts(account: string, session: number, guildId: string, slots: readonly BoostSlot[], removed: Set<string>): Promise<void> {
  billingAccess(guildId, account, session);
  const now = Date.now();
  if (!slots.length || slots.some((slot) => slot.cooldown_ends_at != null && Date.parse(slot.cooldown_ends_at) >= now)) throw new Error(t("teWe5G"));
  try {
    await Promise.all(slots.map(async ({ premium_guild_subscription: applied }) => {
      if (!applied || removed.has(applied.id)) return;
      await api("DELETE", `/guilds/${applied.guild_id}/premium/subscriptions/${applied.id}`);
      removed.add(applied.id);
    }));
    billingAccess(guildId, account, session);
    await api("PUT", `/guilds/${guildId}/premium/subscriptions`, { user_premium_guild_subscription_slot_ids: slots.map((slot) => slot.id), disable_powerup_auto_apply: false });
    billingAccess(guildId, account, session);
  } finally { void refreshBoostSlots(); }
}
