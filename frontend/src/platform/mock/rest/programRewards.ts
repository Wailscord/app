import type { APIResponse } from "@/platform/types";
import { BOOST_FIXTURE } from "../fixtures/guildBoosts";
import type { InvoicePreview } from "@/views/billing/data";
import { billingPeriodEnd } from "@/views/billing/interval";
import { boostPlanIds, boostSubscriptionEligibility, hasBoostDiscount, ownedBoostSubscription, type SubscriptionItem } from "@/views/guildSpace/boosts/policy";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import type { PendingNitroPayment } from "../fixtures/programRewards";
import { mockPremiumOffer } from "../fixtures/nitroSubscription";
import { ME } from "../fixtures/users";
import { dispatch } from "../emitter";
import type { MockState } from "../state";
import { NOW, iso } from "../util";
import { fail, isRecord, notFound, ok, type Req, type Route } from "./core";
import { savedPaymentInitializationError } from "./paymentSources";
import { mockCreditPays } from "./giftPromotions";
import { startSquad } from "./squad";
import { redeemMockReferral } from "./referrals";
import { mockPaymentId, mockPaymentSecret } from "../paymentIntents";

const personalPlan = (plan: BoostPlan) => plan.sku_id === BOOST_FIXTURE.nitroSKU || plan.sku_id === BOOST_FIXTURE.basicSKU;

function nitroRequest(req: Req, s: MockState): boolean {
  const items = req.body.items;
  if (!Array.isArray(items) || !items.some((item) => isRecord(item) && s.guildBoosts.plans.some((plan) => personalPlan(plan) && plan.id === item.plan_id))) return false;
  const current = s.guildBoosts.subscriptions.find((entry) => entry.id === req.params[0]);
  const boosts = (entries: readonly SubscriptionItem[]) => entries.filter((entry) => boostPlanIds[entry.plan_id]).reduce((total, entry) => total + entry.quantity, 0);
  return boosts(items as SubscriptionItem[]) === boosts(current?.items ?? []);
}
function baseline(s: MockState, id?: string): string | null {
  const subscription = id ? s.guildBoosts.subscriptions.find((entry) => entry.id === id) : undefined;
  return subscription ? JSON.stringify(subscription) : null;
}
function preview(req: Req, s: MockState): { invoice: InvoicePreview; items: SubscriptionItem[]; current: typeof s.guildBoosts.subscriptions[number] | null; recurring: number; offerId?: string } | { error: APIResponse } {
  if (!ME.verified) return { error: fail(403, 50009, "Verify your email address before purchasing Nitro") };
  const owned = ownedBoostSubscription(s.guildBoosts.subscriptions, ME.id);
  const current = req.method === "PATCH" ? s.guildBoosts.subscriptions.find((entry) => entry.id === req.params[0] && entry.user_id === ME.id) : null;
  if (req.method === "PATCH" && (!current || owned?.id !== current.id)) return { error: notFound("Subscription") };
  if (req.method === "POST" && owned) return { error: fail(409, 50035, "You already have an active premium subscription") };
  const blocked = boostSubscriptionEligibility(current ?? null);
  if (blocked && (blocked === "apple" || blocked === "google" || !nitroRequest(req, s))) return { error: fail(400, 50035, "This subscription cannot be updated here") };
  if (current?.payment_source_id && req.body.payment_source_id !== current.payment_source_id) return { error: fail(400, 50035, "The existing subscription payment source is required") };
  const items = req.body.items;
  if (!Array.isArray(items) || !items.length || items.some((item) => !isRecord(item) || typeof item.plan_id !== "string" || !Number.isSafeInteger(item.quantity) || Number(item.quantity) < 1) || new Set(items.map((item) => item.plan_id)).size !== items.length) return { error: fail(400, 50035, "Invalid subscription items") };
  const plans = items.map((item) => s.guildBoosts.plans.find((plan) => plan.id === item.plan_id));
  if (!plans.every((plan): plan is BoostPlan => plan != null)) return { error: notFound("Subscription Plan") };
  const nitro = plans.find(personalPlan);
  if (!nitro || items[plans.indexOf(nitro)].quantity !== 1 || plans.some(plan => plan !== nitro && !boostPlanIds[plan.id])) return { error: fail(400, 50035, "Invalid Nitro subscription") };
  const offerId = isRecord(req.body.metadata) ? req.body.metadata.user_trial_offer_id : undefined;
  const own = mockPremiumOffer()?.user_trial_offer, granted = own?.id === offerId && own?.subscription_trial ? { redeemed_at: null, ...own, subscription_trial: own.subscription_trial } : undefined;
  const offer = granted ?? (typeof offerId === "string" ? s.referrals?.offers.get(offerId) : undefined);
  if ((offerId != null || req.body.trial_id != null) && (!offer || req.method !== "POST" || items.length !== 1 ||
    offer.user_id !== ME.id || !granted && !s.referrals?.user.verified || offer.redeemed_at || Date.parse(offer.expires_at ?? "") <= Date.now() ||
    offer.trial_id !== req.body.trial_id || offer.subscription_trial.sku_id !== nitro.sku_id)) return { error: fail(400, 50035, "Unavailable trial") };
  const owns = s.guildBoosts.plans.find((plan) => personalPlan(plan) && current?.items.some((item) => item.plan_id === plan.id));
  const lower = !!owns && (owns.sku_id === nitro.sku_id ? nitro.interval < owns.interval : nitro.sku_id === BOOST_FIXTURE.basicSKU);
  const start = offer ? Date.now() : current && req.body.renewal === true ? Date.parse(current.current_period_end) : NOW;
  const ends = offer ? billingPeriodEnd(offer.subscription_trial, start).getTime() : start;
  const trial = offer && req.body.renewal !== true;
  const currency = nitro.currency;
  if (plans.some((plan) => plan.currency !== currency || plan.interval !== nitro.interval || plan.interval_count !== nitro.interval_count) || current && current.currency !== currency || req.body.currency !== undefined && req.body.currency !== currency) return { error: fail(400, 50035, "The invoice currency or interval changed") };
  const source = s.paymentSources.find((source) => source.id === req.body.payment_source_id);
  if (req.body.payment_source_id != null && (!source || source.invalid)) return { error: fail(400, 50035, "Invalid payment source") };
  const discounted = hasBoostDiscount(items);
  const available = plans.map((plan) => {
    const prices = plan.prices?.[boostPlanIds[plan.id] && discounted ? "3" : "0"];
    return { id: plan.id, price: (source && prices?.payment_source_prices[source.id]?.find((entry) => entry.currency === currency)) ?? prices?.country_prices.prices.find((entry) => entry.currency === currency) ?? { amount: plan.price, currency } };
  });
  const recurring = items.reduce((total, item, index) => total + item.quantity * available[index].price.amount, 0);
  const duration = current ? Math.max(0, Date.parse(current.current_period_end) - NOW) / (Date.parse(current.current_period_end) - Date.parse(current.current_period_start)) : 1;
  const previousDiscount = current ? hasBoostDiscount(current.items) : false;
  const credited = !current && req.body.payment_source_id == null && req.body.renewal !== true && mockCreditPays();
  const amounts = items.map((item, index) => {
    if (trial || credited || lower && req.body.renewal !== true) return 0;
    const previous = current?.items.find((entry) => entry.plan_id === item.plan_id);
    const oldPlan = previous && s.guildBoosts.plans.find((entry) => entry.id === previous.plan_id);
    const credit = previous && oldPlan ? (oldPlan.prices?.[boostPlanIds[oldPlan.id] && previousDiscount ? "3" : "0"]?.country_prices.prices.find((entry) => entry.currency === currency)?.amount ?? oldPlan.price) * previous.quantity : 0;
    return Math.round(req.body.renewal === true ? item.quantity * available[index].price.amount : Math.max(0, item.quantity * available[index].price.amount - credit) * duration);
  });
  const subtotal = amounts.reduce((total, amount) => total + amount, 0), tax = Math.round(subtotal * 0.1);
  return { current: current ?? null, items, recurring, offerId: offer?.id, invoice: { subtotal, tax, tax_inclusive: false, total: subtotal + tax, currency,
    subscription_period_start: iso(trial ? start : ends),
    subscription_period_end: trial ? iso(ends) : (req.body.renewal !== true && current?.current_period_end) || billingPeriodEnd(nitro, ends).toISOString(),
    invoice_items: items.map((item, index) => ({ id: crypto.randomUUID(), subscription_plan_id: item.plan_id, amount: amounts[index], quantity: item.quantity })),
    checkout_context: { available_plans: available, payment_sources: s.paymentSources.map((source) => ({ id: source.id, enabled: !source.invalid })) } } };
}
function applyPurchase(s: MockState, payment: PendingNitroPayment) {
  const subscriptions = s.guildBoosts.subscriptions;
  const index = subscriptions.findIndex((entry) => entry.id === payment.subscription.id);
  if (index < 0) subscriptions.push(payment.subscription); else subscriptions[index] = payment.subscription;
  dispatch(index < 0 ? "USER_SUBSCRIPTION_CREATE" : "USER_SUBSCRIPTION_UPDATE", payment.subscription);
  const basic = payment.subscription.entitlements?.some(item => item.sku_id === BOOST_FIXTURE.basicSKU);
  dispatch("USER_UPDATE", { id: ME.id, premium_type: basic ? 3 : 2 });
  startSquad(s.squad, payment.subscription.id, payment.subscription.items, payment.subscription.current_period_end);
  if (payment.offerId) redeemMockReferral(s, payment.offerId);
}
function purchase(req: Req, s: MockState): APIResponse {
  const quote = preview(req, s);
  if ("error" in quote) return quote.error;
  const { invoice, recurring, items, current, offerId } = quote;
  if (current && req.body.status !== 1) return fail(400, 50035, "Restart the premium subscription explicitly");
  if (!isRecord(req.body.expected_invoice_price) || req.body.expected_invoice_price.amount !== invoice.total || req.body.expected_invoice_price.currency !== invoice.currency ||
    !isRecord(req.body.expected_renewal_price) || req.body.expected_renewal_price.amount !== recurring || req.body.expected_renewal_price.currency !== invoice.currency) return fail(400, 50035, "The invoice price changed");
  const source = s.paymentSources.find((source) => source.id === req.body.payment_source_id && !source.invalid);
  if (!source) {
    if (current || req.body.payment_source_id != null || invoice.total !== 0 || !mockCreditPays()) return fail(400, 50035, "A payment source is required");
    const id = String(1400000000000020000n + BigInt(s.guildBoosts.sequence++));
    const subscription = { id, user_id: ME.id, type: 1, status: 1, currency: invoice.currency, payment_source_id: null, current_period_start: invoice.subscription_period_start,
      current_period_end: invoice.subscription_period_end, items: structuredClone(items), renewal_mutations: null };
    applyPurchase(s, { subscription, baseline: baseline(s), sourceId: "", expectedInvoice: 0, expectedRenewal: recurring, signature: id });
    return ok(subscription);
  }
  const initializationError = savedPaymentInitializationError(req, s.roleSubscriptions, source);
  if (initializationError) return initializationError;
  if (source.last_4 === "0002") return fail(400, 100054, "Your card was declined");
  const original = baseline(s, current?.id);
  const signature = JSON.stringify([original, items, source.id, invoice.total, invoice.currency, recurring, offerId]);
  const prior = [...s.programRewards.pendingPayments].find(([, payment]) => payment.signature === signature);
  const nextId = () => String(1400000000000020000n + BigInt(s.guildBoosts.sequence++));
  const basic = items.some(item => item.plan_id === BOOST_FIXTURE.basicMonthly || item.plan_id === BOOST_FIXTURE.basicAnnual);
  const subscription = { ...current, id: current?.id ?? prior?.[1].subscription.id ?? nextId(), user_id: ME.id, type: 1, status: 1, currency: invoice.currency,
    payment_source_id: source.id, payment_gateway: source.payment_gateway, current_period_start: current?.current_period_start ?? invoice.subscription_period_start,
    ...(offerId && { trial_id: req.body.trial_id, trial_ends_at: invoice.subscription_period_end }),
    current_period_end: invoice.subscription_period_end, items: structuredClone(items), renewal_mutations: null,
    entitlements: [{ sku_id: basic ? BOOST_FIXTURE.basicSKU : BOOST_FIXTURE.nitroSKU, sku: { name: basic ? "Nitro Basic" : "Nitro" } }] };
  const payment: PendingNitroPayment = { subscription, offerId, baseline: original, sourceId: source.id, expectedInvoice: invoice.total, expectedRenewal: recurring, signature };
  if (source.last_4 === "3155" || source.last_4 === "3184" || s.programRewards.pendingSettlement) {
    const id = prior?.[0] ?? nextId();
    s.programRewards.pendingPayments.set(id, payment);
    if (s.programRewards.pendingSettlement) return ok({ ...subscription, status: 2 }, 202);
    return { status: 400, body: { code: 100047, message: "Confirmation required", payment_id: id } };
  }
  applyPurchase(s, payment);
  return ok(subscription);
}
export function completeMockProgramRewardsPayment(s: MockState, secret: string): boolean {
  const id = mockPaymentId(secret);
  if (!id) return false;
  const payment = s.programRewards.pendingPayments.get(id);
  if (!payment || payment.subscription.user_id !== ME.id || s.programRewards.pendingSettlement) return false;
  s.programRewards.pendingPayments.delete(id);
  if (baseline(s, payment.subscription.id) !== payment.baseline) return false;
  const source = s.paymentSources.find((source) => source.id === payment.sourceId && !source.invalid);
  if (!source || source.last_4 === "3184") return false;
  const current = s.guildBoosts.subscriptions.find((entry) => entry.id === payment.subscription.id);
  const offer = payment.offerId ? s.referrals?.offers.get(payment.offerId) : undefined;
  if (payment.offerId && !offer) return false;
  const quote = preview({ method: current ? "PATCH" : "POST", path: "", params: current ? [current.id] : [], query: {}, body: {
    items: payment.subscription.items, payment_source_id: source.id,
    ...(offer && { trial_id: offer.trial_id, metadata: { user_trial_offer_id: offer.id } }),
  } }, s);
  if ("error" in quote || quote.invoice.total !== payment.expectedInvoice || quote.recurring !== payment.expectedRenewal || quote.invoice.currency !== payment.subscription.currency) return false;
  applyPurchase(s, payment);
  return true;
}
export const programRewardsRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/@me\/program-rewards$/, handler: (_req, s) => ok({ rewards: structuredClone(s.programRewards.rewards) }) },
  { method: "POST", pattern: /^\/users\/@me\/billing\/subscriptions\/preview$/, matches: nitroRequest, handler: (req, s) => { const result = preview(req, s); return "error" in result ? result.error : ok(result.invoice); } },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/preview$/, matches: nitroRequest, handler: (req, s) => { const result = preview(req, s); return "error" in result ? result.error : ok(result.invoice); } },
  { method: "POST", pattern: /^\/users\/@me\/billing\/subscriptions$/, matches: nitroRequest, handler: purchase },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)$/, matches: nitroRequest, handler: purchase },
  { method: "GET", pattern: /^\/users\/@me\/billing\/stripe\/payment-intents\/payments\/(\d+)$/, matches: (req, s) => s.programRewards.pendingPayments.has(req.params[0]), handler: (req) => ok({ stripe_payment_intent_client_secret: mockPaymentSecret(req.params[0]) }) },
];
