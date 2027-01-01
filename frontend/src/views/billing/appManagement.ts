import type { DirectoryApplication } from "@/discord/appDirectory";
import { t } from "@/i18n";
import { appMembership, subscriptionInventory, type AppMembership } from "@/stores/actions/billing";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { challenged, DiscordAPIError, sendInSession, sendRequest } from "@/stores/actions/messages";
import { isApplicationInTestMode } from "@/stores/testMode";
import { snowflake } from "@/utils/snowflake";
import { validPrice, type Benefit } from "../discoverApps/listings";
import { directoryProducts, planPrice, type AppSubscription } from "../discoverApps/storeData";
import { billingAccess, purchaseFields, type InvoicePreview, type PaymentSource, type SubscriptionPlan } from "./data";
import { authenticatePayment, prepareSavedPayment } from "./provider";

interface Tier {
  id: string; application_id: string; name: string; sku_flags: number; published: boolean; soft_deleted?: boolean;
  available?: boolean; store_listing_benefits?: Benefit[]; subscription_plans: (SubscriptionPlan & { name?: string })[];
}
interface Group { id: string; subscription_listings: Tier[] }
interface Renewal extends InvoicePreview {
  checkout_context?: InvoicePreview["checkout_context"] & { allowed_currencies?: string[] };
}
export type AppChange = { kind: "cancel" } | { kind: "resume" } | { kind: "source"; sourceId: string } | { kind: "currency"; currency: string };
const root = "/users/@me/billing/subscriptions";
const changing = new Set<string>();

function samePlan(a: AppMembership, b: AppMembership) {
  return a.id === b.id && a.account === b.account && a.guildId === b.guildId && a.planId === b.planId && a.renewalId === b.renewalId &&
    a.status === b.status && a.start === b.start && a.end === b.end && a.external === b.external && a.currency === b.currency;
}

async function current(session: PrivatePanelSession, target: AppMembership) {
  const matches = (await subscriptionInventory(session)).filter((row) => row.id === target.id);
  const sub = matches.length === 1 && matches[0];
  const actual = sub && appMembership(sub, session.account);
  if (!sub || !actual || !samePlan(actual, target)) throw new Error(t("teWe5G"));
  return sub;
}

async function lookup(session: PrivatePanelSession, target: AppMembership) {
  const group = await session.request<Group>("GET", `/subscription-plans/${target.planId}/subscription-group-listing`);
  const members = group.subscription_listings;
  const candidates = members.filter((tier) => tier.subscription_plans.some((plan) => plan.id === target.planId));
  const tier = candidates[0];
  const scope = target.guildId ? 128 : 256;
  if (!snowflake(group.id) || candidates.length !== 1 || !snowflake(tier.id) || !snowflake(tier.application_id) ||
      (tier.sku_flags & 384) !== scope) throw new Error(t("teWe5G"));
  const plans = new Map<string, Tier["subscription_plans"][number]>();
  for (const row of members) {
    if (row.application_id !== tier.application_id || (row.sku_flags & 384) !== scope) throw new Error(t("teWe5G"));
    for (const plan of row.subscription_plans) {
      if (!snowflake(plan.id) || plans.has(plan.id) || plan.sku_id !== row.id || !validPrice({ amount: plan.price, currency: plan.currency })) throw new Error(t("teWe5G"));
      plans.set(plan.id, plan);
    }
  }
  const plan = plans.get(target.planId), renewal = target.renewalId && target.status !== 3 ? plans.get(target.renewalId) : undefined;
  if (!plan || target.renewalId && !plans.has(target.renewalId)) throw new Error(t("teWe5G"));
  const app = await session.request<DirectoryApplication>("GET", `/applications/${tier.application_id}/public`).catch(() => undefined);
  session.assertCurrent();
  if (app && app.id !== tier.application_id) throw new Error(t("teWe5G"));
  return {
    app: { id: tier.application_id, name: app?.name?.trim() || t("7kqy7W"), icon: app?.icon }, tierId: tier.id, name: plan.name || tier.name?.trim() || t("sqkbMK"), benefits: tier.store_listing_benefits ?? [],
    plan, renewal, groupId: group.id, retired: !!tier.soft_deleted || tier.available === false || !tier.published || !(tier.sku_flags & 4),
    alternatives: members.some((row) => row.id !== tier.id && row.published && !row.soft_deleted && row.available !== false),
  };
}

function quote(session: PrivatePanelSession, target: AppMembership, change?: AppChange) {
  return session.request<Renewal>("PATCH", `${root}/${target.id}/preview`, {
    renewal: true, apply_entitlements: false,
    ...(change?.kind === "source" && { payment_source_id: change.sourceId }),
    ...(change?.kind === "currency" && { currency: change.currency }),
  });
}

function validate(invoice: Renewal) {
  if (!validPrice({ amount: invoice.total, currency: invoice.currency }) || !Number.isSafeInteger(invoice.subtotal) || invoice.subtotal < 0) {
    throw new Error(t("teWe5G"));
  }
  return { amount: invoice.subtotal, currency: invoice.currency, total: invoice.total };
}

function sources(session: PrivatePanelSession, sub: AppSubscription) {
  return session.request<PaymentSource[]>("GET", "/users/@me/billing/payment-sources").then((rows) => rows.filter((row) =>
    snowflake(row.id) && !row.invalid && row.type !== 19 && (!sub.eligible_payment_gateways?.length || sub.eligible_payment_gateways.includes(row.payment_gateway))));
}

export async function managedApp(session: PrivatePanelSession, target: AppMembership) {
  const sub = await current(session, target);
  const details = await lookup(session, target);
  const [invoice, methods] = await Promise.all([
    quote(session, target).catch(() => undefined),
    target.external ? [] : sources(session, sub).catch(() => []),
  ]);
  session.assertCurrent();
  const line = invoice?.invoice_items?.find((row) => row.subscription_plan_id === target.planId);
  const price = line && invoice && validPrice({ amount: line.amount, currency: invoice.currency }) && line.quantity === 1 ? line.amount : undefined;
  if (price == null && details.plan.currency !== target.currency) {
    const path = `/store/published-listings/skus/${details.tierId}/subscription-plans`;
    const options = await session.request<SubscriptionPlan[]>("GET", path, undefined, { include_unpublished: ["true"] }).catch(() => []);
    session.assertCurrent();
    const option = options.find((item) => item.id === target.planId && item.sku_id === details.tierId);
    const localized = option && planPrice(option, target.currency);
    if (localized?.currency === target.currency) details.plan = localized;
  }
  const next = details.renewal && invoice?.invoice_items?.find((item) => item.subscription_plan_id === target.renewalId);
  if (details.renewal && next && invoice && next.quantity === 1 && validPrice({ amount: next.amount, currency: invoice.currency })) {
    details.renewal = { ...details.renewal, currency: invoice.currency, price: next.amount };
  }
  const currencies = invoice?.checkout_context?.allowed_currencies?.filter((value) => /^[a-z]{3}$/i.test(value)) ?? [];
  return { ...details, target, price, priceCurrency: invoice?.currency, total: invoice?.total, currencies, sourceId: sub.payment_source_id,
    gateways: sub.eligible_payment_gateways ?? undefined,
    methods: methods.map(({ id, last_4, brand, email, username, bank, type, payment_gateway }) => ({ id, last_4, brand, email, username, bank, type, payment_gateway,
      disabled: invoice?.checkout_context?.payment_sources?.some((entry) => entry.id === id && !entry.enabled) })),
  };
}
export type ManagedApp = Awaited<ReturnType<typeof managedApp>>;

function canPay(session: PrivatePanelSession, row: ManagedApp) {
  session.assertCurrent();
  billingAccess(row.target.guildId, session.account);
  if (row.retired || row.target.external || row.target.end <= Date.now() && row.target.status !== 2 || isApplicationInTestMode(row.app.id)) throw new Error(t("teWe5G"));
}

export async function switchOptions(session: PrivatePanelSession, row: ManagedApp) {
  canPay(session, row);
  await current(session, row.target);
  const { plans } = await directoryProducts(row.app.id, session.account);
  canPay(session, row);
  const options = plans.filter((tier) => tier.group?.id === row.groupId && tier.scope === (row.target.guildId ? "guild" : "user") && tier.plan);
  if (!options.some((tier) => tier.sku.id === row.tierId && tier.group?.plans.has(row.target.planId))) throw new Error(t("teWe5G"));
  return options.sort((a, b) => Number(b.sku.id === row.tierId) - Number(a.sku.id === row.tierId));
}

async function checkChange(session: PrivatePanelSession, row: ManagedApp, change: AppChange) {
  const { target } = row;
  const sub = await current(session, target);
  if (target.external || (change.kind === "resume") !== (target.status === 3) || target.account !== session.account) throw new Error(t("teWe5G"));
  const fresh = await lookup(session, target);
  if (fresh.tierId !== row.tierId || fresh.groupId !== row.groupId || fresh.app.id !== row.app.id || fresh.app.name !== row.app.name ||
      fresh.name !== row.name || fresh.retired !== row.retired) throw new Error(t("teWe5G"));
  if (change.kind === "cancel") return;
  canPay(session, row);
  if (sub.payment_source_id !== row.sourceId) throw new Error(t("Tdb5qb"));
  let source: PaymentSource | undefined;
  if (change.kind === "source") {
    const candidates = (await sources(session, sub)).filter((entry) => entry.id === change.sourceId);
    const selected = row.methods.find((entry) => entry.id === change.sourceId);
    source = candidates[0];
    if (!selected || selected.disabled || candidates.length !== 1 || selected.id === row.sourceId || source.type !== selected.type ||
        source.payment_gateway !== selected.payment_gateway || source.last_4 !== selected.last_4 || source.brand !== selected.brand ||
        source.email !== selected.email || source.bank !== selected.bank || source.username !== selected.username) throw new Error(t("Tdb5qb"));
  } else if (change.kind === "currency" && (!row.currencies.includes(change.currency) || target.currency === change.currency)) throw new Error(t("teWe5G"));
  const invoice = await quote(session, target, change);
  canPay(session, row);
  const price = validate(invoice);
  if (change.kind === "currency" && price.currency !== change.currency || change.kind === "resume" && price.currency !== target.currency ||
      source && invoice.checkout_context?.payment_sources?.some((entry) => entry.id === source?.id && !entry.enabled)) throw new Error(t("Tdb5qb"));
  return { price, source };
}

type Review = { row: ManagedApp; change: AppChange; price?: ReturnType<typeof validate> };
export async function reviewAppChange(session: PrivatePanelSession, row: ManagedApp, change: AppChange): Promise<Review> {
  const result = await checkChange(session, row, change);
  return { row, change, price: result?.price };
}

export async function appChangeApplied(session: PrivatePanelSession, review: Review) {
  const { row: { target }, change, price } = review;
  const records = (await subscriptionInventory(session)).filter((entry) => entry.id === target.id);
  if (records.length !== 1) return false;
  const sub = records[0], actual = appMembership(sub, session.account);
  if (!actual || actual.account !== target.account || actual.guildId !== target.guildId || actual.planId !== target.planId || actual.end !== target.end) return false;
  if (change.kind === "cancel") return actual.status === 3;
  if (price?.currency !== actual.currency) return false;
  if (change.kind === "resume") return actual.status === 1 && sub.payment_source_id === review.row.sourceId;
  return actual.status === target.status && actual.renewalId === target.renewalId &&
    sub.payment_source_id === (change.kind === "source" ? change.sourceId : review.row.sourceId);
}

export async function applyAppChange(session: PrivatePanelSession, review: Review, submitting: (pending: boolean) => void, signal: AbortSignal) {
  const { row, change, price } = review;
  const { target } = row;
  signal.throwIfAborted();
  if (changing.has(target.id)) throw new Error(t("pfChQr"));
  changing.add(target.id);
  try {
    const fresh = await checkChange(session, row, change);
    const path = `${root}/${target.id}`;
    if (change.kind === "cancel") {
      signal.throwIfAborted();
      session.assertCurrent();
      submitting(true);
      await session.request("DELETE", path);
    } else {
      if (!price || !fresh || price.amount !== fresh.price.amount || price.currency !== fresh.price.currency || price.total !== fresh.price.total) {
        throw new Error(t("UqJCz6"));
      }
      signal.throwIfAborted();
      const payment = await prepareSavedPayment(target.guildId, session.account, fresh.source, true);
      canPay(session, row);
      const body = { ...payment, ...purchaseFields(),
        ...(change.kind === "resume" && { status: 1 }), ...(change.kind === "source" && { payment_source_id: change.sourceId }),
        ...(change.kind === "currency" && { currency: change.currency }),
        expected_invoice_price: { amount: 0, currency: price.currency }, expected_renewal_price: { amount: price.amount, currency: price.currency } };
      signal.throwIfAborted();
      try {
        await sendInSession(async (proof) => {
          submitting(true);
          const reply = await sendRequest("PATCH", path, null, body, proof);
          if (challenged(reply)) submitting(false);
          return reply;
        }, () => canPay(session, row), signal);
      } catch (error) {
        canPay(session, row);
        signal.throwIfAborted();
        if (!(error instanceof DiscordAPIError)) throw new Error(t("5mlOCW"));
        if ((error.code !== 100029 && error.code !== 100047) || !snowflake(error.body.payment_id)) {
          throw new DiscordAPIError(error.status, { code: error.code });
        }
        await authenticatePayment(target.guildId, session.account, error.body.payment_id, fresh.source, error.body.adyen_redirect_url);
      }
    }
    return await appChangeApplied(session, review);
  } finally { changing.delete(target.id); }
}
