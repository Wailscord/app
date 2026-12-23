import { t } from "@/i18n";
import { api, challenged, sendInSession, sendRequest } from "@/stores/actions/messages";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { freshTrial, markTrialRedeemed, nitroSKU, referralTrial, type Referral } from "@/stores/actions/referrals";
import { codedLinkSession } from "@/stores/codedLinks";
import { getCurrentUser } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { planPrice } from "../discoverApps/storeData";
import type { BoostPlan } from "../guildSpace/boosts/checkoutData";
import type { BoostSubscription } from "../guildSpace/boosts/policy";
import { billingAccess, purchaseFields, renewalPrice, sameInvoice, samePaymentSource, subscriptionSourceEnabled,
  validateInvoice, type InvoicePreview, type PaymentSource, type SubscriptionPlan } from "./data";
import { prepareSavedPayment } from "./provider";

const subscriptions = "/users/@me/billing/subscriptions";
const monthly = "511651880837840896", annual = "511651885459963904";
const trial = { id: referralTrial, interval: 3, interval_count: 14 } as const;
export type TrialReceipt = BoostSubscription & { type: 1; trial_id: string; trial_ends_at: string };
export interface TrialCheckout {
  account: string; guildId: null; session: PrivatePanelSession; login: AbortSignal; offer: Referral; expires: number | null;
  loadId: string; plan: SubscriptionPlan; plans: SubscriptionPlan[]; trial: typeof trial;
  paymentSources: PaymentSource[]; paymentSourceId: string | null; invoice: InvoicePreview; renewal: InvoicePreview;
}
function assertEligible(session: PrivatePanelSession) {
  session.assertCurrent();
  const user = getCurrentUser();
  if (!user?.verified) throw new Error(t("0LgOKH"));
  if (user.id !== session.account || user.premium || user.premium_type) throw new Error(t("Mptau/", { username: user.username }));
}

function intent(offer: Referral, plan: SubscriptionPlan, paymentSourceId: string | null, loadId: string) {
  return { items: [{ plan_id: plan.id, quantity: 1 }], currency: plan.currency, payment_source_id: paymentSourceId,
    trial_id: referralTrial, metadata: { user_trial_offer_id: offer.id }, load_id: loadId };
}
function nitroPlan(row: BoostPlan, source?: PaymentSource) {
  if (row.sku_id !== nitroSKU || row.interval_count !== 1 || !(row.id === monthly && row.interval === 1 || row.id === annual && row.interval === 2)) return;
  const prices = row.prices?.[0];
  const local = source && prices?.payment_source_prices?.[source.id]?.[0];
  const plan = planPrice(local ? { ...row, prices: undefined, price: local.amount, currency: local.currency } : row);
  if (plan && plan.price > 0) return plan;
}
function validateTrial(quote: TrialCheckout) {
  const { invoice, renewal, plan } = quote;
  validateInvoice(invoice, plan, false);
  validateInvoice(renewal, plan, true);
  const due = Date.parse(invoice.subscription_period_end), duration = due - Date.parse(invoice.subscription_period_start);
  const price = renewalPrice(quote);
  const recurring = renewal.invoice_items?.filter((row) => row.subscription_plan_id != null);
  if (invoice.total !== 0 || !Number.isFinite(duration) || Math.abs(duration - 14 * 86400_000) > 3600_000 ||
    due <= Date.now() || Date.parse(renewal.subscription_period_end) <= due || renewal.total <= 0 ||
    price.currency !== plan.currency || price.amount !== plan.price || recurring?.length !== 1 ||
    recurring[0].quantity !== 1 || recurring[0].amount !== plan.price || invoice.invoice_items?.some((row) =>
      row.subscription_plan_id != null && (row.subscription_plan_id !== plan.id || row.quantity !== 1))) throw new Error(t("UqJCz6"));
}
export async function prepareTrial(session: PrivatePanelSession, offer: Referral, planId?: string, sourceId?: string, loadId: string = crypto.randomUUID()): Promise<TrialCheckout> {
  assertEligible(session);
  const { account } = session, login = codedLinkSession();
  const current = await freshTrial(session, offer);
  const [inventory, sources] = await Promise.all([
    session.request<BoostSubscription[]>("GET", subscriptions), session.request<PaymentSource[]>("GET", "/users/@me/billing/payment-sources"),
  ]);
  assertEligible(session);
  if (inventory.some((row) => row.type === 1 && row.status !== 0 && row.status !== 4)) throw new Error(t("rTU7/z"));
  const paymentSources = sources.filter((row) => snowflake(row.id) && !row.invalid && row.type !== 19);
  const source = sourceId ? paymentSources.find((row) => row.id === sourceId) : paymentSources.find((row) => row.default) ?? paymentSources[0];
  if (sourceId && !source || new Set(paymentSources.map((row) => row.id)).size !== paymentSources.length) throw new Error(t("Tdb5qb"));
  const catalog = await session.request<BoostPlan[]>("GET", `/store/published-listings/skus/${nitroSKU}/subscription-plans`, undefined,
    source ? { payment_source_id: [source.id] } : undefined);
  const plans = catalog.map((row) => nitroPlan(row, source)).filter((row) => row != null);
  const plan = plans.find((row) => row.id === (planId ?? monthly)) ?? (!planId ? plans[0] : undefined);
  if (!plan || new Set(plans.map((row) => row.id)).size !== plans.length) throw new Error(t("rTU7/z"));
  const paymentSourceId = source?.id ?? null;
  const body = intent(offer, plan, paymentSourceId, loadId);
  const [invoice, renewal] = await Promise.all([false, true].map((renewal) => session.request<InvoicePreview>("POST", `${subscriptions}/preview`,
    { ...body, apply_entitlements: false, renewal })));
  assertEligible(session);
  const quote: TrialCheckout = { session, login, account, guildId: null, offer, expires: current.expires, plan, plans, trial,
    loadId, paymentSources, paymentSourceId, invoice, renewal };
  validateTrial(quote);
  return quote;
}
export class TrialPriceChanged extends Error {
  constructor(readonly checkout: TrialCheckout) { super(t("UqJCz6")); }
}
export async function startTrial(checkout: TrialCheckout, accepted: boolean, submitting: (pending?: boolean) => void) {
  const { session, account, offer, plan, paymentSourceId, loadId } = checkout;
  assertEligible(session);
  if (!accepted) throw new Error(t("XdvBLS"));
  const source = checkout.paymentSources.find((row) => row.id === paymentSourceId);
  if (!source || !subscriptionSourceEnabled(checkout, source.id)) throw new Error(t("iA5vA1"));
  const fresh = await prepareTrial(session, offer, plan.id, source.id, loadId);
  const current = fresh.paymentSources.find((row) => row.id === paymentSourceId);
  if (!current || !samePaymentSource(current, source) || !subscriptionSourceEnabled(fresh, source.id)) throw new Error(t("Tdb5qb"));
  if (fresh.expires !== checkout.expires || fresh.plan.price !== plan.price || fresh.plan.currency !== plan.currency ||
    !sameInvoice(fresh.invoice, checkout.invoice) || !sameInvoice(fresh.renewal, checkout.renewal)) throw new TrialPriceChanged(fresh);
  const options = await prepareSavedPayment(null, account, current, false);
  assertEligible(session);
  const body = { ...intent(offer, fresh.plan, paymentSourceId, loadId), ...options, ...purchaseFields(),
    expected_invoice_price: { amount: 0, currency: fresh.invoice.currency }, expected_renewal_price: renewalPrice(fresh) };
  const response = await sendInSession(async (proof) => {
    if (fresh.expires !== null && fresh.expires <= Date.now()) throw new Error(t("9SNdf4"));
    submitting();
    const reply = await sendRequest<TrialReceipt | null>("POST", subscriptions, null, body, proof);
    if (challenged(reply)) submitting(false);
    return reply;
  }, () => assertEligible(session), fresh.login);
  session.assertCurrent();
  return response.status === 202 ? null : response.body;
}
export function trialReceipt(checkout: TrialCheckout, sub: TrialReceipt) {
  const ends = Date.parse(sub?.trial_ends_at ?? "");
  if (!sub || !snowflake(sub.id) || sub.type !== 1 || sub.status !== 1 || sub.user_id !== checkout.account || sub.trial_id !== referralTrial ||
    sub.currency !== checkout.plan.currency || sub.items?.length !== 1 || sub.items[0].plan_id !== checkout.plan.id || sub.items[0].quantity !== 1 ||
    sub.payment_source_id !== checkout.paymentSourceId || !(ends > Date.now()) ||
    new Date(ends).toDateString() !== new Date(checkout.invoice.subscription_period_end).toDateString()) return false;
  markTrialRedeemed(checkout.offer, ends);
  return true;
}
export async function reconcileTrial(checkout: TrialCheckout) {
  billingAccess(null, checkout.account);
  const rows = await api<TrialReceipt[]>("GET", subscriptions, undefined, undefined, undefined, checkout.login);
  const matching = rows.filter((row) => row.type === 1 && row.user_id === checkout.account && row.status === 1);
  return matching.length === 1 ? matching[0] : undefined;
}
