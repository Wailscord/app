import { squadPlan } from "./squad";
import type { InvoicePreview } from "@/views/billing/data";
import type { APIResponse } from "@/platform/types";
import { boostBalance, boostSKUs, type BoostSlot } from "@/views/guildSpace/boosts/model";
import { billingPeriodEnd } from "@/views/billing/interval";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import { boostSKU, boostPlanIds, boostSubscriptionEligibility, hasBoostDiscount, ownedBoostSubscription, type BoostSubscription, type SubscriptionItem } from "@/views/guildSpace/boosts/policy";
import { dispatch } from "../emitter";
import { boostEntitlement, syncMockPowerups, type PendingBoostPayment, type GuildBoostMockState } from "../fixtures/guildBoosts";
import type { GuildFixture } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { guildPermissions, visibleGuild } from "../permissions";
import { hasPermission, Permissions } from "@/utils/permissions";
import type { MockState } from "../state";
import { iso, NOW } from "../util";
import { fail, isRecord, noContent, notFound, ok, q1, type Req, type Route } from "./core";
import { savedPaymentInitializationError } from "./paymentSources";
import { publishedGiftPlans } from "./purchasedGifts";
import { mockPaymentId, mockPaymentSecret } from "../paymentIntents";

const nextId = (state: GuildBoostMockState) => String(1400000000000010000n + BigInt(state.sequence++));
const boostPlan = (plan: BoostPlan) => plan.sku_id === boostSKU;
const admin = (guild: GuildFixture) => hasPermission(guildPermissions(guild), Permissions.ADMINISTRATOR);
function guildUpdate(guild: GuildFixture) { dispatch("GUILD_UPDATE", { id: guild.id, premium_tier: guild.properties.premium_tier, premium_subscription_count: guild.properties.premium_subscription_count, premium_features: guild.properties.premium_features, features: guild.properties.features }); }
function isBoostRequest(req: Req, s: MockState): boolean {
  return s.guildBoosts.subscriptions.some((subscription) => subscription.id === req.params[0]) ||
    Array.isArray(req.body.items) && req.body.items.some((item) => isRecord(item) && s.guildBoosts.plans.some((plan) => plan.id === item.plan_id));
}
function price(plan: BoostPlan, discounted: boolean): number {
  return plan.prices?.[boostPlan(plan) && discounted ? "3" : "0"]?.country_prices.prices[0]?.amount ?? plan.price;
}
function invoiceItems(value: unknown): value is SubscriptionItem[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) => isRecord(item) && typeof item.plan_id === "string" && Number.isSafeInteger(item.quantity) && Number(item.quantity) >= 1);
}
function subscriptionBaseline(subscription: BoostSubscription | null | undefined): string | null {
  return subscription ? JSON.stringify([subscription.id, subscription.user_id, subscription.type, subscription.status, subscription.currency,
    subscription.payment_source_id, subscription.payment_gateway, subscription.current_period_start, subscription.current_period_end,
    subscription.items, subscription.pause_reason, subscription.renewal_mutations]) : null;
}
function requestSubscription(req: Req, s: MockState): { current: BoostSubscription | null } | { error: APIResponse } {
  if (!ME.verified) return { error: fail(403, 50009, "Verify your email address before purchasing Server Boosts") };
  const owned = ownedBoostSubscription(s.guildBoosts.subscriptions, ME.id);
  if (req.method === "POST") return owned ? { error: fail(409, 50035, "You already have an active premium subscription") } : { current: null };
  const current = s.guildBoosts.subscriptions.find((item) => item.id === req.params[0] && item.user_id === ME.id);
  if (!current || owned?.id !== current.id) return { error: notFound("Subscription") };
  const restriction = boostSubscriptionEligibility(current);
  if (restriction) return { error: fail(400, 50035, `Subscription updates are unavailable: ${restriction}`) };
  if (current.payment_source_id != null && req.body.payment_source_id !== current.payment_source_id) return { error: fail(400, 50035, "The existing subscription payment source is required") };
  if (req.body.currency !== undefined && req.body.currency !== current.currency) return { error: fail(400, 50035, "The subscription currency changed") };
  return { current };
}
function preview(req: Req, s: MockState): { invoice: InvoicePreview; items: SubscriptionItem[]; recurring: number; current: BoostSubscription | null } | { error: APIResponse } {
  const selected = requestSubscription(req, s);
  if ("error" in selected) return selected;
  const { current } = selected;
  const state = s.guildBoosts;
  const items = req.body.items;
  if (!invoiceItems(items)) return { error: fail(400, 50035, "Invalid subscription items") };
  const plans = items.map((item) => state.plans.find((plan) => plan.id === item.plan_id));
  if (!plans.every((plan): plan is BoostPlan => plan !== undefined) || new Set(items.map((item) => item.plan_id)).size !== items.length) return { error: notFound("Subscription Plan") };
  const currency = plans[0].currency;
  if (plans.some((plan) => plan.currency !== currency) || current && current.currency !== currency) return { error: fail(400, 50035, "The invoice currency changed") };
  const source = s.paymentSources.find((source) => source.id === req.body.payment_source_id);
  if (req.body.payment_source_id != null && (!source || source.invalid)) return { error: fail(400, 50035, "Invalid payment source") };
  const discounted = hasBoostDiscount(items);
  const duration = current ? Math.max(0, Date.parse(current.current_period_end) - NOW) / (Date.parse(current.current_period_end) - Date.parse(current.current_period_start)) : 1;
  const availablePlans = plans.map((plan) => ({ id: plan.id, price: { amount: price(plan, discounted), currency, exponent: 2 } }));
  const recurring = items.reduce((total, item, index) => total + item.quantity * availablePlans[index].price.amount, 0);
  const amounts = items.map((item, index) => {
    const previous = current?.status === 3 && boostPlanIds[item.plan_id] ? 0 : current?.items.find((old) => old.plan_id === item.plan_id)?.quantity ?? 0;
    return Math.round(availablePlans[index].price.amount * (req.body.renewal === true ? item.quantity : Math.max(0, item.quantity - previous) * duration));
  });
  const subtotal = amounts.reduce((sum, amount) => sum + amount, 0);
  const tax = Math.round(subtotal * 0.1);
  const start = req.body.renewal === true && current ? Date.parse(current.current_period_end) : NOW;
  const invoice: InvoicePreview = { subtotal, tax, tax_inclusive: false, total: subtotal + tax, currency, subscription_period_start: iso(start),
    subscription_period_end: current && req.body.renewal !== true ? current.current_period_end : billingPeriodEnd(plans[0], start).toISOString(),
    invoice_items: items.map((item, index) => ({ subscription_plan_id: item.plan_id, amount: amounts[index], quantity: item.quantity, description: boostPlan(plans[index]) ? "Server Boost" : "Nitro" })),
    checkout_context: { payment_sources: s.paymentSources.map((source) => ({ id: source.id, enabled: !source.invalid })), available_plans: availablePlans } };
  return { invoice, items, recurring, current };
}
function previewResponse(req: Req, s: MockState) {
  const result = preview(req, s);
  return "error" in result ? result.error : ok(result.invoice);
}
function applyPurchase(s: MockState, payment: PendingBoostPayment) {
  const state = s.guildBoosts;
  const index = state.subscriptions.findIndex((item) => item.id === payment.subscription.id);
  if (index < 0) state.subscriptions.push(payment.subscription); else state.subscriptions[index] = payment.subscription;
  for (let count = 0; count < payment.purchasedSlots; count++) {
    const slot = { id: nextId(state), subscription_id: payment.subscription.id, canceled: false, cooldown_ends_at: null, premium_guild_subscription: null };
    state.slots.push(slot);
    dispatch("USER_PREMIUM_GUILD_SUBSCRIPTION_SLOT_CREATE", slot);
  }
  dispatch(index < 0 ? "USER_SUBSCRIPTION_CREATE" : "USER_SUBSCRIPTION_UPDATE", payment.subscription);
}
function purchase(req: Req, s: MockState) {
  const result = preview(req, s);
  if ("error" in result) return result.error;
  const { invoice, items, recurring, current } = result;
  const expected = req.body.expected_invoice_price;
  const renewal = req.body.expected_renewal_price;
  if (!isRecord(expected) || expected.amount !== invoice.total || expected.currency !== invoice.currency || !isRecord(renewal) || renewal.amount !== recurring || renewal.currency !== invoice.currency) return fail(400, 50035, "The invoice price changed");
  if (req.body.currency !== undefined && req.body.currency !== invoice.currency) return fail(400, 50035, "The invoice currency changed");
  const source = s.paymentSources.find((source) => source.id === req.body.payment_source_id);
  if (!source || source.invalid) return fail(400, 50035, "A payment source is required");
  const initializationError = savedPaymentInitializationError(req, s.roleSubscriptions, source);
  if (initializationError) return initializationError;
  if (source.last_4 === "0002") return fail(400, 100054, "Your card was declined");
  const state = s.guildBoosts;
  const boostCount = (entries: readonly SubscriptionItem[]) => entries.reduce((sum, item) => sum + (boostPlanIds[item.plan_id] ? item.quantity : 0), 0);
  const purchasedSlots = boostCount(items) - (current?.status === 3 ? 0 : boostCount(current?.items ?? []));
  if (purchasedSlots < 1 || purchasedSlots > 30) return fail(400, 50035, "Purchase between one and thirty additional boosts");
  const baseline = subscriptionBaseline(current);
  const signature = JSON.stringify([baseline, source.id, invoice.total, invoice.currency, recurring, items]);
  const pending = [...state.pendingPayments].find(([, payment]) => payment.signature === signature);
  const subscription = { ...current, id: current?.id ?? pending?.[1].subscription.id ?? nextId(state), user_id: ME.id, type: 1, status: 1, currency: invoice.currency,
    payment_source_id: source.id, payment_gateway: source.payment_gateway, current_period_start: current?.current_period_start ?? invoice.subscription_period_start,
    current_period_end: invoice.subscription_period_end, items: structuredClone(items), renewal_mutations: null };
  const payment: PendingBoostPayment = { subscription, purchasedSlots, sourceId: source.id, baseline, signature, price: { amount: invoice.total, currency: invoice.currency, recurring } };
  if (source.last_4 === "3155" || source.last_4 === "3184") {
    const paymentId = pending?.[0] ?? nextId(state);
    for (const [id, other] of state.pendingPayments) if (id !== paymentId && other.subscription.user_id === ME.id && other.baseline === baseline) state.pendingPayments.delete(id);
    if (!pending) state.pendingPayments.set(paymentId, payment);
    return { status: 400, body: { code: 100047, message: "Confirmation required", payment_id: paymentId } };
  }
  applyPurchase(s, payment);
  return ok(subscription);
}
export function completeMockBoostPayment(s: MockState, secret: string): boolean {
  const id = mockPaymentId(secret);
  if (!id) return false;
  const payment = s.guildBoosts.pendingPayments.get(id);
  if (!payment) return false;
  s.guildBoosts.pendingPayments.delete(id);
  if (payment.subscription.user_id !== ME.id) return false;
  const current = s.guildBoosts.subscriptions.find((item) => item.id === payment.subscription.id);
  if (subscriptionBaseline(current) !== payment.baseline) return false;
  const quote = preview({ method: current ? "PATCH" : "POST", path: "", params: current ? [current.id] : [], query: {},
    body: { items: payment.subscription.items, payment_source_id: payment.sourceId, currency: payment.subscription.currency, renewal: false } }, s);
  if ("error" in quote || quote.invoice.total !== payment.price.amount || quote.invoice.currency !== payment.price.currency || quote.recurring !== payment.price.recurring) return false;
  const source = s.paymentSources.find((source) => source.id === payment.sourceId && !source.invalid);
  if (!source || source.last_4 === "3184") return false;
  applyPurchase(s, payment);
  return true;
}
function assign(req: Req, s: MockState) {
  if (!ME.verified) return fail(403, 50009, "Verify your email address before assigning Server Boosts");
  const guild = visibleGuild(req.params[0]);
  if (!guild) return fail(403, 50001, "Missing Access");
  const ids = req.body.user_premium_guild_subscription_slot_ids;
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || typeof req.body.disable_powerup_auto_apply !== "boolean") return fail(400, 50035, "Invalid boost slots");
  const slots = ids.map((id) => s.guildBoosts.slots.find((slot) => slot.id === id));
  if (!slots.every((slot): slot is BoostSlot => slot !== undefined && slot.premium_guild_subscription == null && !(slot.cooldown_ends_at && Date.parse(slot.cooldown_ends_at) >= NOW))) return fail(400, 50035, "A boost slot is unavailable");
  for (const slot of slots) {
    slot.premium_guild_subscription = { id: nextId(s.guildBoosts), guild_id: guild.id, ended: false, pause_ends_at: null };
    dispatch("USER_PREMIUM_GUILD_SUBSCRIPTION_SLOT_UPDATE", slot);
  }
  guild.properties.premium_subscription_count = (guild.properties.premium_subscription_count ?? 0) + slots.length;
  guildUpdate(guild);
  return ok(slots.map((slot) => slot.premium_guild_subscription));
}
function syncWidgetLocks(s: MockState, guildId: string): void {
  const space = s.guildSpaces.spaces.get(guildId);
  if (!space) return;
  const entitlements = s.guildBoosts.entitlements.get(guildId) ?? [];
  for (const widget of space.widgets) {
    const entry = s.guildSpaces.catalog.find((entry) => entry.type === widget.type);
    if (entry) widget.locked = entry.locked === true && !entitlements.some((item) => item.sku_id === entry.powerup_sku_id);
  }
}
function toggle(req: Req, s: MockState) {
  const guild = visibleGuild(req.params[0]);
  if (!guild || !admin(guild)) return fail(403, 50013, "Missing Permissions");
  const skuId = req.params[1];
  const state = s.guildBoosts;
  const listing = state.listings.find((item) => item.sku.id === skuId);
  if (!listing) return notFound("Powerup");
  const active = state.entitlements.get(guild.id) ?? [];
  const existing = active.find((item) => item.sku_id === skuId);
  if (req.method === "POST") {
    if (existing) return ok(existing);
    if (listing.sku.dependent_sku_id && !active.some((item) => item.sku_id === listing.sku.dependent_sku_id)) return fail(400, 50035, "Activate the required powerup first");
    let available = boostBalance(guild.properties, active).available;
    if (skuId === boostSKUs.levels[2] && active.some((item) => item.sku_id === boostSKUs.vanity)) available += state.listings.find((item) => item.sku.id === boostSKUs.vanity)?.sku.powerup_metadata.boost_price ?? 0;
    if (available < listing.sku.powerup_metadata.boost_price) return fail(400, 50035, "Not enough available boosts");
    const entitlement = boostEntitlement(state, skuId);
    active.push(entitlement);
    state.entitlements.set(guild.id, active);
    syncMockPowerups(guild.properties, state);
    syncWidgetLocks(s, guild.id);
    guildUpdate(guild);
    return ok(entitlement);
  }
  if (!existing) return notFound("Powerup");
  if (active.some((item) => item.sku?.dependent_sku_id === skuId)) return fail(400, 50035, "Deactivate dependent powerups first");
  state.entitlements.set(guild.id, active.filter((item) => item.sku_id !== skuId));
  syncMockPowerups(guild.properties, state);
  syncWidgetLocks(s, guild.id);
  guildUpdate(guild);
  return noContent();
}

export const guildBoostRoutes: Route[] = [
  { method: "GET", pattern: /^\/store\/published-listings\/skus\/(\d+)\/subscription-plans$/, handler: ({ params: [sku] }, s) =>
    ok([...publishedGiftPlans(sku, s) ?? s.guildBoosts.plans.filter((plan) => plan.sku_id === sku && plan.id !== squadPlan), ...s.guildBoosts.plans.filter((plan) => plan.sku_id === sku && plan.id === squadPlan)]) },
  { method: "POST", pattern: /^\/users\/@me\/billing\/subscriptions\/preview$/, matches: isBoostRequest, handler: previewResponse },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/preview$/, matches: isBoostRequest, handler: previewResponse },
  { method: "POST", pattern: /^\/users\/@me\/billing\/subscriptions$/, matches: isBoostRequest, handler: purchase },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)$/, matches: isBoostRequest, handler: purchase },
  { method: "GET", pattern: /^\/users\/@me\/billing\/stripe\/payment-intents\/payments\/(\d+)$/, matches: (req, s) => s.guildBoosts.pendingPayments.has(req.params[0]), handler: (req) => ok({ stripe_payment_intent_client_secret: mockPaymentSecret(req.params[0]) }) },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/premium\/subscriptions$/, handler: (req, s) => {
    const guild = visibleGuild(req.params[0]);
    if (!guild) return fail(403, 50001, "Missing Access");
    const ended = q1(req, "include_ended") === "true";
    return ok(s.guildBoosts.slots.flatMap(({ premium_guild_subscription: applied }) =>
      applied?.guild_id === guild.id && (ended || !applied.ended) ? [{ id: applied.id, guild_id: guild.id,
        user: { id: ME.id, username: ME.username }, ended: applied.ended ?? false }] : []));
  } },
  { method: "PUT", pattern: /^\/guilds\/(\d+)\/premium\/subscriptions$/, handler: assign },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/powerups$/, handler: (req, s) => visibleGuild(req.params[0]) ? ok(s.guildBoosts.entitlements.get(req.params[0]) ?? []) : fail(403, 50001, "Missing Access") },
  { method: "GET", pattern: /^\/store\/published-listings\/skus$/, matches: (req) => q1(req, "application_id") === "1340102344645283891", handler: (req, s) => visibleGuild(q1(req, "guild_id") ?? "") ? ok(s.guildBoosts.listings) : fail(403, 50001, "Missing Access") },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/skus\/(\d+)$/, handler: toggle },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)\/skus\/(\d+)$/, handler: toggle },
];
