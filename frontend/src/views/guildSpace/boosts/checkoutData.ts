import { t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { squadRole } from "@/stores/actions/billing";
import { getCurrentUser } from "@/stores/user";
import { billingAccess, billingSessionId, purchaseFields, type InvoicePreview, type PaymentSource, type SubscriptionPlan } from "@/views/billing/data";
import { prepareSavedPayment } from "@/views/billing/provider";
import { itemsPrice } from "./itemsPrice";
import { availableBoostSlots, type BoostSlot } from "./model";
import { boostSKU, boostPlanIds, boostPlanSKU, ownedBoostSubscription, boostSubscriptionEligibility, boostQuantity, boostSubscriptionItems, boostSlotsAssigned, sameBoostAllocation, type BoostSubscription, type SubscriptionItem, type BoostAllocation } from "./policy";

function boostBillingAccess(guildId: string | null, account: string, session?: number) {
  billingAccess(guildId, account, session);
  if (guildId !== null && !getCurrentUser()?.verified) throw new Error(t("0LgOKH"));
}
const premiumSKUs = ["978380684370378762", "521846918637420545", "521847234246082599", boostSKU];
export interface PlanPrice { amount: number; currency: string; exponent?: number }
export interface BoostPlan extends SubscriptionPlan {
  name?: string; prices?: Record<string, { country_prices: { prices: PlanPrice[] }; payment_source_prices: Record<string, PlanPrice[]> }>;
}
export interface BoostCheckout {
  guildId: string; account: string; sessionId: number; required: number; quantity: number; slots: BoostSlot[]; allocation: BoostAllocation; baselineSubscriptionIds: string[];
  active: BoostSubscription | null; plans: BoostPlan[]; plan: BoostPlan; items: SubscriptionItem[];
  paymentSources: PaymentSource[]; paymentSourceId: string | null; invoice: InvoicePreview; renewal: InvoicePreview; loadId: string;
  currency?: string;
}
export interface BoostBillingContext { subscriptions: BoostSubscription[]; slots: BoostSlot[]; paymentSources: PaymentSource[]; plans: BoostPlan[] }
export async function loadBoostBilling(guildId: string | null, account: string, paymentSourceId?: string): Promise<BoostBillingContext> {
  const session = billingSessionId();
  boostBillingAccess(guildId, account, session);
  const [subscriptions, slots, paymentSources, planGroups] = await Promise.all([
    api<BoostSubscription[]>("GET", "/users/@me/billing/subscriptions", undefined, { with_gift_subscription: ["true"] }),
    api<BoostSlot[]>("GET", "/users/@me/guilds/premium/subscription-slots"),
    api<PaymentSource[]>("GET", "/users/@me/billing/payment-sources"),
    Promise.all(premiumSKUs.map((id) => api<BoostPlan[]>("GET", `/store/published-listings/skus/${id}/subscription-plans`, undefined,
      paymentSourceId ? { payment_source_id: [paymentSourceId] } : undefined))),
  ]);
  boostBillingAccess(guildId, account, session);
  const plans = planGroups.flat();
  const active = ownedBoostSubscription(subscriptions, account);
  const missingPlan = active?.items.find((item) => { const sku = boostPlanSKU(item.plan_id); return sku != null && !premiumSKUs.includes(sku); });
  const sku = missingPlan && boostPlanSKU(missingPlan.plan_id);
  if (sku) {
    plans.push(...await api<BoostPlan[]>("GET", `/store/published-listings/skus/${sku}/subscription-plans`, undefined,
      paymentSourceId ? { payment_source_id: [paymentSourceId] } : undefined));
    boostBillingAccess(guildId, account, session);
  }
  return { subscriptions: subscriptions.filter((item) => item.user_id === account), slots, paymentSources, plans };
}
export function boostSubscriptionRestriction(subscription: BoostSubscription | null, slots: readonly BoostSlot[] = []): string | null {
  if (squadRole(getCurrentUser()) === "member") return t("5xN/C1", { premiumGroupProductName: t("aFBQ3d") });
  switch (boostSubscriptionEligibility(subscription)) {
    case "apple": return subscription?.payment_gateway === 9 ? t("nv1IqK") : t("/m3Y3s", { paymentGatewayName: "Apple" });
    case "google": return t("/m3Y3s", { paymentGatewayName: "Google" });
    case "paused": return t("mOWsF1");
  }
  if (!subscription || availableBoostSlots(slots).length) return null;
  if (subscription.status === 2) return t("De4Vm6");
  if (subscription.status === 6) return t("JakNQ8");
  const next = subscription.renewal_mutations;
  if (slots.some((slot) => slot.canceled || subscription.status === 3 && slot.subscription_id === subscription.id) || next && boostQuantity(subscription.items) > boostQuantity(next.items)) return t("x25mZR");
  return next ? t("W/bb8f") : null;
}
export function checkoutPlan(context: Pick<BoostBillingContext, "plans">, active: BoostSubscription | null): BoostPlan {
  const baseItem = active?.items.find((item) => !boostPlanIds[item.plan_id]) ?? active?.items[0];
  const base = baseItem && context.plans.find((plan) => plan.id === baseItem.plan_id);
  if (baseItem && !base) throw new Error(t("teWe5G"));
  const plan = context.plans.find((plan) => boostPlanIds[plan.id] && plan.sku_id === boostSKU && plan.interval === (base?.interval ?? 1) && plan.interval_count === (base?.interval_count ?? 1));
  if (!plan) throw new Error(t("teWe5G"));
  return plan;
}
async function previewBoostCheckout(checkout: Omit<BoostCheckout, "invoice" | "renewal">): Promise<BoostCheckout> {
  boostBillingAccess(checkout.guildId, checkout.account, checkout.sessionId);
  const { currency } = checkout;
  const body = { items: checkout.items, payment_source_id: checkout.paymentSourceId, apply_entitlements: true, load_id: checkout.loadId, ...(currency && { currency }) };
  const path = checkout.active ? `/users/@me/billing/subscriptions/${checkout.active.id}/preview` : "/users/@me/billing/subscriptions/preview";
  const [invoice, renewal] = await Promise.all([
    api<InvoicePreview>(checkout.active ? "PATCH" : "POST", path, { ...body, renewal: false }),
    api<InvoicePreview>(checkout.active ? "PATCH" : "POST", path, { ...body, renewal: true, apply_entitlements: false }),
  ]);
  boostBillingAccess(checkout.guildId, checkout.account, checkout.sessionId);
  return { ...checkout, invoice, renewal };
}
export async function prepareBoostCheckout(guildId: string, account: string, required: number, quantity?: number, paymentSourceId?: string, currency?: string): Promise<BoostCheckout> {
  const context = await loadBoostBilling(guildId, account, paymentSourceId);
  const active = ownedBoostSubscription(context.subscriptions, account);
  const restriction = boostSubscriptionRestriction(active, context.slots);
  if (restriction) throw new Error(restriction);
  const plan = checkoutPlan(context, active);
  const sources = context.paymentSources;
  if (active?.payment_source_id && paymentSourceId && active.payment_source_id !== paymentSourceId) throw new Error(t("UdSuwf"));
  const selectedSource = active?.payment_source_id ?? paymentSourceId;
  const source = selectedSource ? sources.find((source) => source.id === selectedSource && !source.invalid) :
    sources.find((source) => source.default && !source.invalid) ?? sources.find((source) => !source.invalid);
  if (selectedSource && !source) throw new Error(t("Tdb5qb"));
  const purchaseQuantity = quantity ?? Math.max(1, required - availableBoostSlots(context.slots).length);
  if (!Number.isInteger(purchaseQuantity) || purchaseQuantity < 1 || purchaseQuantity > 30) throw new Error(t("teWe5G"));
  const allocation = { existingSlotIds: availableBoostSlots(context.slots).map((slot) => slot.id), baselineSlotIds: context.slots.map((slot) => slot.id), purchasedQuantity: purchaseQuantity };
  const checkout = await previewBoostCheckout({ guildId, account, sessionId: billingSessionId(), required, quantity: purchaseQuantity, active, slots: context.slots, allocation, baselineSubscriptionIds: context.subscriptions.map((item) => item.id), plans: context.plans, plan,
    paymentSources: sources, paymentSourceId: source?.id ?? null, items: boostSubscriptionItems(active, plan, purchaseQuantity), loadId: crypto.randomUUID(), currency });
  checkBoostCurrency(checkout);
  return checkout;
}
export class BoostCurrencyChanged extends Error {
  constructor() { super(t("UqJCz6")); }
}
function checkBoostCurrency(checkout: BoostCheckout): void {
  const expected = checkout.currency ?? checkout.active?.currency;
  if (checkout.invoice.currency !== checkout.renewal.currency || expected && expected !== checkout.invoice.currency) throw new BoostCurrencyChanged();
}
export class BoostPriceChanged extends Error {
  constructor(readonly checkout: BoostCheckout) { super(t("UqJCz6")); }
}
export function boostRecurringAmount(checkout: BoostCheckout): number {
  if (!checkout.renewal.invoice_items) return checkout.renewal.subtotal;
  let amount = 0, found = false;
  for (const item of checkout.renewal.invoice_items) {
    if (checkout.items.some((plan) => plan.plan_id === item.subscription_plan_id)) { amount += item.amount; found = true; }
  }
  return found ? amount : checkout.renewal.subtotal;
}
function sameBoostRenewal(left: BoostCheckout, right: BoostCheckout): boolean {
  if (left.renewal.subtotal !== right.renewal.subtotal || boostRecurringAmount(left) !== boostRecurringAmount(right)) return false;
  const a = left.renewal.invoice_items, b = right.renewal.invoice_items;
  if (!a || !b) return a === b;
  return a.length === b.length && a.every((item) => b.some((other) => other.subscription_plan_id === item.subscription_plan_id && other.quantity === item.quantity && other.amount === item.amount));
}
function expectedBoostRenewal(checkout: BoostCheckout): PlanPrice {
  return itemsPrice(checkout.items, checkout.plans, checkout.renewal.currency, checkout.paymentSourceId, checkout.invoice);
}
const purchasing = new Set<string>();
export async function purchaseBoostSubscription(checkout: BoostCheckout, acceptedTerms: boolean, onSubmitting?: () => void): Promise<BoostSubscription> {
  boostBillingAccess(checkout.guildId, checkout.account, checkout.sessionId);
  checkBoostCurrency(checkout);
  if (!acceptedTerms) throw new Error(t("XdvBLS"));
  const lock = checkout.account;
  if (purchasing.has(lock)) throw new Error(t("pfChQr"));
  purchasing.add(lock);
  try {
    const fresh = await prepareBoostCheckout(checkout.guildId, checkout.account, checkout.required, checkout.quantity, checkout.paymentSourceId ?? undefined, checkout.currency);
    const renewalPrice = expectedBoostRenewal(fresh);
    if (fresh.active?.id !== checkout.active?.id || fresh.plan.id !== checkout.plan.id || JSON.stringify(fresh.items) !== JSON.stringify(checkout.items) ||
      fresh.paymentSourceId !== checkout.paymentSourceId || fresh.invoice.total !== checkout.invoice.total || fresh.invoice.currency !== checkout.invoice.currency ||
      fresh.renewal.total !== checkout.renewal.total || fresh.renewal.currency !== checkout.renewal.currency || !sameBoostRenewal(fresh, checkout) ||
      !sameBoostAllocation(fresh.allocation, checkout.allocation) ||
      renewalPrice.amount !== expectedBoostRenewal(checkout).amount) throw new BoostPriceChanged(fresh);
    const source = fresh.paymentSources.find((source) => source.id === fresh.paymentSourceId);
    if (!source || source.invalid || fresh.invoice.checkout_context?.payment_sources?.find((item) => item.id === source.id)?.enabled === false) throw new Error(t("Tdb5qb"));
    const options = await prepareSavedPayment(fresh.guildId, fresh.account, source, fresh.active != null);
    boostBillingAccess(fresh.guildId, fresh.account, checkout.sessionId);
    onSubmitting?.();
    const subscription = await api<BoostSubscription>(fresh.active ? "PATCH" : "POST", fresh.active ? `/users/@me/billing/subscriptions/${fresh.active.id}` : "/users/@me/billing/subscriptions", {
      items: fresh.items, payment_source_id: source.id, ...options, currency: fresh.invoice.currency,
      ...purchaseFields(), load_id: fresh.loadId,
      expected_invoice_price: { amount: fresh.invoice.total, currency: fresh.invoice.currency }, expected_renewal_price: renewalPrice,
    });
    boostBillingAccess(fresh.guildId, fresh.account, checkout.sessionId);
    return subscription;
  } finally { purchasing.delete(lock); }
}
export function boostPurchaseCompleted(subscription: BoostSubscription, checkout: BoostCheckout): boolean {
  const completed = subscription.status === 1 || subscription.status === 8 && (subscription.pause_reason === 3 || subscription.pause_reason === 4);
  return subscription.type === 1 && (!checkout.active || subscription.id === checkout.active.id) && subscription.user_id === checkout.account &&
    subscription.currency === checkout.invoice.currency && subscription.payment_source_id === checkout.paymentSourceId &&
    completed && checkout.items.every((expected) => subscription.items.some((item) => item.plan_id === expected.plan_id && item.quantity === expected.quantity));
}
export async function loadBoostSlots(guildId: string, account: string): Promise<BoostSlot[]> {
  const session = billingSessionId();
  boostBillingAccess(guildId, account, session);
  const slots = await api<BoostSlot[]>("GET", "/users/@me/guilds/premium/subscription-slots");
  boostBillingAccess(guildId, account, session);
  return slots;
}
export async function assignBoostSlots(guildId: string, account: string, ids: readonly string[]): Promise<void> {
  const session = billingSessionId();
  boostBillingAccess(guildId, account, session);
  const slots = await loadBoostSlots(guildId, account);
  const remaining = ids.filter((id) => !boostSlotsAssigned(slots, [id], guildId));
  const available = availableBoostSlots(slots);
  if (!ids.length || new Set(ids).size !== ids.length || remaining.some((id) => !available.some((slot) => slot.id === id))) throw new Error(t("teWe5G"));
  boostBillingAccess(guildId, account, session);
  if (remaining.length) await api("PUT", `/guilds/${guildId}/premium/subscriptions`, { user_premium_guild_subscription_slot_ids: remaining, disable_powerup_auto_apply: true });
  const fresh = await loadBoostSlots(guildId, account);
  boostBillingAccess(guildId, account, session);
  if (!boostSlotsAssigned(fresh, ids, guildId)) throw new Error(t("TfxqUO"));
}
