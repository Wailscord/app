import { t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { canViewGuildContent } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { snowflake } from "@/utils/snowflake";
import { billingAccess, billingSessionId, externalSubscription, purchaseFields, recurringAmount, renewalPrice,
  sameInvoice, samePaymentSource, subscriptionSourceEnabled, validateInvoice, type InvoicePreview, type PaymentSource } from "../billing/data";
import { prepareSavedPayment } from "../billing/provider";
import { postPayment, type ActivityPayment } from "../billing/activityPayment";
import { appStoreSession, storefrontApp, validPrice } from "./listings";
import { appTierSnapshot, matchesAppSubscription, type AppSubscription, type DirectoryProduct } from "./storeData";

const subscriptions = "/users/@me/billing/subscriptions";

interface SwitchTarget {
  id: string; guildId: string | null; planId: string; renewalId?: string; end: number;
  assertCurrent(): void;
}

export function appSelection(tier: DirectoryProduct, account: string, switching?: SwitchTarget) {
  const session = billingSessionId(), current = appStoreSession();
  const generation = useApplicationTestMode.getState().authorizationGeneration;
  function assertCurrent(guildId: string | null) {
    current();
    switching?.assertCurrent();
    billingAccess(guildId, account, session);
    if (generation !== useApplicationTestMode.getState().authorizationGeneration || isApplicationInTestMode(tier.sku.application_id)) {
      throw new DOMException("Subscriptions aren't available in Application Test Mode.", "AbortError");
    }
    if (!tier.scope || !tier.group || !tier.plan || tier.state !== "available" || tier.plan.sku_id !== tier.sku.id ||
        !snowflake(tier.sku.application_id) || !snowflake(tier.sku.id)) throw new Error(t("teWe5G"));
  }
  return { tier, account, assertCurrent, switching };
}
export type AppSelection = ReturnType<typeof appSelection>;

export async function eligibleAppGuilds(order: AppSelection) {
  order.assertCurrent(null);
  if (order.tier.scope !== "guild") throw new Error(t("teWe5G"));
  const { sku } = order.tier;
  const ids = await api<string[]>("GET", "/users/@me/billing/eligible-application-subscription-guilds", undefined,
    { application_id: [sku.application_id], sku_id: [sku.id] });
  order.assertCurrent(null);
  return [...new Set(ids.filter((id) => snowflake(id) && isJoinedGuild(id) && canViewGuildContent(id)))];
}

interface AppQuote extends AppSelection {
  guildId: string | null; applicationName: string; loadId: string;
  active: AppSubscription | null; plan: NonNullable<DirectoryProduct["plan"]>;
  paymentSources: PaymentSource[]; paymentSourceId: string | null;
}
export interface AppCheckout extends AppQuote { invoice: InvoicePreview; renewal: InvoicePreview }

function subscriptionRequest({ plan, active, guildId, paymentSourceId, loadId }: AppQuote) {
  const method = active ? "PATCH" : "POST";
  const path = active ? `${subscriptions}/${active.id}` : subscriptions;
  const body = { items: [{ plan_id: plan.id, quantity: 1 }], currency: plan.currency, payment_source_id: paymentSourceId, load_id: loadId,
    ...(!active && guildId && { metadata: { guild_id: guildId } }) };
  return { method, path, body } as const;
}

export async function prepareAppCheckout(order: AppSelection, guildId: string | null, sourceId?: string, loadId: string = crypto.randomUUID()): Promise<AppCheckout> {
  const { account, assertCurrent } = order;
  assertCurrent(guildId);
  const { switching } = order;
  if (order.tier.scope !== (guildId ? "guild" : "user") || switching && guildId !== switching.guildId) throw new Error(t("teWe5G"));
  if (guildId && !(await eligibleAppGuilds(order)).includes(guildId)) throw new Error(t("teWe5G"));
  assertCurrent(guildId);
  const [app, { tier, plan, active, group }, sources] = await Promise.all([
    storefrontApp(order.tier.sku.application_id), appTierSnapshot(order.tier, account, guildId),
    api<PaymentSource[]>("GET", "/users/@me/billing/payment-sources"),
  ]);
  assertCurrent(guildId);
  if (switching && (!active || active.id !== switching.id || active.items[0]?.plan_id !== switching.planId ||
      active.renewal_mutations?.items[0]?.plan_id !== switching.renewalId || Date.parse(active.current_period_end) !== switching.end)) throw new Error(t("teWe5G"));
  if (active) {
    if (externalSubscription(active.payment_gateway)) throw new Error(t("cEMaCt"));
    const next = active.renewal_mutations?.items;
    if (!snowflake(active.id) || active.status !== 1 || active.currency !== plan.currency || active.items.length !== 1 ||
        active.items[0].quantity !== 1 || active.items[0].plan_id === plan.id || !(Date.parse(active.current_period_end) > Date.now()) ||
        active.renewal_mutations && (!next || next.length !== 1 || next[0].quantity !== 1 || !group.plans.has(next[0].plan_id) || next[0].plan_id === plan.id)) {
      throw new Error(t("teWe5G"));
    }
  }
  const gateways = tier.sku.eligible_payment_gateways;
  const paymentSources = sources.filter((source) => snowflake(source.id) && !source.invalid && source.type !== 19 &&
    (!gateways?.length || gateways.includes(source.payment_gateway)));
  const source = sourceId ? paymentSources.find((row) => row.id === sourceId) : paymentSources.find((row) => row.id === active?.payment_source_id) ??
    paymentSources.find((row) => row.default) ?? paymentSources[0];
  if (sourceId && !source || source && paymentSources.some((row) => row !== source && row.id === source.id)) throw new Error(t("Tdb5qb"));
  const quote = { account, assertCurrent, switching, guildId, tier, active, plan, paymentSources, paymentSourceId: source?.id ?? null, applicationName: app.name, loadId };
  const { method, path, body } = subscriptionRequest(quote);
  const [invoice, renewal] = await Promise.all([false, true].map((renewal) =>
    api<InvoicePreview>(method, `${path}/preview`, { ...body, apply_entitlements: !renewal, renewal })));
  assertCurrent(guildId);
  validateInvoice(invoice, plan, false);
  validateInvoice(renewal, plan, true);
  const checkout = { ...quote, invoice, renewal };
  const price = renewalPrice(checkout);
  const recurring = recurringAmount(renewal, plan.id);
  if (!validPrice(price) || price.currency !== plan.currency || !Number.isSafeInteger(recurring) || recurring < 0) throw new Error(t("teWe5G"));
  return checkout;
}

export class AppPriceChanged extends Error {
  constructor(readonly checkout: AppCheckout) { super(t("UqJCz6")); }
}

export async function purchaseAppSubscription(checkout: AppCheckout, acceptedTerms: boolean, submitting: (pending?: boolean) => void, review?: ActivityPayment) {
  const { account, guildId, paymentSourceId, active, plan, assertCurrent } = checkout;
  review?.check();
  if (review && (active || guildId || checkout.tier.scope !== "user")) throw new Error(t("omH3bq"));
  assertCurrent(guildId);
  if (!acceptedTerms) throw new Error(t("XdvBLS"));
  if (!paymentSourceId) throw new Error(t("iA5vA1"));
  if (!subscriptionSourceEnabled(checkout, paymentSourceId)) throw new Error(t("Tdb5qb"));
  const source = checkout.paymentSources.find((row) => row.id === paymentSourceId);
  if (!source) throw new Error(t("Tdb5qb"));
  const fresh = await prepareAppCheckout(checkout, guildId, paymentSourceId, checkout.loadId);
  const current = fresh.paymentSources.find((row) => row.id === paymentSourceId);
  if (!current || !subscriptionSourceEnabled(fresh, paymentSourceId) || !samePaymentSource(current, source)) throw new Error(t("Tdb5qb"));
  if (fresh.active?.id !== active?.id || fresh.active?.items[0].plan_id !== active?.items[0].plan_id ||
      fresh.active?.renewal_mutations?.items[0]?.plan_id !== active?.renewal_mutations?.items[0]?.plan_id ||
      fresh.applicationName !== checkout.applicationName) throw new Error(t("teWe5G"));
  if (fresh.plan.price !== plan.price || fresh.plan.interval !== plan.interval || fresh.plan.interval_count !== plan.interval_count ||
      renewalPrice(fresh).amount !== renewalPrice(checkout).amount || recurringAmount(fresh.renewal, plan.id) !== recurringAmount(checkout.renewal, plan.id) ||
      !sameInvoice(fresh.invoice, checkout.invoice) ||
      !sameInvoice(fresh.renewal, checkout.renewal)) throw new AppPriceChanged(fresh);
  const options = await prepareSavedPayment(guildId, account, current, !!active, review?.check);
  assertCurrent(guildId);
  const { method, path, body } = subscriptionRequest(fresh);
  const payment = { ...body, ...options, ...purchaseFields(),
    expected_invoice_price: { amount: fresh.invoice.total, currency: fresh.invoice.currency }, expected_renewal_price: renewalPrice(fresh) };
  return postPayment<AppSubscription>({ method, path, body: payment }, () => assertCurrent(guildId), submitting, review);
}

export function appReceipt(checkout: AppCheckout, sub: AppSubscription) {
  const { active, plan, account, guildId } = checkout;
  if (!matchesAppSubscription(sub, account, guildId) || !snowflake(sub.id) || sub.status !== 1 || sub.currency !== plan.currency ||
      !(Date.parse(sub.current_period_end) > Date.now()) || active && active.id !== sub.id || sub.items.length !== 1 || sub.items[0].quantity !== 1) return false;
  if (sub.items[0].plan_id === plan.id) return true;
  const next = sub.renewal_mutations?.items;
  return !!active && sub.items[0].plan_id === active.items[0].plan_id && next?.length === 1 && next[0].quantity === 1 && next[0].plan_id === plan.id;
}

export async function reconcileAppSubscription(checkout: AppCheckout) {
  checkout.assertCurrent(checkout.guildId);
  const rows = await api<AppSubscription[]>("GET", subscriptions);
  checkout.assertCurrent(checkout.guildId);
  const matches = rows.filter((sub) => appReceipt(checkout, sub));
  return matches.length === 1 ? matches[0] : undefined;
}
