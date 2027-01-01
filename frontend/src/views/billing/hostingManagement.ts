import { t } from "@/i18n";
import { hostingTarget, subscriptionInventory, type HostingTarget } from "@/stores/actions/billing";
import { challenged, DiscordAPIError, sendInSession, sendRequest } from "@/stores/actions/messages";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { hostingPaymentsEnabled } from "@/stores/gameServerAccess";
import { billingGameServers, type OwnedGameServer } from "@/stores/ownedGameServers";
import { getCurrentUser } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import type { AppSubscription } from "../discoverApps/storeData";
import type { AppChange } from "./appManagement";
import { externalSubscription, purchaseFields, samePaymentSource, validateInvoice,
  type InvoicePreview, type PaymentSource, type SubscriptionPlan } from "./data";
import { authenticatePayment, prepareSavedPayment } from "./provider";

export type HostingChange = AppChange;
export interface HostingMember { target: HostingTarget; server: OwnedGameServer }
export interface HostingChangeReview {
  member: HostingMember;
  change: HostingChange;
  price?: { amount: number; currency: string; total: number };
}
interface Options {
  methods: PaymentSource[]; sourceId?: string | null; currencies: string[]; gateways?: number[] | null; price: NonNullable<HostingChangeReview["price"]>;
}
interface Renewal extends InvoicePreview {
  checkout_context?: InvoicePreview["checkout_context"] & { allowed_currencies?: string[] };
}
interface Authority {
  session: PrivatePanelSession;
  sourceId?: string | null;
  gateway?: number;
  method?: PaymentSource;
  renewalEnd?: number;
  sent: boolean;
}

const root = "/users/@me/billing/subscriptions";
const invalid = () => new Error(t("teWe5G"));
const unavailable = () => new Error(t("Tdb5qb"));
const changed = () => new Error(t("UqJCz6"));
const changing = new Set<string>();
const displayed = new WeakMap<HostingMember, { session: PrivatePanelSession; options?: Options }>();
const reviews = new WeakMap<HostingChangeReview, Authority>();

function access(session: PrivatePanelSession, target: HostingTarget, kind: HostingChange["kind"]) {
  session.assertCurrent();
  if (target.account !== session.account || target.external || target.end <= Date.now()) throw invalid();
  if (kind === "cancel") {
    if (![1, 2, 6, 7, 8, 9].includes(target.status)) throw invalid();
    return;
  }
  if (kind === "resume" ? target.status !== 3 : target.status !== 1 || !hostingPaymentsEnabled()) throw invalid();
  if (!getCurrentUser()?.verified) throw new Error(t("0LgOKH"));
}

async function inventory(session: PrivatePanelSession, { target, server }: HostingMember) {
  const [subscriptions, servers] = await Promise.all([subscriptionInventory(session), billingGameServers(session)]);
  session.assertCurrent();
  const rows = subscriptions.filter((row) => row?.id === target.id);
  const owned = servers.filter((row) => row.subscription_id === target.id || row.id === server.id);
  const current = owned[0];
  if (rows.length !== 1 || owned.length !== 1 || current.id !== server.id || current.subscription_id !== target.id ||
      server.subscription_id !== target.id || current.status === "deleted" || server.status === "deleted" ||
      current.sku_id !== server.sku_id || current.game_id !== server.game_id || current.region_id !== server.region_id ||
      current.name !== server.name || current.plan_name !== server.plan_name || current.entitlement_id !== server.entitlement_id) return;
  const sub = rows[0], actual = hostingTarget(sub, session.account);
  const pending = sub.renewal_mutations?.items?.[0];
  if (!actual || actual.external || actual.account !== target.account || actual.planId !== target.planId || actual.itemId !== target.itemId ||
      actual.start !== target.start || actual.end !== target.end || pending?.id != null && pending.id !== target.itemId ||
      "canceled_at" in sub && sub.canceled_at != null && (typeof sub.canceled_at !== "string" || !Number.isFinite(Date.parse(sub.canceled_at)))) return;
  return { sub, actual };
}

async function current(session: PrivatePanelSession, member: HostingMember) {
  const found = await inventory(session, member);
  const { target } = member;
  if (!found || found.actual.status !== target.status || found.actual.renewalId !== target.renewalId ||
      found.actual.currency !== target.currency) throw invalid();
  return found.sub;
}

function identity({ id, type, payment_gateway, last_4, brand, email, username, bank }: PaymentSource): PaymentSource {
  return Object.freeze({ id, type, payment_gateway, last_4, brand, email, username, bank });
}

function eligible(source: PaymentSource, sub: AppSubscription, invoice: Renewal) {
  const gateways = sub.eligible_payment_gateways;
  const context = invoice.checkout_context?.payment_sources?.filter((row) => row.id === source.id);
  return snowflake(source.id) && !source.invalid && Number.isSafeInteger(source.type) && source.type > 0 && source.type !== 19 &&
    Number.isSafeInteger(source.payment_gateway) && source.payment_gateway > 0 && !externalSubscription(source.payment_gateway) &&
    (gateways == null || Array.isArray(gateways) && (!gateways.length || gateways.includes(source.payment_gateway))) &&
    (!context || context.length === 1 && context[0].enabled === true);
}

function priceFor(invoice: Renewal, target: HostingTarget, change?: HostingChange) {
  const { currency, subtotal: amount, total, tax, tax_inclusive, checkout_context: context } = invoice;
  const id = target.status === 3 ? target.planId : target.renewalId ?? target.planId;
  const expected = change?.kind === "currency" ? change.currency : target.currency;
  const allowed = context?.allowed_currencies;
  if (!/^[a-z]{3}$/i.test(currency) || currency !== expected && change?.kind !== "source" ||
      (currency !== target.currency || allowed != null) && (!Array.isArray(allowed) || !allowed.includes(currency))) throw unavailable();
  validateInvoice(invoice, { id, currency, price: amount }, true);
  const plans = context?.available_plans?.filter((plan) => plan.id === id);
  const line = invoice.invoice_items?.[0];
  if (Date.parse(invoice.subscription_period_start) !== target.end || !(Date.parse(invoice.subscription_period_end) > target.end) ||
      amount <= 0 || tax < 0 || total !== amount + (tax_inclusive ? 0 : tax) || invoice.invoice_items?.length !== 1 ||
      !line || line.subscription_plan_id !== id || line.quantity !== 1 || line.amount !== amount ||
      "subscription_plan_price" in line && line.subscription_plan_price !== amount ||
      plans && (plans.length !== 1 || plans[0].price.currency !== currency || plans[0].price.amount !== amount)) throw changed();
  return Object.freeze({ amount, currency, total });
}

async function quote(session: PrivatePanelSession, { target, server }: HostingMember, change?: HostingChange) {
  const [plans, methods, invoice] = await Promise.all([
    session.request<SubscriptionPlan[]>("GET", `/store/published-listings/skus/${server.sku_id}/subscription-plans`, undefined, { include_unpublished: ["false"] }),
    session.request<PaymentSource[]>("GET", "/users/@me/billing/payment-sources"),
    session.request<Renewal>("PATCH", `${root}/${target.id}/preview`, { renewal: true, apply_entitlements: false,
      ...(change?.kind === "source" && { payment_source_id: change.sourceId }), ...(change?.kind === "currency" && { currency: change.currency }) }),
  ]);
  access(session, target, change?.kind ?? "source");
  const matches = plans.filter((row) => row.id === target.planId);
  const plan = matches[0];
  if (matches.length !== 1 || plan.sku_id !== server.sku_id || plan.interval !== 1 || plan.interval_count !== 1 ||
      !Number.isSafeInteger(plan.price) || plan.price <= 0 || !/^[a-z]{3}$/i.test(plan.currency)) throw invalid();
  if (new Set(methods.map((row) => row.id)).size !== methods.length) throw unavailable();
  return { methods, invoice, price: priceFor(invoice, target, change) };
}

export async function hostingPaymentOptions(session: PrivatePanelSession, member: HostingMember): Promise<Options> {
  access(session, member.target, "source");
  const entry: { session: PrivatePanelSession; options?: Options } = { session };
  displayed.set(member, entry);
  const sub = await current(session, member);
  access(session, member.target, "source");
  const { methods, invoice, price } = await quote(session, member);
  if (displayed.get(member) !== entry) throw invalid();
  const options = { methods: methods.filter((row) => eligible(row, sub, invoice)).map(identity), sourceId: sub.payment_source_id, price,
    currencies: invoice.checkout_context?.allowed_currencies?.filter((value) => /^[a-z]{3}$/i.test(value)) ?? [], gateways: sub.eligible_payment_gateways };
  Object.freeze(options.methods);
  Object.freeze(options.currencies);
  entry.options = Object.freeze(options);
  return options;
}

async function check(session: PrivatePanelSession, member: HostingMember, change: HostingChange, guard: () => void) {
  guard();
  const sub = await current(session, member);
  guard();
  const prior = { sourceId: sub.payment_source_id, gateway: sub.payment_gateway };
  if (change.kind === "cancel") return { prior };
  if ("trial_id" in sub && sub.trial_id != null) throw invalid();
  const id = change.kind === "source" ? change.sourceId : sub.payment_source_id;
  if (!snowflake(id) || change.kind === "source" && id === sub.payment_source_id ||
      change.kind === "currency" && (change.currency === member.target.currency || !/^[a-z]{3}$/i.test(change.currency))) throw unavailable();
  const { invoice, methods, price } = await quote(session, member, change);
  guard();
  const source = methods.find((row) => row.id === id);
  if (!source || !eligible(source, sub, invoice) || change.kind !== "source" && sub.payment_gateway !== source.payment_gateway) throw unavailable();
  return { prior, source, price, renewalEnd: Date.parse(invoice.subscription_period_end) };
}

export async function reviewHostingChange(session: PrivatePanelSession, member: HostingMember, change: HostingChange): Promise<HostingChangeReview> {
  const shown = displayed.get(member);
  const options = shown?.options;
  const payment = change.kind === "source" || change.kind === "currency";
  if (payment && (!options || shown?.session !== session || change.kind === "currency" && !options.currencies.includes(change.currency) ||
      change.kind === "source" && !options.methods.some((row) => row.id === change.sourceId))) throw unavailable();
  const { id, name, game_id, sku_id, region_id, plan_name, subscription_id, entitlement_id, status } = member.server;
  const server = Object.freeze({ id, name, game_id, sku_id, region_id, plan_name, subscription_id, entitlement_id, status });
  const pinned = Object.freeze({ target: Object.freeze({ ...member.target }), server });
  const action = Object.freeze({ ...change });
  const fresh = await check(session, pinned, action, () => access(session, pinned.target, action.kind));
  if (payment) {
    const selected = options?.methods.find((row) => row.id === fresh.source?.id);
    if (displayed.get(member) !== shown || fresh.prior.sourceId !== options?.sourceId || !selected || !fresh.source ||
        !samePaymentSource(fresh.source, selected)) throw unavailable();
  }
  const review = Object.freeze({ member: pinned, change: action, price: fresh.price });
  reviews.set(review, { session, ...fresh.prior, method: fresh.source && identity(fresh.source), renewalEnd: fresh.renewalEnd, sent: false });
  return review;
}

export async function hostingChangeApplied(session: PrivatePanelSession, review: HostingChangeReview): Promise<boolean> {
  session.assertCurrent();
  const state = reviews.get(review);
  if (!state?.sent || state.session !== session) return false;
  const { member, change, price } = review;
  const found = await inventory(session, member);
  if (!found) return false;
  const { sub, actual } = found;
  const expected = change.kind === "source" ? change.sourceId : state.sourceId;
  return actual.status === (change.kind === "cancel" ? 3 : 1) && actual.currency === (price?.currency ?? member.target.currency) &&
    actual.renewalId === (change.kind === "cancel" || change.kind === "resume" ? undefined : member.target.renewalId) &&
    sub.payment_source_id === expected && sub.payment_gateway === (state.method?.payment_gateway ?? state.gateway);
}

export async function applyHostingChange(session: PrivatePanelSession, review: HostingChangeReview, onPending: (pending: boolean) => void, signal: AbortSignal): Promise<boolean> {
  const { member, change, price } = review;
  const { target } = member;
  const state = reviews.get(review);
  const guard = () => { signal.throwIfAborted(); access(session, target, change.kind); };
  guard();
  if (!state || state.session !== session || state.sent || changing.has(target.id)) throw new Error(t("pfChQr"));
  changing.add(target.id);
  try {
    const fresh = await check(session, member, change, guard);
    if (fresh.prior.sourceId !== state.sourceId || fresh.prior.gateway !== state.gateway) throw unavailable();
    const path = `${root}/${target.id}`;
    let body: Record<string, unknown> | undefined;
    if (change.kind !== "cancel") {
      if (!price || !fresh.price || fresh.price.amount !== price.amount || fresh.price.currency !== price.currency ||
          fresh.price.total !== price.total || state.renewalEnd !== fresh.renewalEnd) throw changed();
      if (!state.method || !fresh.source || !samePaymentSource(fresh.source, state.method)) throw unavailable();
      const options = await prepareSavedPayment(null, session.account, change.kind === "source" ? fresh.source : undefined, true, guard);
      guard();
      body = { ...options, ...purchaseFields(),
        ...(change.kind === "resume" && { status: 1, items: [{ id: target.itemId, plan_id: target.planId, quantity: 1 }], currency: target.currency }),
        ...(change.kind === "source" && { payment_source_id: change.sourceId }), ...(change.kind === "currency" && { currency: change.currency }),
        expected_invoice_price: { amount: 0, currency: price.currency }, expected_renewal_price: { amount: price.amount, currency: price.currency } };
    }
    const method = change.kind === "cancel" ? "DELETE" : "PATCH";
    try {
      await sendInSession(async (proof) => {
        onPending(true);
        guard();
        state.sent = true;
        const reply = await sendRequest(method, path, null, body, proof);
        if (challenged(reply)) { state.sent = false; onPending(false); }
        return reply;
      }, guard, signal);
    } catch (error) {
      guard();
      if (!(error instanceof DiscordAPIError)) throw new Error(t("5mlOCW"));
      if (change.kind === "cancel" || (error.code !== 100029 && error.code !== 100047) || !snowflake(error.body.payment_id)) {
        if (error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 409) {
          state.sent = false;
          onPending(false);
        }
        throw new DiscordAPIError(error.status, { code: error.code });
      }
      await authenticatePayment(null, session.account, error.body.payment_id, fresh.source, error.body.adyen_redirect_url, undefined, guard);
    }
    guard();
    const verified = await hostingChangeApplied(session, review);
    guard();
    return verified;
  } finally { changing.delete(target.id); }
}
