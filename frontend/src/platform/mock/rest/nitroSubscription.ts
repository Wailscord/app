import type { InvoicePreview } from "@/views/billing/data";
import { boostPlanIds, hasBoostDiscount, type SubscriptionItem } from "@/views/guildSpace/boosts/policy";
import { nitroPlanTier } from "@/views/billing/planNames";
import type { NitroSubscription } from "@/views/nitroSubscription/model";
import { dispatch } from "../emitter";
import { CHURN_OFFER as offer, mockNitroCurrencies, mockPremiumOffer } from "../fixtures/nitroSubscription";
import { ME } from "../fixtures/users";
import type { MockState } from "../state";
import { DAY, iso, NOW } from "../util";
import { fail, isRecord, noContent, notFound, ok, type Req, type Route } from "./core";

const nitro = (items: readonly SubscriptionItem[]) => nitroPlanTier(items) !== undefined;
const find = (req: Req, s: MockState) => s.guildBoosts.subscriptions.find((row) => row.id === req.params[0] && row.user_id === ME.id) as NitroSubscription | undefined;
const items = (req: Req) => Array.isArray(req.body.items) ? req.body.items as SubscriptionItem[] : undefined;

function price(s: MockState, item: SubscriptionItem, discounted: boolean) {
  const plan = s.guildBoosts.plans.find((row) => row.id === item.plan_id);
  return plan?.prices?.[discounted && boostPlanIds[item.plan_id] ? "3" : "0"]?.country_prices.prices[0]?.amount ?? plan?.price ?? 0;
}
function renewal(req: Req, s: MockState, subscription: NitroSubscription): InvoicePreview {
  const next = items(req) ?? subscription.renewal_mutations?.items ?? subscription.items, discounted = hasBoostDiscount(next);
  const percent = subscription.metadata?.active_discount_id ? 30 : 0;
  const currency = typeof req.body.currency === "string" ? req.body.currency : subscription.currency, rate = currency === "eur" ? 0.9 : 1;
  const invoice_items = next.map((item) => ({ subscription_plan_id: item.plan_id, quantity: item.quantity,
    amount: Math.round(price(s, item, discounted) * item.quantity * rate * (boostPlanIds[item.plan_id] ? 1 : 1 - percent / 100)) }));
  const subtotal = invoice_items.reduce((sum, item) => sum + item.amount, 0), tax = Math.round(subtotal * 0.1);
  const start = Date.parse(subscription.current_period_end);
  return { subtotal, tax, tax_inclusive: false, total: subtotal + tax, currency, invoice_items,
    subscription_period_start: iso(start), subscription_period_end: iso(start + 30 * DAY),
    checkout_context: { payment_sources: s.paymentSources.map((source) => ({ id: source.id, enabled: !source.invalid })), allowed_currencies: mockNitroCurrencies } };
}
function save(s: MockState, subscription: NitroSubscription, changes: Partial<NitroSubscription>) {
  const next = { ...subscription, ...changes };
  s.guildBoosts.subscriptions[s.guildBoosts.subscriptions.findIndex((row) => row.id === subscription.id)] = next;
  dispatch("USER_SUBSCRIPTION_UPDATE", next);
  return ok(next);
}
function update(req: Req, s: MockState) {
  const subscription = find(req, s);
  if (!subscription) return notFound("Subscription");
  const days = req.body.pause_duration, next = items(req), source = req.body.payment_source_id;
  if (typeof days === "number") {
    const paused = subscription.status === 8, start = Date.parse(paused ? subscription.current_period_start : subscription.current_period_end);
    return save(s, subscription, { status: paused ? 8 : 9, pause_reason: 2, pause_ends_at: iso(start + days * DAY) });
  }
  if (next && !nitro(next)) return save(s, subscription, next.length ? { renewal_mutations: { items: next } } : { status: 3, canceled_at: iso(NOW) });
  if (typeof source === "string") {
    if (!s.paymentSources.some((row) => row.id === source && !row.invalid)) return fail(400, 100002, "Unknown payment source");
    return save(s, subscription, { payment_source_id: source });
  }
  if (typeof req.body.currency === "string") return save(s, subscription, { currency: req.body.currency });
  return save(s, subscription, { status: 1, pause_ends_at: null, pause_reason: null, canceled_at: null, renewal_mutations: null });
}

const owned = (req: Req, s: MockState) => find(req, s) !== undefined;
const statusOnly = (req: Req, s: MockState) => {
  const next = items(req), subscription = find(req, s);
  if (!subscription) return false;
  return !next || !nitro(next) && nitro(subscription.items) || req.body.status === 1 && !("payment_source_id" in req.body);
};
export const nitroSubscriptionRoutes: Route[] = [
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/preview$/, matches: (req, s) => req.body.renewal === true && statusOnly(req, s),
    handler: (req, s) => { const subscription = find(req, s); return subscription ? ok(renewal(req, s, subscription)) : notFound("Subscription"); } },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)$/, matches: statusOnly, handler: update },
  { method: "DELETE", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)$/, matches: owned, handler: (req, s) => {
    const subscription = find(req, s);
    if (subscription) save(s, subscription, { status: 4 });
    return noContent();
  } },
  { method: "GET", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/invoices$/, matches: owned, handler: (req, s) => {
    const subscription = find(req, s);
    return subscription ? ok({ ...renewal({ ...req, body: {} }, s, subscription), id: "1400000000000020002" }) : notFound("Subscription");
  } },
  { method: "POST", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/invoices\/\d+\/pay$/, matches: owned, handler: (req, s) => {
    const subscription = find(req, s), source = s.paymentSources.find((row) => row.id === req.body.payment_source_id);
    if (!subscription || !source || source.invalid) return fail(400, 100002, "Unknown payment source");
    if (source.last_4 === "0002") return fail(400, 100054, "Your card was declined");
    return save(s, subscription, { status: 1, payment_source_id: source.id, current_period_start: iso(NOW), current_period_end: iso(NOW + 30 * DAY) });
  } },
  { method: "POST", pattern: /^\/users\/@me\/billing\/churn-user-offer$/, handler: () => ok({ offer }) },
  { method: "POST", pattern: /^\/users\/@me\/billing\/user-offer$/, handler: () => ok({ user_trial_offer: null, user_discount_offer: null }) },
  { method: "POST", pattern: /^\/users\/@me\/billing\/user-offer\/ack$/, handler: () => ok(mockPremiumOffer() ?? {}) },
  { method: "POST", pattern: /^\/users\/@me\/billing\/payments\/\d+\/void$/, handler: () => noContent() },
  { method: "POST", pattern: /^\/auth\/handoff$/, handler: () => ok({ handoff_token: "mock-handoff" }) },
  { method: "POST", pattern: /^\/users\/@me\/billing\/user-offer\/redeem$/, handler: (req, s) => redeem(req.body.user_discount_offer_id, s.guildBoosts.subscriptions[0], s) },
  { method: "POST", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/reactivation-offers\/(\d+)\/redeem$/, handler: (req, s) => redeem(req.params[1], find(req, s), s) },
  { method: "GET", pattern: /^\/users\/@me\/billing\/location-info$/, handler: () => ok({ country_code: "US", subdivision_code: "NY" }) },
];
function redeem(id: unknown, subscription: NitroSubscription | undefined, s: MockState) {
  if (id !== offer.id || !subscription || !isRecord(subscription)) return fail(404, 10003, "Unknown offer");
  return save(s, subscription, { status: 1, canceled_at: null, renewal_mutations: null, metadata: { active_discount_id: offer.discount_id, active_discount_expires_at: iso(NOW + 30 * DAY) } });
}
