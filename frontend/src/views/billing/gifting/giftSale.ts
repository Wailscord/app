import { t } from "@/i18n";
import { DiscordAPIError, sendInSession, sendRequest } from "@/stores/actions/messages";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { on } from "@/stores/dispatcher";
import { getUserExperimentBucket } from "@/stores/experiments";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { effectFields, gameAmountDue, readPreview, walletPaymentAmount, type Effects, type PurchasePreview } from "@/views/gameProfile/commerce/data";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import { basicSKU, nitroSKU } from "@/views/nitroOrbs/checkout";
import { purchaseFields, requiresImmediateDelivery, samePaymentSource, type PaymentSource } from "../data";
import { authenticatePayment, PaymentAuthenticationFailed, prepareSavedPayment } from "../provider";
import { giftStyles } from "./giftImages";

export type GiftSKU = typeof basicSKU | typeof nitroSKU;
export type GiftPanel = PrivatePanelSession & (
  | { channelId: string; recipientId?: string }
  | { channelId?: never; recipientId?: never }
);
export interface GiftPlan { id: string; sku: GiftSKU; months: number; amount: number; currency: string }
export interface Wrapping extends Effects { style: number; message?: string; rewardSkuId?: string }
export interface GiftQuote {
  plan: GiftPlan; sources: PaymentSource[]; source?: PaymentSource; wallet?: { id: string; balance: number; currency: string };
  preview: PurchasePreview; loadId: string; applyWallet: boolean;
}

const periods: Record<GiftSKU, ReadonlyMap<string, number>> = {
  [nitroSKU]: new Map([["511651880837840896", 1], ["642251038925127690", 3], ["944037208325619722", 6], ["511651885459963904", 12]]),
  [basicSKU]: new Map([["978380692553465866", 1], ["1024422698568122368", 12]]),
};
class InvalidGift extends Error {}
const invalid = () => new InvalidGift(t("UqJCz6"));
export function giftFailure(error: unknown) {
  if (error instanceof DiscordAPIError) return new DiscordAPIError(error.status, { code: error.code, message: t("N65ZrW") });
  if (error instanceof InvalidGift || error instanceof GiftPriceChanged) return error;
  return new Error(t("N65ZrW"));
}
const deliveryExperiment = murmurhash3("2026-12-eea-uk-immediate-delivery-checkbox");
export interface GiftConsent { immediate: boolean; statutory: boolean }
function consented(consent: GiftConsent) {
  const statutory = getUserExperimentBucket(deliveryExperiment) === 1;
  return statutory === consent.statutory && (consent.immediate || !requiresImmediateDelivery(useUserStore.getState().countryCode ?? "US", statutory));
}
function authorize(panel: GiftPanel) {
  panel.assertCurrent();
  if (!getCurrentUser()?.verified) throw new InvalidGift(t("0LgOKH"));
}

export async function giftPlans(panel: GiftPanel, sku: GiftSKU, sourceId?: string): Promise<GiftPlan[]> {
  authorize(panel);
  const rows = await panel.request<BoostPlan[]>("GET", `/store/published-listings/skus/${sku}/subscription-plans`, undefined,
    sourceId ? { payment_source_id: [sourceId] } : undefined);
  authorize(panel);
  if (!Array.isArray(rows)) throw invalid();
  const plans: GiftPlan[] = [];
  for (const [id, months] of periods[sku]) {
    const row = rows.find((item) => item?.id === id);
    if (!row || row.sku_id !== sku || row.interval !== (months === 12 ? 2 : 1) || row.interval_count !== (months === 12 ? 1 : months)) continue;
    const prices = row.prices?.["1"];
    const price = (sourceId ? prices?.payment_source_prices?.[sourceId]?.[0] : undefined) ?? prices?.country_prices?.prices?.[0];
    if (price && Number.isSafeInteger(price.amount) && price.amount > 0 && /^[a-z]{3}$/.test(price.currency)) {
      plans.push({ id, sku, months, amount: price.amount, currency: price.currency });
    }
  }
  return plans;
}

export const giftCanReward = (plan: GiftPlan | undefined) => plan?.sku === nitroSKU && (plan.months === 1 || plan.months === 3 || plan.months === 12);

export function giftSourceEnabled(preview: PurchasePreview, id: string) {
  const options = preview.checkout_context?.payment_sources;
  return !options || options.find((row) => row.id === id)?.enabled === true;
}
function validInvoice(value: unknown, plan: GiftPlan, currency: string, applyWallet: boolean) {
  const preview = readPreview(value);
  const row = preview.invoice_items?.[0];
  if (!Array.isArray(preview.invoice_items) || preview.invoice_items.length !== 1 || row?.sku_id !== plan.sku || row.subscription_plan_id !== plan.id || row.quantity !== 1 ||
    row.amount !== preview.subtotal || (value as { total?: number }).total !== preview.amount ||
    preview.currency !== currency || !preview.amount || preview.amount !== preview.subtotal + (preview.tax_inclusive ? 0 : preview.tax) ||
    (preview.apply_wallet_balance ?? false) !== applyWallet || !applyWallet && walletPaymentAmount(preview) !== 0) throw invalid();
  return preview;
}

export async function quoteGift(panel: GiftPanel, choice: GiftPlan, selectedId?: string, applyWallet = false, loadId: string = crypto.randomUUID()): Promise<GiftQuote> {
  authorize(panel);
  const sources = await panel.request<PaymentSource[]>("GET", "/users/@me/billing/payment-sources");
  authorize(panel);
  if (!Array.isArray(sources) || sources.some((source) => !snowflake(source?.id) || !Number.isInteger(source.type) || !Number.isInteger(source.payment_gateway))) throw invalid();
  const cards = sources.filter((source) => !source.invalid && source.type !== 19 && source.payment_gateway !== 10);
  const source = selectedId ? cards.find((item) => item.id === selectedId) : cards.find((item) => item.default) ?? cards[0];
  const walletSource = sources.find((item) => !item.invalid && item.type === 19);
  if (selectedId && !source || applyWallet && !walletSource) throw new InvalidGift(t("Tdb5qb"));
  const [plans, info] = await Promise.all([
    giftPlans(panel, choice.sku, source?.id),
    walletSource && panel.request<{ balance: number; currency: string }>("GET", `/users/@me/billing/wallet/${walletSource.id}/information`, undefined, { get_history: ["false"] }),
  ]);
  authorize(panel);
  const plan = plans.find((item) => item.id === choice.id);
  if (!plan || walletSource && (!info || !Number.isSafeInteger(info.balance) || info.balance < 0 || !/^[a-z]{3}$/.test(info.currency))) throw invalid();
  const wallet = walletSource && info && { id: walletSource.id, balance: info.balance, currency: info.currency };
  const currency = applyWallet && wallet ? wallet.currency : plan.currency;
  const raw = await panel.request<unknown>("GET", `/store/skus/${plan.sku}/purchase`, undefined, {
    gift: ["true"], sku_subscription_plan_id: [plan.id], load_id: [loadId], quantity: ["1"], currency: [currency],
    apply_wallet_balance: [String(applyWallet)], ...(source && { payment_source_id: [source.id] }),
  });
  authorize(panel);
  const preview = validInvoice(raw, plan, currency, applyWallet);
  if (applyWallet) {
    const applied = walletPaymentAmount(preview), due = gameAmountDue(preview);
    const other = preview.payment_legs?.filter((leg) => leg.payment_gateway !== 10) ?? [];
    if (!wallet || applied <= 0 || applied > wallet.balance || other.length !== (due ? 1 : 0) ||
      due && (other[0].amount !== due || source && other[0].payment_gateway !== source.payment_gateway)) throw invalid();
  }
  return { plan, sources: cards, source, wallet, loadId, applyWallet, preview };
}

export class GiftPriceChanged extends Error {
  constructor(readonly quote: GiftQuote) { super(t("UqJCz6")); }
}
function unchanged(before: GiftQuote, after: GiftQuote) {
  const a = before.preview, b = after.preview;
  return a.amount === b.amount && a.currency === b.currency && a.subtotal === b.subtotal && a.tax === b.tax && a.tax_inclusive === b.tax_inclusive &&
    (!before.applyWallet || before.wallet?.id === after.wallet?.id) && a.payment_legs?.length === b.payment_legs?.length &&
    !a.payment_legs?.some((leg, index) => {
      const next = b.payment_legs?.[index];
      return leg.payment_gateway !== next?.payment_gateway || leg.amount !== next.amount || leg.amount_short !== next.amount_short;
    }) &&
    (before.source && after.source ? samePaymentSource(before.source, after.source) : before.source === after.source);
}
interface GiftResponse {
  payment_id?: string; pending?: boolean; gift_code?: string | { code: string; sku_id?: string; subscription_plan_id?: string; user?: { id: string };
    recipient_id?: string; uses?: number; expires_at?: string; revoked?: boolean; gift_subscription_agreement?: unknown };
}
interface Payment { id: string; status: number; amount: number; currency: string; sku_id?: string; flags: number; amount_refunded: number;
  user_id?: string; payment_source_id?: string; subscription_plan_id?: string }

let pending: GiftPurchase | undefined;
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => { pending = undefined; });
export function pendingGift(panel: GiftPanel) {
  return pending?.account === panel.account ? pending : undefined;
}
export class GiftPurchase {
  readonly account: string;
  readonly channelId?: string;
  readonly recipientId?: string;
  state: "review" | "pending" | "complete" = "review";
  code?: string;
  private paymentId?: string;
  private running = false;
  private readonly sourceId?: string;
  readonly plan: GiftPlan;
  readonly preview: PurchasePreview;
  readonly style: number;
  readonly rewardSkuId?: string;
  private review?: { quote: GiftQuote; wrapping: Wrapping };
  constructor(panel: GiftPanel, quote: GiftQuote, wrapping: Wrapping) {
    this.account = panel.account;
    this.channelId = panel.channelId;
    this.recipientId = panel.recipientId;
    this.sourceId = quote.source?.id;
    this.plan = quote.plan;
    this.preview = quote.preview;
    this.style = wrapping.style;
    this.rewardSkuId = giftCanReward(quote.plan) ? wrapping.rewardSkuId : undefined;
    this.review = { quote, wrapping };
  }
  matches(panel: GiftPanel) {
    return panel.account === this.account && panel.channelId === this.channelId && panel.recipientId === this.recipientId;
  }
  private current(panel: GiftPanel) {
    authorize(panel);
    if (!this.matches(panel) || pending !== this) throw new DOMException(t("w6zHX/"), "AbortError");
  }
  private release() { if (pending === this) pending = undefined; }
  private complete() { this.state = "complete"; this.release(); }
  get canCheck() { return this.paymentId != null; }
  async check(panel: GiftPanel) {
    if (this.running || !this.paymentId) return;
    this.running = true;
    try { await this.settle(panel, this.paymentId); }
    finally { this.running = false; }
  }
  private async settle(panel: GiftPanel, id: string) {
    this.current(panel);
    const payment = await panel.request<Payment>("GET", `/users/@me/billing/payments/${id}`);
    this.current(panel);
    const { plan, preview } = this;
    if (payment?.id !== id || payment.sku_id !== plan.sku || !(payment.flags & 1) || payment.currency !== preview.currency || payment.amount !== gameAmountDue(preview) ||
      payment.user_id != null && payment.user_id !== this.account || payment.payment_source_id != null && payment.payment_source_id !== this.sourceId ||
      payment.subscription_plan_id != null && payment.subscription_plan_id !== plan.id) throw invalid();
    if (payment.status === 1 && payment.amount_refunded === 0) this.complete();
    else if (payment.status === 2 || payment.status === 5) { this.state = "review"; this.release(); throw new Error(t("Yo4ru6")); }
  }
  async submit(panel: GiftPanel, consent: GiftConsent) {
    authorize(panel);
    if (!consented(consent)) throw new InvalidGift(t("XdvBLS"));
    if (pending || this.running || !this.review || !this.matches(panel)) throw new InvalidGift(t("TfxqUO"));
    const { quote, wrapping } = this.review;
    const { style, message, emoji, soundId } = wrapping;
    if (!giftStyles.includes(style) || (message?.length ?? 0) > 190 || (!this.recipientId && (message || emoji || soundId)) ||
        emoji?.id && !snowflake(emoji.id) || soundId && !snowflake(soundId)) throw invalid();
    this.running = true; pending = this;
    this.review = undefined;
    try {
      const { plan, source, applyWallet, loadId } = quote;
      const fresh = await quoteGift(panel, plan, source?.id, applyWallet, loadId);
      this.current(panel);
      if (!unchanged(quote, fresh)) throw new GiftPriceChanged(fresh);
      const { preview } = fresh;
      const due = gameAmountDue(preview), method = due ? fresh.source : undefined;
      if (due && (!method || !giftSourceEnabled(preview, method.id))) throw new InvalidGift(t("Tdb5qb"));
      const options = method && await prepareSavedPayment(null, this.account, method, false);
      this.current(panel);
      const path = `/store/skus/${plan.sku}/purchase`;
      const body = {
        gift: true, sku_subscription_plan_id: plan.id, quantity: 1, load_id: loadId, ...purchaseFields(),
        expected_amount: preview.amount, expected_currency: preview.currency, ...options, payment_source_id: method?.id,
        apply_wallet_balance: applyWallet, ...(applyWallet && { expected_payment_legs: preview.payment_legs?.map(({ amount, payment_gateway }) => ({ amount, payment_gateway })) }),
        gift_info_options: { gift_style: style, reward_sku_ids: this.rewardSkuId ? [this.rewardSkuId] : [], ...(this.recipientId && { recipient_id: this.recipientId,
          custom_message: message, ...effectFields({ emoji, soundId }) }) },
      };
      try {
        const result = await sendInSession(async (proof) => {
          if (!consented(consent)) throw new InvalidGift(t("XdvBLS"));
          this.state = "pending";
          const response = await sendRequest<GiftResponse>("POST", path, null, body, proof);
          if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 409) this.state = "review";
          return response;
        }, () => this.current(panel));
        this.current(panel);
        const gift = result.body?.gift_code;
        const code = typeof gift === "string" ? gift : gift?.code;
        if (snowflake(result.body?.payment_id)) this.paymentId = result.body.payment_id;
        if (result.status !== 200 || result.body?.pending || typeof code !== "string" || !/^[a-z0-9]{16,24}$/i.test(code)) return;
        if (typeof gift === "object" && (gift.sku_id != null && gift.sku_id !== plan.sku || gift.user && gift.user.id !== this.account ||
          gift.subscription_plan_id != null && gift.subscription_plan_id !== plan.id || gift.recipient_id != null && gift.recipient_id !== this.recipientId ||
          gift.uses || gift.revoked || gift.gift_subscription_agreement != null || gift.expires_at != null && !(Date.parse(gift.expires_at) > Date.now()))) return;
        this.code = code;
        this.complete();
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
        if (error.code !== 100029 && error.code !== 100047) throw new DiscordAPIError(error.status, { code: error.code });
        this.state = "pending";
        if (!snowflake(error.body.payment_id)) return;
        this.paymentId = error.body.payment_id;
        this.current(panel);
        try {
          await authenticatePayment(null, this.account, this.paymentId, method,
            typeof error.body.adyen_redirect_url === "string" ? error.body.adyen_redirect_url : undefined);
        } catch (reason) {
          if (reason instanceof PaymentAuthenticationFailed) this.state = "review";
          throw reason;
        }
        await this.settle(panel, this.paymentId);
      }
    } finally {
      this.running = false;
      if (this.state === "review") this.release();
    }
  }
}
