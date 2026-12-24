import { t, type MessageKey } from "@/i18n";
import type { TrialOffer } from "@/platform/native";
import { getCurrentUser } from "@/stores/user";
import { on } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { api, challenged, DiscordAPIError, sendInSession, sendRequest } from "@/stores/actions/messages";
import { refreshProgramRewards } from "@/stores/programRewards";
import { billingAccess, billingSessionId, externalSubscription, purchaseFields, releaseNitro, reserveNitro, type InvoicePreview, type PaymentSource } from "@/views/billing/data";
import { authenticatePayment, PaymentAuthenticationFailed, PaymentRedirectVerificationPending, prepareSavedPayment } from "@/views/billing/provider";
import { boostPlanIds, boostPlanSKU, boostSubscriptionEligibility, hasBoostDiscount, ownedBoostSubscription, type BoostSubscription, type SubscriptionItem } from "@/views/guildSpace/boosts/policy";
import { gatewayName } from "@/views/nitroSubscription/model";
import { planMonths } from "@/views/nitroSubscription/planMonths";
import { nitroApplication } from "@/views/guildSpace/boosts/manageData";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";

export const nitroSKU = "521847234246082599";
export const basicSKU = "978380684370378762";
export const classicSKU = "521846918637420545";
export type NitroSKU = typeof basicSKU | typeof nitroSKU | typeof classicSKU;
export const tierNames: Readonly<Record<NitroSKU, MessageKey>> = { [nitroSKU]: "Ipxkog", [basicSKU]: "UbWtn5", [classicSKU]: "FSOz78" };
export const isNitroSKU = (sku: string): sku is NitroSKU => sku in tierNames;
const premiumSKUs = [nitroSKU, basicSKU, classicSKU, "521842865731534868", "590663762298667008"];
export interface NitroBilling {
  account: string; session: number; generation: number; plans: BoostPlan[]; subscriptions: BoostSubscription[]; sources: PaymentSource[]; active: BoostSubscription | null;
}
export interface NitroCheckout extends NitroBilling {
  guildId: null; plan: BoostPlan; items: SubscriptionItem[]; paymentSourceId: string | null; invoice: InvoicePreview; renewal: InvoicePreview; loadId: string;
  trial?: TrialOffer;
  currency?: string;
  credit?: number;
}
async function storedCredit(plan: BoostPlan): Promise<number | undefined> {
  const rows = await api<{ sku_id: string; parent_id?: string | null; consumed?: boolean }[]>("GET", `/users/@me/applications/${nitroApplication}/entitlements`, undefined, { exclude_consumed: ["true"] });
  const months = rows.filter((row) => row.sku_id === plan.sku_id && row.parent_id != null && !row.consumed).length;
  return months >= (planMonths(plan.id) ?? Infinity) ? months : undefined;
}
export const creditCovers = ({ paymentSourceId, credit, invoice }: NitroCheckout) => paymentSourceId === null && !!credit && invoice.total === 0;
export function assertNitroBilling(context: Pick<NitroBilling, "account" | "session" | "generation">) {
  billingAccess(null, context.account, context.session);
  const session = useLurkingStore.getState();
  if (!session.connected || !session.sessionId || session.generation !== context.generation) throw new DOMException(t("w6zHX/"), "AbortError");
  if (!getCurrentUser()?.verified) throw new Error(t("0LgOKH"));
}
export class ExternalSubscriptionError extends Error {
  constructor(readonly gateway: number) { super(t("/m3Y3s", { paymentGatewayName: gatewayName(gateway) })); }
}
export async function loadNitroBilling(sourceId?: string): Promise<NitroBilling> {
  const account = getCurrentUser()?.id;
  if (!account) throw new DOMException(t("w6zHX/"), "AbortError");
  const context = { account, session: billingSessionId(), generation: useLurkingStore.getState().generation };
  assertNitroBilling(context);
  const [subscriptions, sources, groups] = await Promise.all([
    api<BoostSubscription[]>("GET", "/users/@me/billing/subscriptions", undefined, { with_gift_subscription: ["true"] }),
    api<PaymentSource[]>("GET", "/users/@me/billing/payment-sources"),
    Promise.all(premiumSKUs.map((id) => api<BoostPlan[]>("GET", `/store/published-listings/skus/${id}/subscription-plans`, undefined, sourceId ? { payment_source_id: [sourceId] } : undefined))),
  ]);
  assertNitroBilling(context);
  const active = ownedBoostSubscription(subscriptions, account);
  if (active && externalSubscription(active.payment_gateway)) throw new ExternalSubscriptionError(active.payment_gateway);
  const restriction = boostSubscriptionEligibility(active);
  if (restriction === "paused" && active?.pause_reason !== 2) throw new Error(t("mOWsF1"));
  if (restriction === "renewal") throw new Error(t("npfhh0"));
  if (active && (active.status === 2 || active.status === 6)) throw new Error(t("KVCfnE"));
  const plans: BoostPlan[] = [];
  for (const rows of groups) for (const plan of rows) if (!plan.prices || plan.prices["0"]) plans.push(plan);
  return { ...context, subscriptions, sources, plans, active };
}
function validInvoice(invoice: InvoicePreview) {
  if (!/^[a-z]{3}$/i.test(invoice.currency) || ![invoice.total, invoice.subtotal, invoice.tax].every((amount) => Number.isSafeInteger(amount) && amount >= 0) ||
    !Number.isFinite(Date.parse(invoice.subscription_period_end))) throw new Error(t("UqJCz6"));
}
export function nitroRenewalPrice(checkout: NitroCheckout) {
  const currency = checkout.renewal.currency;
  let amount = 0;
  for (const item of checkout.items) {
    const plan = checkout.plans.find((plan) => plan.id === item.plan_id);
    const prices = plan?.prices?.[boostPlanIds[item.plan_id] && hasBoostDiscount(checkout.items) ? "3" : "0"];
    const available = checkout.invoice.checkout_context?.available_plans?.find((plan) => plan.id === item.plan_id)?.price;
    const price = (available?.currency === currency ? available : undefined) ?? (checkout.paymentSourceId ? prices?.payment_source_prices[checkout.paymentSourceId]?.find((price) => price.currency === currency) : undefined) ?? prices?.country_prices.prices.find((price) => price.currency === currency);
    if (!price || price.currency !== currency || !Number.isSafeInteger(price.amount) || price.amount < 0) throw new Error(t("UqJCz6"));
    amount += price.amount * item.quantity;
  }
  if (!Number.isSafeInteger(amount)) throw new Error(t("UqJCz6"));
  return { amount, currency };
}
const trialFields = (trial: TrialOffer | undefined) => trial && { trial_id: trial.trial_id, metadata: { user_trial_offer_id: trial.id } };
export async function prepareNitroCheckout(planId: string, sourceId?: string | null, sku: NitroSKU = nitroSKU, trial?: TrialOffer, currency?: string): Promise<NitroCheckout> {
  const context = await loadNitroBilling(sourceId ?? undefined);
  const plan = context.plans.find((plan) => plan.id === planId && plan.sku_id === sku);
  if (!plan || !Number.isSafeInteger(plan.interval_count) || plan.interval_count < 1 || ![1, 2, 3].includes(plan.interval)) throw new Error(t("teWe5G"));
  const current = context.active?.items ?? [];
  if (current.some((item) => !context.plans.some((plan) => plan.id === item.plan_id))) throw new Error(t("teWe5G"));
  const premium = current.find((item) => boostPlanSKU(item.plan_id) !== "590663762298667008");
  if (sku !== nitroSKU && boostPlanSKU(plan.id) !== sku) throw new Error(t("teWe5G"));
  if (trial && (context.active || trial.subscription_trial?.sku_id !== sku)) throw new Error(t("rTU7/z"));
  if (context.active?.status !== 3 && context.active?.status !== 8 && premium?.plan_id === planId) throw new Error(t("fHIpOY"));
  if (context.active?.payment_source_id && sourceId && sourceId !== context.active.payment_source_id) throw new Error(t("UdSuwf"));
  const selected = sourceId === null ? null : context.active?.payment_source_id ?? sourceId;
  const source = selected === null ? undefined : selected ? context.sources.find((source) => source.id === selected && !source.invalid) : context.sources.find((source) => source.default && !source.invalid) ?? context.sources.find((source) => !source.invalid);
  if (selected && !source) throw new Error(t("Tdb5qb"));
  const boosts = current.filter((item) => boostPlanIds[item.plan_id]).map((item) => {
    const matching = context.plans.find((candidate) => candidate.sku_id === "590663762298667008" && candidate.interval === plan.interval && candidate.interval_count === plan.interval_count);
    if (!matching) throw new Error(t("teWe5G"));
    return { ...item, plan_id: matching.id };
  });
  const items = [...boosts, { ...(premium?.id ? { id: premium.id } : {}), plan_id: plan.id, quantity: 1 }];
  const credit = source || trial ? undefined : await storedCredit(plan).catch(() => undefined);
  const checkout = { ...context, guildId: null, plan, items, paymentSourceId: source?.id ?? null, loadId: crypto.randomUUID(), trial, currency, credit };
  const path = context.active ? `/users/@me/billing/subscriptions/${context.active.id}/preview` : "/users/@me/billing/subscriptions/preview";
  const body = { items, payment_source_id: checkout.paymentSourceId, apply_entitlements: true, load_id: checkout.loadId, ...(currency && { currency }), ...(context.active && { status: 1 }), ...trialFields(trial) };
  const [invoice, renewal] = await Promise.all([
    api<InvoicePreview>(context.active ? "PATCH" : "POST", path, { ...body, renewal: false }),
    api<InvoicePreview>(context.active ? "PATCH" : "POST", path, { ...body, renewal: true, apply_entitlements: false }),
  ]);
  assertNitroBilling(context);
  validInvoice(invoice); validInvoice(renewal);
  const expected = currency ?? context.active?.currency;
  if (invoice.currency !== renewal.currency || expected && expected !== invoice.currency) throw new Error(t("UqJCz6"));
  const result: NitroCheckout = { ...checkout, guildId: null, invoice, renewal };
  nitroRenewalPrice(result);
  if (trial && invoice.total !== 0) throw new Error(t("UqJCz6"));
  return result;
}
export class NitroPriceChanged extends Error {
  constructor(readonly checkout: NitroCheckout) { super(t("UqJCz6")); }
}
const itemPrices = ({ invoice_items }: InvoicePreview) => JSON.stringify(invoice_items?.map(({ subscription_plan_id, subscription_plan_price, quantity, amount, discounts }) =>
  [subscription_plan_id, subscription_plan_price, quantity, amount, discounts?.map(({ type, amount, discount_id }) => [type, amount, discount_id])]));
function sameQuote(a: NitroCheckout, b: NitroCheckout) {
  return a.trial?.id === b.trial?.id && a.credit === b.credit && a.active?.id === b.active?.id && a.active?.status === b.active?.status && a.plan.id === b.plan.id && a.paymentSourceId === b.paymentSourceId &&
    JSON.stringify(a.items) === JSON.stringify(b.items) && a.invoice.total === b.invoice.total && a.invoice.subtotal === b.invoice.subtotal && a.invoice.tax === b.invoice.tax &&
    a.invoice.tax_inclusive === b.invoice.tax_inclusive && a.invoice.currency === b.invoice.currency &&
    a.renewal.total === b.renewal.total && a.renewal.subtotal === b.renewal.subtotal && a.renewal.tax === b.renewal.tax &&
    a.renewal.tax_inclusive === b.renewal.tax_inclusive && a.renewal.currency === b.renewal.currency &&
    itemPrices(a.renewal) === itemPrices(b.renewal) && nitroRenewalPrice(a).amount === nitroRenewalPrice(b).amount;
}
function completed(subscription: BoostSubscription, checkout: NitroCheckout) {
  return subscription.user_id === checkout.account && subscription.type === 1 && subscription.status === 1 && typeof subscription.id === "string" &&
    (checkout.active ? subscription.id === checkout.active.id : !checkout.subscriptions.some((entry) => entry.id === subscription.id)) &&
    (checkout.paymentSourceId === null || subscription.currency === checkout.invoice.currency) && (subscription.payment_source_id ?? null) === checkout.paymentSourceId && Date.parse(subscription.current_period_end) > Date.now() &&
    checkout.items.length === subscription.items.length && checkout.items.every((expected) => subscription.items.some((item) => item.plan_id === expected.plan_id && item.quantity === expected.quantity));
}
const needsAuthentication = ({ code }: DiscordAPIError) => code === 100029 || code === 100047;
const transactions = new Map<string, NitroPurchaseTransaction>();
on(["READY", "LOGOUT", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], () => transactions.clear());
export const pendingNitroPurchase = (account: string) => transactions.get(account);
export class NitroPurchaseTransaction {
  state: "review" | "pending" | "complete" = "review";
  private running = false;
  private authentication: { id: string; redirect?: string; initialized: boolean } | undefined;
  constructor(readonly checkout: NitroCheckout) {}
  private release() {
    if (transactions.get(this.checkout.account) === this) transactions.delete(this.checkout.account);
    releaseNitro(this);
  }
  private async authenticate() {
    const challenge = this.authentication;
    if (!challenge) return;
    try {
      await authenticatePayment(null, this.checkout.account, challenge.id, this.checkout.sources.find((source) => source.id === this.checkout.paymentSourceId), challenge.redirect, (progress) => {
        if (progress.type === "redirect-ready") { challenge.redirect = progress.url; challenge.initialized = false; }
        else challenge.initialized = true;
      });
      assertNitroBilling(this.checkout);
      challenge.initialized = true;
    } catch (error) {
      if (error instanceof PaymentRedirectVerificationPending) challenge.initialized = false;
      else if (error instanceof PaymentAuthenticationFailed) { this.authentication = undefined; this.state = "review"; this.release(); }
      throw error;
    }
  }
  async verify(): Promise<void> {
    assertNitroBilling(this.checkout);
    if (this.state === "complete") return;
    if (this.authentication && !this.authentication.initialized) await this.authenticate();
    const subscriptions = await api<BoostSubscription[]>("GET", "/users/@me/billing/subscriptions", undefined, { with_gift_subscription: ["true"] });
    assertNitroBilling(this.checkout);
    if (subscriptions.filter((subscription) => completed(subscription, this.checkout)).length !== 1) throw new Error(t("TfxqUO"));
    this.state = "complete";
    this.release();
    void refreshProgramRewards(true).catch(() => undefined);
  }
  async submit(accepted: boolean): Promise<void> {
    assertNitroBilling(this.checkout);
    if (this.running || this.state !== "review" || transactions.has(this.checkout.account) && transactions.get(this.checkout.account) !== this) throw new Error(t("TfxqUO"));
    if (!accepted) throw new Error(t("XdvBLS"));
    reserveNitro(this);
    this.running = true; transactions.set(this.checkout.account, this);
    try {
      const { id, sku_id } = this.checkout.plan;
      if (!isNitroSKU(sku_id)) throw new Error(t("teWe5G"));
      const fresh = await prepareNitroCheckout(id, this.checkout.paymentSourceId, sku_id, this.checkout.trial, this.checkout.currency);
      if (!sameQuote(fresh, this.checkout)) throw new NitroPriceChanged(fresh);
      const source = fresh.sources.find((source) => source.id === fresh.paymentSourceId);
      if (!source ? !creditCovers(fresh) : source.invalid || fresh.invoice.checkout_context?.payment_sources?.find((entry) => entry.id === source.id)?.enabled === false) throw new Error(t("Tdb5qb"));
      const options = await prepareSavedPayment(null, fresh.account, source, !!fresh.active);
      assertNitroBilling(fresh);
      const path = "/users/@me/billing/subscriptions";
      const body = {
        items: fresh.items, payment_source_id: source?.id ?? (fresh.active ? undefined : null), ...options,
        currency: source || fresh.active ? fresh.invoice.currency : "usd", ...purchaseFields(), load_id: fresh.loadId, ...(fresh.active && { status: 1 }), ...trialFields(fresh.trial),
        expected_invoice_price: { amount: fresh.invoice.total, currency: fresh.invoice.currency }, expected_renewal_price: nitroRenewalPrice(fresh),
      };
      try {
        const response = await sendInSession(async (proof) => {
          this.state = "pending";
          const reply = await sendRequest<BoostSubscription | null>(fresh.active ? "PATCH" : "POST", fresh.active ? `${path}/${fresh.active.id}` : path, null, body, proof);
          if (challenged(reply)) this.state = "review";
          return reply;
        }, () => assertNitroBilling(fresh));
        assertNitroBilling(fresh);
        if (response.status !== 202 && response.body && completed(response.body, fresh)) await this.verify();
      } catch (error) {
        assertNitroBilling(fresh);
        if (error instanceof DiscordAPIError && needsAuthentication(error) && typeof error.body.payment_id === "string") {
          this.authentication = { id: error.body.payment_id, redirect: typeof error.body.adyen_redirect_url === "string" ? error.body.adyen_redirect_url : undefined, initialized: false };
          await this.authenticate();
          await this.verify();
        } else {
          if (error instanceof DiscordAPIError && error.status >= 400 && error.status < 500 && error.status !== 408 && !needsAuthentication(error)) this.state = "review";
          throw error;
        }
      }
    } finally {
      this.running = false;
      if (this.state === "review") this.release();
    }
  }
}
