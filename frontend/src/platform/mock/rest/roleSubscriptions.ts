import type { Message } from "@/discord/types";
import { MessageType } from "@/views/chat/constants";
import type { InvoicePreview, PaymentSource } from "@/views/billing/data";
import type { RoleSubscription } from "@/views/roleSubscriptions/data";
import { billingPeriodEnd } from "@/views/billing/interval";
import type { RoleSubscriptionMockState } from "../fixtures/roleSubscriptions";
import { dispatch } from "../emitter";
import { GUILDS } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import type { MockState } from "../state";
import { iso, sf } from "../util";
import { fail, isRecord, noContent, notFound, ok, type Req, type Route } from "./core";
import { savedPaymentInitializationError } from "./paymentSources";
import { mockPaymentId, mockPaymentSecret } from "../paymentIntents";
import { serverProductRoutes } from "./serverProducts";

function findPlan(state: RoleSubscriptionMockState, planId: string) {
  for (const [guildId, catalog] of state.catalogs) for (const group of catalog.groups) for (const listing of group.subscription_listings) {
    const plan = listing.subscription_plans.find((plan) => plan.id === planId);
    if (plan) return { guildId, catalog, group, listing, plan };
  }
}

function billingPreview(req: Req, s: MockState) {
  const state = s.roleSubscriptions;
  const items = req.body.items;
  if (!Array.isArray(items) || items.length !== 1 || !isRecord(items[0]) || typeof items[0].plan_id !== "string" || items[0].quantity !== 1) return fail(400, 50035, "Invalid subscription items");
  const item = findPlan(state, items[0].plan_id);
  if (!item || !item.listing.published || item.listing.soft_deleted) return notFound("Subscription Plan");
  const current = req.method === "PATCH" ? state.subscriptions.find((subscription) => subscription.id === req.params[0]) : undefined;
  if (req.method === "PATCH" && !current) return notFound("Subscription");
  const source = s.paymentSources.find((source) => source.id === req.body.payment_source_id);
  if (req.body.payment_source_id != null && (!source || source.invalid)) return fail(400, 50035, "Invalid payment source");
  const trial = item.catalog.trials.find((trial) => trial.id === item.listing.id)?.active_trial;
  const trialEligible = trial != null && trial.id === req.body.trial_id && !state.subscriptions.some((subscription) => subscription.items.some((entry) => item.group.subscription_listings.some((listing) => listing.subscription_plans.some((plan) => plan.id === entry.plan_id))));
  if (req.body.trial_id != null && !trialEligible) return fail(400, 50035, "Not eligible for this trial");
  const isTrial = trialEligible && req.body.renewal !== true;
  const subtotal = isTrial || current && req.body.renewal !== true ? 0 : item.plan.price;
  const tax = Math.round(subtotal * 0.1);
  const now = Date.now();
  const periodEnd = current?.current_period_end ?? iso(billingPeriodEnd(isTrial && trial ? trial : item.plan, now).getTime());
  const invoice: InvoicePreview = { subtotal, tax, tax_inclusive: false, total: subtotal + tax, currency: item.plan.currency,
    subscription_period_start: iso(now), subscription_period_end: periodEnd,
    invoice_items: [{ subscription_plan_id: item.plan.id, amount: subtotal, quantity: 1, description: item.listing.name }],
    checkout_context: { payment_sources: s.paymentSources.map((source) => ({ id: source.id, enabled: !source.invalid })), available_plans: [{ id: item.plan.id, price: { amount: item.plan.price, currency: item.plan.currency, exponent: 2 } }] } };
  if (typeof req.body.load_id === "string") state.invoices.set(req.body.load_id, invoice);
  return ok(invoice);
}

function applyRoleSubscription(s: MockState, subscription: RoleSubscription, guildId: string, listingId: string) {
  const state = s.roleSubscriptions;
  const existing = state.subscriptions.findIndex((item) => item.id === subscription.id);
  if (existing < 0) state.subscriptions.push(subscription); else state.subscriptions[existing] = subscription;
  const guild = GUILDS.find((guild) => guild.id === guildId);
  const listing = state.catalogs.get(guildId)?.groups.flatMap((group) => group.subscription_listings).find((listing) => listing.id === listingId);
  if (!guild || !listing) return;
  const member = guild.members.find((member) => member.user_id === ME.id);
  if (member && !member.roles.includes(listing.role_id)) {
    member.roles.push(listing.role_id);
    dispatch("GUILD_MEMBER_UPDATE", { guild_id: guildId, user: ME, roles: member.roles });
  }
  const channelId = guild.ch.general;
  const messages = s.messages.get(channelId);
  if (!messages) return;
  const message: Message = { id: sf(Date.now(), state.sequence++), channel_id: channelId, guild_id: guildId, author: ME, type: MessageType.ROLE_SUBSCRIPTION_PURCHASE,
    content: "", timestamp: iso(Date.now()), edited_timestamp: null, tts: false, mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: [], pinned: false,
    role_subscription_data: { role_subscription_listing_id: listing.id, tier_name: listing.name, total_months_subscribed: 1, is_renewal: false } };
  messages.push(message);
  dispatch("MESSAGE_CREATE", message);
}

function purchase(req: Req, s: MockState) {
  const state = s.roleSubscriptions;
  const preview = billingPreview(req, s);
  if (preview.status !== 200 || !isRecord(preview.body)) return preview;
  const expected = req.body.expected_invoice_price;
  const expectedRenewal = req.body.expected_renewal_price;
  if (!isRecord(expected) || expected.amount !== preview.body.total || expected.currency !== preview.body.currency || !isRecord(expectedRenewal)) return fail(400, 50035, "The amount due changed");
  const items = req.body.items;
  if (!Array.isArray(items) || !isRecord(items[0]) || typeof items[0].plan_id !== "string") return fail(400, 50035, "Invalid subscription items");
  const item = findPlan(state, items[0].plan_id);
  if (!item) return notFound("Subscription Plan");
  if (expectedRenewal.amount !== item.plan.price || expectedRenewal.currency !== item.plan.currency) return fail(400, 50035, "The renewal price changed");
  const guild = GUILDS.find((guild) => guild.id === item.guildId);
  if (!guild || guild.members.find((member) => member.user_id === ME.id)?.pending || item.catalog.restrictions.includes("NEW_PURCHASES_DISABLED")) return fail(403, 50013, "Missing Access");
  const source = s.paymentSources.find((source) => source.id === req.body.payment_source_id);
  if (!source || source.invalid) return fail(400, 50035, "A payment source is required");
  const initializationError = savedPaymentInitializationError(req, state, source);
  if (initializationError) return initializationError;
  if (source.last_4 === "0002") return fail(400, 100054, "Your card was declined");
  const current = state.subscriptions.find((subscription) => subscription.id === req.params[0]);
  const sameGroup = state.subscriptions.find((subscription) => subscription.status !== 4 && subscription.items.some((entry) => item.group.subscription_listings.some((listing) => listing.subscription_plans.some((plan) => plan.id === entry.plan_id))));
  if (req.method === "POST" && sameGroup) return fail(409, 50035, "You already have a subscription in this group");
  if (req.method === "PATCH" && !current) return notFound("Subscription");
  if (current) {
    const updated = { ...current, renewal_mutations: { items: [{ plan_id: item.plan.id, quantity: 1 }] } };
    state.subscriptions[state.subscriptions.indexOf(current)] = updated;
    return ok(updated);
  }
  const subscription: RoleSubscription = { id: sf(Date.now(), state.sequence++), type: 2, status: 1, currency: item.plan.currency, payment_source_id: source.id, payment_gateway: source.payment_gateway,
    current_period_start: String(preview.body.subscription_period_start), current_period_end: String(preview.body.subscription_period_end), items: [{ plan_id: item.plan.id, quantity: 1 }],
    trial_ends_at: req.body.trial_id != null ? String(preview.body.subscription_period_end) : null };
  if (source.last_4 === "3155" || source.last_4 === "3184") {
    const pending = [...state.pendingPayments].find(([, payment]) => payment.listingId === item.listing.id && payment.sourceId === source.id);
    if (pending) return { status: 400, body: { code: 100047, message: "Confirmation required", payment_id: pending[0] } };
    const paymentId = sf(Date.now(), state.sequence++);
    state.pendingPayments.set(paymentId, { subscription, guildId: item.guildId, listingId: item.listing.id, sourceId: source.id });
    return { status: 400, body: { code: 100047, message: "Confirmation required", payment_id: paymentId } };
  }
  applyRoleSubscription(s, subscription, item.guildId, item.listing.id);
  return ok(subscription);
}

export function completeMockRolePayment(s: MockState, secret: string): boolean {
  const id = mockPaymentId(secret);
  if (!id) return false;
  const payment = s.roleSubscriptions.pendingPayments.get(id);
  if (!payment) return false;
  const source = s.paymentSources.find((source) => source.id === payment.sourceId && !source.invalid);
  if (!source) return false;
  if (source.last_4 === "3184") {
    s.roleSubscriptions.pendingPayments.delete(id);
    return false;
  }
  applyRoleSubscription(s, payment.subscription, payment.guildId, payment.listingId);
  s.roleSubscriptions.pendingPayments.delete(id);
  return true;
}

function savePaymentSource(req: Req, s: MockState) {
  const state = s.roleSubscriptions;
  if (req.body.payment_gateway !== 1 || typeof req.body.token !== "string" || !req.body.token.startsWith("mock_payment_method_")) return fail(400, 50035, "Invalid payment token");
  const secret = req.body.token.slice("mock_payment_method_".length);
  const last4 = state.setupIntents.get(secret);
  const address = typeof req.body.billing_address_token === "string" ? state.addresses.get(req.body.billing_address_token) : undefined;
  if (!last4 || !address) return fail(400, 50035, "Invalid payment confirmation");
  const source: PaymentSource = { id: sf(Date.now(), state.sequence++), type: 1, payment_gateway: 1, brand: "Mock Visa", last_4: last4, default: false, billing_address: address };
  s.paymentSources.push(source);
  state.setupIntents.delete(secret);
  state.addresses.delete(String(req.body.billing_address_token));
  return ok(source);
}

export const roleSubscriptionRoutes: Route[] = [
  ...serverProductRoutes,
  { method: "POST", pattern: /^\/billing\/popup-bridge\/(\d+)$/, handler: (req, s) => {
    const type = Number(req.params[0]);
    if (![3, 4, 5, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17].includes(type)) return fail(400, 50035, "Unsupported payment source");
    const bridgeState = `mock_bridge_${s.roleSubscriptions.sequence++}`;
    s.roleSubscriptions.popupBridges.set(bridgeState, type);
    return ok({ state: bridgeState });
  } },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/role-subscriptions\/(group-listings|settings|trials)$/, handler: (req, s) => {
    const catalog = s.roleSubscriptions.catalogs.get(req.params[0]);
    if (!catalog) return notFound("Guild");
    return ok(req.params[1] === "group-listings" ? catalog.groups : req.params[1] === "settings" ? catalog.settings : catalog.trials);
  } },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/creator-monetization\/restrictions$/, handler: (req, s) => ok({ restrictions: s.roleSubscriptions.catalogs.get(req.params[0])?.restrictions ?? [] }) },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/role-subscriptions\/subscription-listings\/(\d+)\/trial\/(\d+)\/eligibility$/, handler: (req, s) => {
    const catalog = s.roleSubscriptions.catalogs.get(req.params[0]);
    const trial = catalog?.trials.find((trial) => trial.id === req.params[1] && trial.active_trial?.id === req.params[2]);
    const group = catalog?.groups.find((group) => group.subscription_listings.some((listing) => listing.id === req.params[1]));
    if (!trial || !group) return notFound("Trial");
    const isEligible = !s.roleSubscriptions.subscriptions.some((subscription) => subscription.items.some((item) => group.subscription_listings.some((listing) => listing.subscription_plans.some((plan) => plan.id === item.plan_id))));
    return ok({ is_eligible: isEligible });
  } },
  { method: "POST", pattern: /^\/users\/@me\/billing\/subscriptions\/preview$/, handler: billingPreview },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/preview$/, handler: billingPreview },
  { method: "POST", pattern: /^\/users\/@me\/billing\/subscriptions$/, handler: purchase },
  { method: "GET", pattern: /^\/subscription-plans\/(\d+)\/guild-role-subscription-group-listing$/, handler: (req, s) => {
    const found = findPlan(s.roleSubscriptions, req.params[0]);
    return found ? ok({ ...found.group, guild_id: found.guildId }) : notFound("Subscription Plan");
  } },
  { method: "DELETE", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)$/, matches: (req, s) => s.roleSubscriptions.subscriptions.some((row) => row.id === req.params[0]), handler: (req, s) => {
    s.roleSubscriptions.subscriptions = s.roleSubscriptions.subscriptions.map((row) => row.id === req.params[0] ? { ...row, status: 3 } : row);
    return noContent();
  } },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)$/, handler: (req, s) => {
    const current = s.roleSubscriptions.subscriptions.find((subscription) => subscription.id === req.params[0]);
    if (!current) return notFound("Subscription");
    if (!req.body.items) {
      const source = req.body.payment_source_id;
      const updated = { ...current, ...(req.body.status === 1 && { status: 1 }), ...(typeof source === "string" && { payment_source_id: source }) };
      s.roleSubscriptions.subscriptions[s.roleSubscriptions.subscriptions.indexOf(current)] = updated;
      return ok(updated);
    }
    if (Array.isArray(req.body.items) && JSON.stringify(req.body.items) === JSON.stringify(current.items) && isRecord(req.body.expected_invoice_price) && req.body.expected_invoice_price.amount === 0) {
      const updated = { ...current, renewal_mutations: null };
      s.roleSubscriptions.subscriptions[s.roleSubscriptions.subscriptions.indexOf(current)] = updated;
      return ok(updated);
    }
    return purchase(req, s);
  } },
  { method: "POST", pattern: /^\/users\/@me\/billing\/payment-sources\/validate-billing-address$/, handler: (req, s) => {
    const address = req.body.billing_address;
    if (!isRecord(address) || !["name", "line_1", "city", "postal_code", "country"].every((field) => typeof address[field] === "string" && address[field].trim()) || typeof address.country !== "string" || !/^[A-Z]{2}$/.test(address.country)) return fail(400, 50035, "Enter a complete billing address");
    const token = `mock_address_${s.roleSubscriptions.sequence++}`;
    s.roleSubscriptions.addresses.set(token, { name: String(address.name), line_1: String(address.line_1), line_2: String(address.line_2 ?? ""), city: String(address.city), state: String(address.state ?? ""), postal_code: String(address.postal_code), country: address.country });
    return ok({ token });
  } },
  { method: "POST", pattern: /^\/users\/@me\/billing\/stripe\/setup-intents$/, handler: (_req, s) => {
    const secret = `seti_mock${s.roleSubscriptions.sequence++}_secret_offline`;
    s.roleSubscriptions.setupIntents.set(secret, null);
    return ok({ client_secret: secret });
  } },
  { method: "POST", pattern: /^\/users\/@me\/billing\/payment-sources$/, handler: savePaymentSource },
  { method: "GET", pattern: /^\/users\/@me\/billing\/stripe\/payment-intents\/payments\/(\d+)$/, handler: (req, s) => {
    if (!s.roleSubscriptions.pendingPayments.has(req.params[0])) return notFound("Payment");
    return ok({ stripe_payment_intent_client_secret: mockPaymentSecret(req.params[0]) });
  } },
];
