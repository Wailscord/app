import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { api } from "@/stores/actions/messages";
import { t } from "@/i18n";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import { itemsPrice } from "@/views/guildSpace/boosts/itemsPrice";
import { boostPlanSKU, boostQuantity, boostSKU, hasBoostDiscount, type SubscriptionItem } from "@/views/guildSpace/boosts/policy";
import { externalSubscription, purchaseFields, type InvoicePreview, type PaymentSource, type SubscriptionPlan } from "@/views/billing/data";
import { prepareSavedPayment } from "@/views/billing/provider";
import { isCanceled, isNitroPlan, pausedForCredit, planItem, premiumItem, SubscriptionStatus, type NitroSubscription } from "./model";
import type { ActiveDiscount } from "./text";
import { surveyAction } from "@/stores/surveys";

export const nitroMonthly = "511651880837840896";
const root = "/users/@me/billing";
const subscriptionPath = (subscription: NitroSubscription) => `${root}/subscriptions/${subscription.id}`;

export interface UserDiscountOffer {
  id: string; discount_id: string; user_id: string; expires_at?: string | null; applied_at?: string | null; is_generic?: boolean;
  discount: { id: string; amount: number; plan_ids: string[]; user_usage_limit_interval: 1 | 2 | 3 | 4; user_usage_limit_interval_count: number };
}
export interface OpenInvoice extends InvoicePreview { id: string }
export interface NitroMembership {
  subscription: NitroSubscription; renewal: InvoicePreview; renewalWithCredit: InvoicePreview; openInvoice?: OpenInvoice;
  sources: PaymentSource[]; plans: BoostPlan[]; plan: BoostPlan; discount?: ActiveDiscount;
}

const discounts: Readonly<Record<string, readonly [number, number]>> = {
  "1204865493622587392": [30, 1], "1215346678383509504": [30, 1], "1552063009336066098": [10, 1], "1552063020560154694": [50, 1],
  "1204867673024888832": [30, 3], "1150904354090532864": [30, 3], "1199128659810582528": [30, 3], "1215366184820539392": [40, 1],
  "1565485890367913984": [40, 1], "1223380890109870080": [20, 1], "1223319122125783040": [25, 1], "1503844767820152833": [20, 12],
  "1503844767820152834": [30, 12], "1488790996522238054": [40, 1], "1542641936282681344": [30, 1],
};
export function activeDiscount(subscription: NitroSubscription): ActiveDiscount | undefined {
  const { active_discount_id: id, active_discount_expires_at: ends } = subscription.metadata ?? {};
  if (typeof id !== "string" || typeof ends !== "string" || !(Date.parse(ends) > Date.now())) return;
  const known = discounts[id];
  return known && { percent: known[0], months: known[1] };
}

export function previewRenewal(session: PrivatePanelSession, subscription: NitroSubscription, options: Record<string, unknown> = {}) {
  return session.request<InvoicePreview>("PATCH", `${subscriptionPath(subscription)}/preview`, { renewal: true, ...options });
}

export async function loadPlans(session: PrivatePanelSession, items: readonly SubscriptionItem[], sourceId?: string | null) {
  const skus = new Set(["521847234246082599", "978380684370378762", boostSKU, ...items.map((item) => boostPlanSKU(item.plan_id)).filter((sku) => sku !== undefined)]);
  const query = sourceId ? { payment_source_id: [sourceId] } : undefined;
  return (await Promise.all([...skus].map((sku) => session.request<BoostPlan[]>("GET", `/store/published-listings/skus/${sku}/subscription-plans`, undefined, query)))).flat();
}

export async function loadNitroMembership(session: PrivatePanelSession, subscription: NitroSubscription): Promise<NitroMembership> {
  const pastDue = subscription.status === SubscriptionStatus.PAST_DUE && !externalSubscription(subscription.payment_gateway);
  const [renewal, renewalWithCredit, invoices, sources, plans] = await Promise.all([
    previewRenewal(session, subscription), previewRenewal(session, subscription, { apply_entitlements: true }),
    pastDue ? session.request<OpenInvoice | OpenInvoice[]>("GET", `${subscriptionPath(subscription)}/invoices`) : undefined,
    session.request<PaymentSource[]>("GET", `${root}/payment-sources`), loadPlans(session, subscription.items, subscription.payment_source_id),
  ]);
  const item = planItem(subscription) ?? subscription.items[0];
  const plan = plans.find((candidate) => candidate.id === item?.plan_id);
  if (!plan) throw new Error(t("teWe5G"));
  return { subscription, renewal, renewalWithCredit, openInvoice: Array.isArray(invoices) ? invoices[0] : invoices, sources, plans, plan, discount: activeDiscount(subscription) };
}

export function planPrice(membership: Pick<NitroMembership, "plans" | "subscription">, planId: string, discounted = false) {
  const plan = membership.plans.find((candidate) => candidate.id === planId);
  const { currency, payment_source_id: source } = membership.subscription;
  const prices = plan?.prices?.[discounted ? "3" : "0"];
  return (source ? prices?.payment_source_prices[source]?.find((price) => price.currency === currency) : undefined)?.amount ??
    prices?.country_prices.prices.find((price) => price.currency === currency)?.amount ?? (plan?.currency === currency ? plan.price : undefined);
}
export function pricedPlan(membership: NitroMembership, planId = membership.plan.id): SubscriptionPlan | undefined {
  const plan = membership.plans.find((candidate) => candidate.id === planId), price = planPrice(membership, planId);
  return plan && price !== undefined ? { ...plan, price, currency: membership.subscription.currency } : plan;
}
export function boostUnitPrice(membership: NitroMembership): number | undefined {
  const item = membership.subscription.items.find((row) => boostQuantity([row]) > 0);
  return item && planPrice(membership, item.plan_id, hasBoostDiscount(membership.subscription.items));
}

type Change = { items?: SubscriptionItem[]; status?: 1; pause_duration?: number; currency?: string; source?: PaymentSource; renewalPrice?: { amount: number; currency: string } };
const nextItems = (subscription: NitroSubscription) => subscription.renewal_mutations?.items ?? subscription.items;

async function update(session: PrivatePanelSession, membership: NitroMembership, change: Change): Promise<NitroSubscription> {
  const { subscription, plans } = membership;
  const { source, renewalPrice, ...body } = change;
  const currency = change.currency ?? subscription.currency;
  const payment = source && await prepareSavedPayment(null, session.account, source, true, session.assertCurrent);
  const renewal = renewalPrice ?? itemsPrice(change.items ?? subscription.items, plans, currency, subscription.payment_source_id);
  const updated = await api<NitroSubscription>("PATCH", subscriptionPath(subscription), {
    ...body, payment_source_token: null, ...(source && { payment_source_id: source.id, currency, ...payment }), load_id: crypto.randomUUID(), ...purchaseFields(),
    expected_invoice_price: { amount: 0, currency }, expected_renewal_price: renewal,
  }, undefined, undefined, undefined, session.assertCurrent);
  session.assertCurrent();
  return updated;
}

const endsNow = new Set<number>([SubscriptionStatus.PAST_DUE, SubscriptionStatus.PAUSED, SubscriptionStatus.BILLING_RETRY]);
export const cancelsImmediately = (subscription: NitroSubscription) => endsNow.has(subscription.status);
export const itemsWithoutNitro = (subscription: NitroSubscription) => nextItems(subscription).filter((item) => !isNitroPlan(item.plan_id));

export async function cancelNitro(session: PrivatePanelSession, membership: NitroMembership): Promise<void> {
  const { subscription } = membership;
  if (cancelsImmediately(subscription)) { session.assertCurrent(); await api("DELETE", subscriptionPath(subscription)); }
  else await update(session, membership, { items: itemsWithoutNitro(subscription) });
  surveyAction("nitro_unsubbed");
}
export const pauseNitro = (session: PrivatePanelSession, membership: NitroMembership, days: number) => update(session, membership, { pause_duration: days });
export const resumeNitro = (session: PrivatePanelSession, membership: NitroMembership) => update(session, membership, { status: 1 });
export function resubscribeNitro(session: PrivatePanelSession, membership: NitroMembership) {
  const { subscription } = membership, current = planItem(subscription);
  const items = nextItems(subscription);
  return update(session, membership, { status: 1, items: !current || premiumItem(items) ? items : [...items, current] });
}
export const keepNitroPlan = (session: PrivatePanelSession, membership: NitroMembership) =>
  update(session, membership, { status: 1, items: membership.subscription.items });
export function changeSource(session: PrivatePanelSession, membership: NitroMembership, source: PaymentSource, quote: InvoicePreview) {
  return update(session, membership, { source, currency: quote.currency, renewalPrice: { amount: quote.subtotal, currency: quote.currency } });
}
export function changeCurrency(session: PrivatePanelSession, membership: NitroMembership, quote: InvoicePreview) {
  return update(session, membership, { currency: quote.currency, renewalPrice: { amount: quote.subtotal, currency: quote.currency } });
}

export function churnOfferEligible(subscription: NitroSubscription): boolean {
  return planItem(subscription)?.plan_id === nitroMonthly && !activeDiscount(subscription) && !(subscription.trial_ends_at && Date.parse(subscription.trial_ends_at) > Date.now());
}
export async function churnOffer(session: PrivatePanelSession): Promise<UserDiscountOffer | null> {
  try {
    const { offer } = await session.request<{ offer: UserDiscountOffer | null }>("POST", `${root}/churn-user-offer`);
    return offer ?? null;
  } catch (error) {
    if (error instanceof DOMException) throw error;
    return null;
  }
}
export async function redeemOffer(session: PrivatePanelSession, subscription: NitroSubscription, offer: UserDiscountOffer): Promise<void> {
  session.assertCurrent();
  if (subscription.status === SubscriptionStatus.CANCELED) await api("POST", `${subscriptionPath(subscription)}/reactivation-offers/${offer.id}/redeem`);
  else await api("POST", `${root}/user-offer/redeem`, { user_discount_offer_id: offer.id });
}
export function discountedPrice(membership: NitroMembership, offer: UserDiscountOffer) {
  const full = planPrice(membership, nitroMonthly);
  if (full === undefined) return;
  return { full, discounted: Math.round(full * (1 - offer.discount.amount / 100)) };
}

export async function cancelHelpRegion(session: PrivatePanelSession): Promise<boolean> {
  try {
    const { country_code: country, subdivision_code: region } = await session.request<{ country_code?: string; subdivision_code?: string }>("GET", `${root}/location-info`);
    return country === "US" && region === "CA";
  } catch (error) {
    if (error instanceof DOMException) throw error;
    return false;
  }
}

export function directResubscribe({ subscription, plan, sources, renewal }: NitroMembership): boolean {
  const { currency, payment_source_id: id } = subscription;
  if (!sources.some((source) => source.id === id && !source.invalid)) return false;
  const prices = plan.prices?.["0"];
  const allowed = new Set((id && prices?.payment_source_prices[id]?.length ? prices.payment_source_prices[id] : prices?.country_prices.prices)?.map((price) => price.currency));
  return allowed.size === 1 && allowed.has(currency) && renewal.currency === currency;
}
export const showsAsPaused = (subscription: NitroSubscription) => !isCanceled(subscription) && !pausedForCredit(subscription) &&
  ([SubscriptionStatus.PAUSED, SubscriptionStatus.PAUSE_PENDING, SubscriptionStatus.BILLING_RETRY] as number[]).includes(subscription.status);
