import type { OwnedGameServer } from "@/stores/ownedGameServers";
import { snowflake } from "@/utils/snowflake";
import type { PaymentSource } from "@/views/billing/data";
import { enrollmentMethods } from "@/views/billing/enrollmentMethods";
import type { HostingReceipt } from "@/views/billing/hosting";
import { hostedProduct, HOSTING, mockGameServer } from "../fixtures/hosting";
import { ROLE_SUBSCRIPTION_FIXTURE } from "../fixtures/roleSubscriptions";
import { ME } from "../fixtures/users";
import type { MockState } from "../state";
import { DAY, iso, sf } from "../util";
import { fail, isRecord, noContent, notFound, ok, type Handler, type Req, type Route } from "./core";
import { savedPaymentInitializationError } from "./paymentSources";

export type HostingSubscription = HostingReceipt & { canceled_at: string | null };
const plans = hostedProduct.skus.map((sku) => ({ id: String(BigInt(sku.id) + 1n), sku_id: sku.id, name: sku.name,
  price: sku.prices[0].country_prices.prices[0].amount, prices: sku.prices, currency: "usd", interval: 1, interval_count: 1 }));
function nextMonth(time: number) {
  const date = new Date(time), day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + 2, 0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return date.getTime();
}
function subscription(id: string, plan_id: string, payment_source_id: string, payment_gateway: number, start: number): HostingSubscription {
  return { id, user_id: ME.id, type: 4, status: 1, canceled_at: null, currency: "usd", payment_source_id, payment_gateway,
    current_period_start: iso(start), current_period_end: iso(nextMonth(start)),
    items: [{ id: String(BigInt(id) + 1000n), quantity: 1, plan_id }] };
}
function cancel(sub: HostingSubscription, time: number) {
  sub.status = 3;
  sub.canceled_at = iso(time);
  sub.renewal_mutations = null;
}
export function hostingSubscriptions(servers: OwnedGameServer[], mode: string | null = null): HostingSubscription[] {
  const now = Date.now();
  return servers.flatMap((server) => {
    const plan = plans.find((row) => row.sku_id === server.sku_id);
    if (!server.subscription_id || !plan) return [];
    const sub = subscription(server.subscription_id, plan.id, ROLE_SUBSCRIPTION_FIXTURE.paymentSource, 1, now - 12 * DAY);
    if (mode === "cancelled") cancel(sub, now - DAY);
    if (mode === "scheduled") sub.renewal_mutations = { items: [{ ...sub.items[0], plan_id: plans[0].id }] };
    return [sub];
  });
}
function matches({ body, params }: Req, { hosting }: MockState) {
  return hosting.subscriptions.some((row) => row.id === params[0]) ||
    isRecord(body.metadata) && ("game_server_name" in body.metadata || "game_server_region" in body.metadata) ||
    Array.isArray(body.items) && body.items.some((item) => isRecord(item) && plans.some((plan) => plan.id === item.plan_id));
}
function eligible(s: MockState) {
  const mode = s.hosting.mode;
  return !!mode && !["empty", "denied", "blocked"].includes(mode);
}
function prices(plan: typeof plans[number], s: MockState) {
  const user = s.referrals?.user ?? ME;
  return plan.prices[user.premium_type === 2 ? 4 : 0].country_prices.prices;
}
function supportedGateway(gateway: number, type?: number) {
  return enrollmentMethods.some((method) => method.gateway === gateway && (type == null || method.type === type));
}
function savedSource(s: MockState, id: unknown) {
  const sources = s.paymentSources.filter((source) => source.id === id);
  const source = sources[0];
  return sources.length === 1 && !source.invalid && supportedGateway(source.payment_gateway, source.type) ? source : undefined;
}
function invoice(s: MockState, plan: typeof plans[number], active: HostingSubscription | undefined, renewal: boolean, selected = prices(plan, s)[0]) {
  const previous = active && !renewal && plans.find((row) => row.id === active.items[0].plan_id);
  const now = Math.floor(Date.now() / 3600000) * 3600000;
  const start = active ? Date.parse(active.current_period_start) : now;
  const end = active ? Date.parse(active.current_period_end) : nextMonth(start);
  const subtotal = previous ? Math.round((selected.amount - prices(previous, s)[0].amount) * (end - now) / (end - start)) : selected.amount;
  return { total: subtotal, subtotal, tax: 0, tax_inclusive: false, currency: selected.currency,
    subscription_period_start: iso(renewal ? end : now), subscription_period_end: iso(renewal ? nextMonth(end) : end),
    invoice_items: [{ subscription_plan_id: plan.id, quantity: 1, amount: subtotal, subscription_plan_price: selected.amount }],
    checkout_context: { available_plans: [{ id: plan.id, price: selected }], allowed_currencies: prices(plan, s).map((price) => price.currency),
      payment_sources: s.paymentSources.map((row) => ({ id: row.id, enabled: !row.invalid && supportedGateway(row.payment_gateway, row.type) })) } };
}
const invalid = () => fail(400, 50035, "Invalid hosting subscription request");

function membership(s: MockState, id: string) {
  const rows = s.hosting.subscriptions.filter((row) => row.id === id);
  const sub = rows[0], now = Date.now();
  if (rows.length !== 1 || sub.user_id !== ME.id || sub.type !== 4 || sub.gift_subscription || sub.trial_id ||
      !supportedGateway(sub.payment_gateway) || ![1, 2, 3, 6, 7, 8, 9].includes(sub.status) ||
      !(Date.parse(sub.current_period_start) <= now && Date.parse(sub.current_period_end) > now) ||
      sub.items.length !== 1 || !snowflake(sub.items[0].id) || sub.items[0].quantity !== 1) return;
  const servers = s.hosting.servers.filter((row) => row.subscription_id === id && row.status !== "deleted");
  const server = servers[0], plan = plans.find((row) => row.id === sub.items[0].plan_id);
  if (servers.length !== 1 || !plan || server.sku_id !== plan.sku_id || server.game_id !== HOSTING.gameId) return;
  return { sub, server, plan };
}
function confirmed(body: Req["body"], due: number, renewal: { amount: number; currency: string }) {
  const today = body.expected_invoice_price, next = body.expected_renewal_price;
  return typeof body.purchase_token === "string" && body.purchase_token.trim() &&
    isRecord(today) && today.currency === renewal.currency && today.amount === due &&
    isRecord(next) && next.currency === renewal.currency && next.amount === renewal.amount;
}
function paymentError(req: Req, s: MockState, source: PaymentSource) {
  if (source.last_4 === "0002") return fail(400, 100010, "Card declined");
  return savedPaymentInitializationError(req, s.roleSubscriptions, source);
}

const manage: Handler = (req, s) => {
  const { method, path, body, params } = req;
  const member = membership(s, params[0]);
  if (!member) return invalid();
  const { sub, plan } = member;
  if (method === "DELETE") {
    if (sub.status === 3 || req.items || Object.keys(body).length) return invalid();
    cancel(sub, Date.now());
    return noContent();
  }

  const preview = path.endsWith("/preview");
  const sourceChange = "payment_source_id" in body, currencyChange = "currency" in body;
  if (sourceChange && currencyChange) return invalid();
  if (preview) {
    if (body.renewal !== true || body.apply_entitlements !== false ||
        Object.keys(body).some((key) => !["renewal", "apply_entitlements", "payment_source_id", "currency"].includes(key)) ||
        sub.status !== 1 && (sourceChange || currencyChange)) return invalid();
  } else {
    if (Object.keys(body).some((key) => !["status", "items", "currency", "payment_source_id", "payment_source_token", "return_url",
      "gateway_checkout_context", "purchase_token", "expected_invoice_price", "expected_renewal_price"].includes(key))) return invalid();
    if (sub.status === 3) {
      const item = Array.isArray(body.items) && body.items.length === 1 ? body.items[0] : null;
      if (body.status !== 1 || body.currency !== sub.currency || !isRecord(item) || item.id !== sub.items[0].id ||
          item.plan_id !== plan.id || item.quantity !== 1) return invalid();
    } else if (sub.status !== 1 || "status" in body || "items" in body || !sourceChange && !currencyChange) return invalid();
  }

  const scheduled = sub.status !== 3 && sub.renewal_mutations;
  const next = scheduled ? plans.find((row) => row.id === scheduled.items[0]?.plan_id) : plan;
  if (!next || scheduled && (scheduled.items.length !== 1 || scheduled.items[0].quantity !== 1 || next.price >= plan.price)) return invalid();
  const currency = currencyChange ? body.currency : sub.currency;
  const selected = prices(next, s).find((price) => price.currency === currency);
  if (!selected || sub.status === 1 && currencyChange && currency === sub.currency) return invalid();
  const source = savedSource(s, sourceChange ? body.payment_source_id : sub.payment_source_id);
  if (sourceChange && (!source || source.id === sub.payment_source_id)) return invalid();
  if (preview) return ok(invoice(s, next, sub, true, selected));
  if (!source || !confirmed(body, 0, selected)) return invalid();
  if (!sourceChange && (source.payment_gateway !== sub.payment_gateway || body.payment_source_token != null || body.return_url != null)) return invalid();
  if (sourceChange) {
    const error = paymentError(req, s, source);
    if (error) return error;
    sub.payment_source_id = source.id;
    sub.payment_gateway = source.payment_gateway;
  } else if (sub.status === 3) {
    sub.status = 1;
    sub.canceled_at = null;
    sub.renewal_mutations = null;
  } else sub.currency = selected.currency;
  return ok(sub);
};

const handle: Handler = (req, s) => {
  const { method, path, body, params } = req;
  const { hosting } = s;
  if (!eligible(s)) return fail(403, 690025, "Game server hosting is not available on this account.");
  const item = Array.isArray(body.items) && body.items.length === 1 ? body.items[0] : null;
  if (!isRecord(item) || item.quantity !== 1 || body.currency !== "usd" || typeof body.load_id !== "string" || !body.load_id.trim() || "status" in body) return invalid();
  const plan = plans.find((row) => row.id === item.plan_id);
  if (!plan) return invalid();
  const member = method === "PATCH" ? membership(s, params[0]) : undefined;
  const active = member?.sub, server = member?.server, previous = member?.plan;
  if (method === "PATCH") {
    if (!active || active.status !== 1 || active.currency !== body.currency || active.renewal_mutations ||
        active.items[0].id !== item.id || previous === plan || body.metadata != null) return invalid();
  } else if (item.id != null || hosting.servers.length >= hosting.maxServers) return invalid();
  const downgrade = previous != null && previous.price > plan.price;
  const source = savedSource(s, body.payment_source_id);
  if (body.payment_source_id != null && !source) return invalid();
  if (path.endsWith("/preview")) {
    if (body.metadata != null || typeof body.apply_entitlements !== "boolean" || body.renewal !== (downgrade || !body.apply_entitlements)) return invalid();
    return ok(invoice(s, plan, active, body.renewal));
  }
  if (!source || !confirmed(body, invoice(s, plan, active, downgrade).total, prices(plan, s)[0])) return invalid();
  const error = paymentError(req, s, source);
  if (error) return error;
  if (active && server) {
    const items = [{ ...active.items[0], plan_id: plan.id }];
    if (downgrade) active.renewal_mutations = { items };
    else {
      active.items = items;
      const target = mockGameServer(server.id, active.id, plan.sku_id, server.name, server.region_id);
      server.sku_id = target.sku_id;
      server.plan_name = target.plan_name;
      server.max_players_count = target.max_players_count;
      server.status = "starting";
    }
    active.payment_source_id = source.id;
    active.payment_gateway = source.payment_gateway;
    return ok(active);
  }
  if (!isRecord(body.metadata)) return invalid();
  const { game_server_name: name, game_server_region: region } = body.metadata;
  if (typeof name !== "string" || !name.trim() || name !== name.trim() || name.length > 32 || /[/\\]/.test(name) || region !== HOSTING.region) return invalid();
  const now = Date.now(), index = hosting.subscriptions.length;
  const created = subscription(sf(now, 82000 + index), plan.id, source.id, source.payment_gateway, now);
  hosting.subscriptions.push(created);
  hosting.servers.push(mockGameServer(sf(now, 83000 + index), created.id, plan.sku_id, name, region));
  return ok(created);
};

export const hostingBillingRoutes: Route[] = [
  { method: "GET", pattern: /^\/store\/published-listings\/skus\/(\d+)\/subscription-plans$/,
    matches: ({ params }) => plans.some((plan) => plan.sku_id === params[0]),
    handler: ({ params }, s) => eligible(s) || s.hosting.subscriptions.length ? ok(plans.filter((plan) => plan.sku_id === params[0])) : notFound("plan") },
  { method: "POST", pattern: /^\/users\/@me\/billing\/subscriptions(?:\/preview)?$/, matches, handler: handle },
  { method: "DELETE", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)$/,
    matches: ({ params }, s) => s.hosting.subscriptions.some((row) => row.id === params[0]), handler: manage },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)(?:\/preview)?$/, matches,
    handler: (req, s) => "load_id" in req.body ? handle(req, s) : manage(req, s) },
];
