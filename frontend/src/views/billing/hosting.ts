import { t } from "@/i18n";
import { challenged, DiscordAPIError, sendInSession, sendRequest } from "@/stores/actions/messages";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { codedLinkSession } from "@/stores/codedLinks";
import { getUserExperimentBucket } from "@/stores/experiments";
import { hostingEnabled } from "@/stores/gameServerAccess";
import { refreshOwnedGameServers, useOwnedGameServers } from "@/stores/ownedGameServers";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { shopDiscount } from "../gameServers/catalog";
import type { BoostPlan } from "../guildSpace/boosts/checkoutData";
import { billingAccess, externalSubscription, purchaseFields, sameInvoice, samePaymentSource, validateInvoice,
  type InvoicePreview, type PaymentSource, type SubscriptionPlan } from "./data";
import { prepareSavedPayment } from "./provider";

export interface HostingOrder {
  account: string; session: number; gameId: string; gameName: string; skuId: string; planName: string; planGroup: string[];
  amount: number; currency: string; serverName: string; regionId: string;
  active?: { subscriptionId: string; serverId: string; skuId: string; upgrade: boolean };
  current(): boolean;
  canSubmit(): boolean;
  revalidate(): Promise<void>;
}
interface HostingItem { id?: string; plan_id: string; quantity: number }
export interface HostingReceipt {
  id: string; type: 4; user_id: string; status: number; currency: string; payment_source_id: string; payment_gateway: number;
  current_period_start: string; current_period_end: string; items: HostingItem[];
  renewal_mutations?: { items: HostingItem[] } | null; gift_subscription?: unknown; trial_id?: string | null;
}
export interface HostingReview {
  order: HostingOrder; account: string; guildId: null; login: AbortSignal; mounted(): boolean; assertCurrent(): void;
  plan: SubscriptionPlan; active?: HostingReceipt; priorIds: Set<string>; loadId: string;
  paymentSources: PaymentSource[]; paymentSourceId: string | null; invoice: InvoicePreview; renewal: InvoicePreview;
  country: string | null; statutory: boolean;
}

const subscriptions = "/users/@me/billing/subscriptions";
const delivery = murmurhash3("2026-12-eea-uk-immediate-delivery-checkbox");
const statutory = () => getUserExperimentBucket(delivery) === 1;
const invalid = () => new Error(t("teWe5G"));
const unavailable = () => new Error(t("Tdb5qb"));
const changed = () => new Error(t("UqJCz6"));
const completed = new WeakSet<HostingOrder>();

export function hostingAction({ active }: HostingOrder) {
  return t(active ? active.upgrade ? "yUWVlo" : "UGbET9" : "YScQSF");
}
export function hostingSourceEnabled(quote: HostingReview, id: string) {
  return [quote.invoice, quote.renewal].every(({ checkout_context }) => {
    const sources = checkout_context?.payment_sources;
    if (!sources) return true;
    const rows = sources.filter((row) => row.id === id);
    return rows.length === 1 && rows[0].enabled === true;
  });
}
function validOwner(sub: HostingReceipt, order: HostingOrder) {
  return snowflake(sub?.id) && sub.type === 4 && sub.status === 1 && sub.user_id === order.account && sub.currency === order.currency &&
    !sub.gift_subscription && !sub.trial_id && Number.isSafeInteger(sub.payment_gateway) && !externalSubscription(sub.payment_gateway) &&
    snowflake(sub.payment_source_id) &&
    Date.parse(sub.current_period_start) <= Date.now() && Date.parse(sub.current_period_end) > Date.now() &&
    sub.items?.length === 1 && sub.items[0].quantity === 1;
}
function switchTarget(order: HostingOrder, inventory: HostingReceipt[]) {
  const { active, planGroup, skuId } = order;
  if (!active) {
    if (!order.serverName.trim() || order.serverName.trim().length > 32 || /[/\\]/.test(order.serverName) || !order.regionId.trim()) throw invalid();
    return;
  }
  const from = planGroup.indexOf(active.skuId), to = planGroup.indexOf(skuId);
  if (order.serverName || order.regionId || !snowflake(active.serverId) || from < 0 || from === to || active.upgrade !== (to > from)) throw invalid();
  const rows = inventory.filter((row) => row.id === active.subscriptionId);
  const sub = rows[0];
  if (rows.length !== 1 || !validOwner(sub, order) || sub.renewal_mutations || !snowflake(sub.items[0].id)) throw invalid();
  return sub;
}

function monthly(row: BoostPlan, sku: string, currency: string, sourceId: string | null): SubscriptionPlan {
  if (row?.sku_id !== sku || !snowflake(row.id) || row.interval !== 1 || row.interval_count !== 1) throw invalid();
  const lanes = row.prices;
  function priceFor(lane: 0 | 4) {
    const prices = lanes?.[lane];
    const local = sourceId ? prices?.payment_source_prices?.[sourceId] : undefined;
    return (local?.length ? local : prices?.country_prices?.prices)?.find((p) => p.currency === currency);
  }
  const base = lanes == null ? { currency: row.currency, amount: row.price } : priceFor(0);
  const discount = shopDiscount(getCurrentUser()) ? priceFor(4) : undefined;
  const price = discount && base && discount.amount < base.amount ? discount : base;
  if (!price || price.currency !== currency || !Number.isSafeInteger(price.amount) || price.amount <= 0) throw changed();
  return { id: row.id, sku_id: sku, currency, price: price.amount, interval: 1, interval_count: 1 };
}
function request({ plan, active, paymentSourceId, loadId }: Pick<HostingReview, "plan" | "active" | "paymentSourceId" | "loadId">) {
  return { method: active ? "PATCH" : "POST", path: active ? `${subscriptions}/${active.id}` : subscriptions,
    body: { items: [{ ...(active && { id: active.items[0].id }), plan_id: plan.id, quantity: 1 }],
      payment_source_id: paymentSourceId, currency: plan.currency, load_id: loadId } } as const;
}
function checkInvoice(invoice: InvoicePreview, plan: SubscriptionPlan, renewal: boolean, oldPlan?: string) {
  validateInvoice(invoice, plan, renewal);
  const context = invoice.checkout_context?.available_plans?.filter((row) => row.id === plan.id);
  const items = invoice.invoice_items?.filter((row) => row.subscription_plan_id != null);
  const selected = items?.filter((row) => row.subscription_plan_id === plan.id);
  if (context && (context.length !== 1 || context[0].price.currency !== plan.currency || context[0].price.amount !== plan.price) ||
    invoice.tax < 0 || invoice.total !== invoice.subtotal + (invoice.tax_inclusive ? 0 : invoice.tax) ||
    !(Date.parse(invoice.subscription_period_end) > Date.now()) || selected?.length !== 1 || selected[0].quantity !== 1 ||
    "subscription_plan_price" in selected[0] && selected[0].subscription_plan_price !== plan.price ||
    items?.some((row) => row.subscription_plan_id !== plan.id && (row.subscription_plan_id !== oldPlan || row.amount > 0)) ||
    renewal && (selected[0].amount !== plan.price || invoice.subtotal !== plan.price) || !renewal && invoice.subtotal > plan.price) throw changed();
}

export async function prepareHostingCheckout(order: HostingOrder, sourceId?: string, loadId: string = crypto.randomUUID(), mounted = () => true): Promise<HostingReview> {
  const { account, session, planGroup, skuId, currency } = order;
  const login = codedLinkSession();
  const panel = privatePanelSession(() => mounted() && hostingEnabled() && order.current());
  function assertCurrent() {
    billingAccess(null, account, session);
    login.throwIfAborted();
    panel.assertCurrent();
    if (!getCurrentUser()?.verified) throw new Error(t("0LgOKH"));
    if (completed.has(order)) throw invalid();
  }
  assertCurrent();
  if (!planGroup.includes(skuId) || !planGroup.every(snowflake) || new Set(planGroup).size !== planGroup.length || !/^[a-z]{3}$/i.test(currency)) throw invalid();
  const [inventory, sources] = await Promise.all([
    panel.request<HostingReceipt[]>("GET", subscriptions), panel.request<PaymentSource[]>("GET", "/users/@me/billing/payment-sources"),
  ]);
  assertCurrent();
  const active = switchTarget(order, inventory);
  const priorIds = new Set(inventory.filter((row) => row.type === 4).map((row) => row.id));
  const paymentSources = sources.filter((row) => snowflake(row.id) && !row.invalid && row.type !== 19 && !externalSubscription(row.payment_gateway));
  const source = sourceId ? paymentSources.find((row) => row.id === sourceId) : paymentSources.find((row) => row.id === active?.payment_source_id) ??
    paymentSources.find((row) => row.default) ?? paymentSources[0];
  if (sourceId && !source || source && sources.filter((row) => row.id === source.id).length !== 1) throw unavailable();
  const paymentSourceId = source?.id ?? null;
  const skus = active ? planGroup : [skuId];
  const plans = await Promise.all(skus.map(async (sku) => {
    const rows = await panel.request<BoostPlan[]>("GET", `/store/published-listings/skus/${sku}/subscription-plans`, undefined,
      source ? { payment_source_id: [source.id] } : undefined);
    assertCurrent();
    return monthly(rows[0], sku, currency, paymentSourceId);
  }));
  assertCurrent();
  const plan = plans[skus.indexOf(skuId)];
  if (new Set(plans.map((row) => row.id)).size !== plans.length || plan.price !== order.amount ||
      order.active && active?.items[0].plan_id !== plans[planGroup.indexOf(order.active.skuId)].id) throw changed();
  const quote = { order, account, login, mounted, assertCurrent, priorIds, active, plan, paymentSources, paymentSourceId, loadId };
  const { method, path, body } = request(quote);
  const downgrade = order.active?.upgrade === false;
  const [invoice, renewal] = await Promise.all([true, false].map((apply_entitlements) => panel.request<InvoicePreview>(method, `${path}/preview`,
    { ...body, apply_entitlements, renewal: downgrade || !apply_entitlements })));
  assertCurrent();
  checkInvoice(invoice, plan, downgrade, active?.items[0].plan_id);
  checkInvoice(renewal, plan, true);
  const due = active?.current_period_end ?? invoice.subscription_period_end;
  if (new Date(renewal.subscription_period_start).toDateString() !== new Date(due).toDateString() || !(Date.parse(renewal.subscription_period_end) > Date.parse(due)) ||
    !downgrade && Date.parse(invoice.subscription_period_end) !== Date.parse(due) || downgrade && !sameInvoice(invoice, renewal)) throw changed();
  return { ...quote, guildId: null, invoice, renewal, country: useUserStore.getState().countryCode, statutory: statutory() };
}
export class HostingPriceChanged extends Error {
  constructor(readonly checkout: HostingReview) { super(t("UqJCz6")); }
}

export async function purchaseHosting(checkout: HostingReview, accepted: boolean, submitting: (pending?: boolean) => void) {
  const { order, account, plan, active, paymentSourceId, loadId, login, assertCurrent } = checkout;
  function consent() {
    assertCurrent();
    if (!accepted || checkout.country !== useUserStore.getState().countryCode || checkout.statutory !== statutory()) throw new Error(t("XdvBLS"));
  }
  consent();
  const source = checkout.paymentSources.find((row) => row.id === paymentSourceId);
  if (!source || !hostingSourceEnabled(checkout, source.id)) throw unavailable();
  await order.revalidate();
  consent();
  const fresh = await prepareHostingCheckout(order, source.id, loadId, checkout.mounted);
  consent();
  const current = fresh.paymentSources.find((row) => row.id === source.id);
  if (!current || !samePaymentSource(current, source) || !hostingSourceEnabled(fresh, source.id)) throw unavailable();
  if (fresh.active?.items[0].id !== active?.items[0].id || fresh.active?.items[0].plan_id !== active?.items[0].plan_id ||
      fresh.active?.current_period_end !== active?.current_period_end || fresh.active?.payment_source_id !== active?.payment_source_id ||
      !active && [...fresh.priorIds].some((id) => !checkout.priorIds.has(id))) throw invalid();
  if (fresh.plan.id !== plan.id || fresh.plan.price !== plan.price || !sameInvoice(fresh.invoice, checkout.invoice) ||
      !sameInvoice(fresh.renewal, checkout.renewal)) throw new HostingPriceChanged(fresh);
  if (!order.canSubmit()) throw invalid();
  const options = await prepareSavedPayment(null, account, current, !!active, consent);
  consent();
  const { method, path, body } = request(fresh);
  const payment = { ...body, ...options, ...purchaseFields(),
    ...(!active && { metadata: { game_server_name: order.serverName.trim(), game_server_region: order.regionId } }),
    expected_invoice_price: { amount: fresh.invoice.total, currency: plan.currency }, expected_renewal_price: { amount: plan.price, currency: plan.currency } };
  const result = await sendInSession(async (proof) => {
    if (!order.canSubmit()) throw invalid();
    submitting();
    const reply = await sendRequest<HostingReceipt>(method, path, null, payment, proof);
    if (challenged(reply)) submitting(false);
    return reply;
  }, consent, login);
  consent();
  return result.status === 200 || result.status === 201 ? result.body : undefined;
}

export function hostingReceipt(checkout: HostingReview, sub: HostingReceipt) {
  const { order, active, paymentSourceId, plan, priorIds } = checkout;
  if (!validOwner(sub, order) || sub.payment_source_id !== paymentSourceId || (active ? sub.id !== active.id : priorIds.has(sub.id)) ||
      new Date(sub.current_period_end).toDateString() !== new Date(active?.current_period_end ?? checkout.invoice.subscription_period_end).toDateString()) return false;
  if (!active || order.active?.upgrade) return sub.items[0].plan_id === plan.id && !sub.renewal_mutations;
  const next = sub.renewal_mutations?.items;
  return sub.items[0].plan_id === active.items[0].plan_id && next?.length === 1 && next[0].quantity === 1 && next[0].plan_id === plan.id;
}

export async function reconcileHosting(checkout: HostingReview, receipt?: HostingReceipt, current = checkout.order.current) {
  const { order, login } = checkout;
  const panel = privatePanelSession(() => !login.aborted && hostingEnabled() && current() && order.account === getCurrentUser()?.id);
  billingAccess(null, order.account, order.session);
  panel.assertCurrent();
  const rows = receipt ? [receipt] : await panel.request<HostingReceipt[]>("GET", subscriptions);
  panel.assertCurrent();
  const matches = rows.filter((sub) => hostingReceipt(checkout, sub));
  if (matches.length !== 1) return;
  const sub = matches[0];
  await refreshOwnedGameServers();
  panel.assertCurrent();
  const inventory = useOwnedGameServers.getState();
  if (inventory.status !== "ready") return;
  const owned = inventory.servers.filter((server) => server.subscription_id === sub.id && server.status !== "deleted");
  const server = owned[0];
  if (owned.length !== 1 || !snowflake(server.id) || server.game_id !== order.gameId ||
    server.sku_id !== (order.active && !order.active.upgrade ? order.active.skuId : order.skuId) ||
    (order.active ? server.id !== order.active.serverId : server.name !== order.serverName.trim() || server.region_id !== order.regionId)) return;
  completed.add(order);
  return sub;
}

export function hostingError(error: unknown) {
  return error instanceof DiscordAPIError ? new DiscordAPIError(error.status, { code: error.code, message: t("teWe5G") }) : error;
}
