import type { Guild } from "@/discord/types";
import { getLocale, t, type MessageKey } from "@/i18n";
import { getGuild, isJoinedGuild } from "@/stores/guild";
import { canViewGuildContent } from "@/stores/channelAccess";
import { getCurrentUserId } from "@/stores/user";
import { on } from "@/stores/dispatcher";
import { readJSON, writeJSON } from "@/stores/core";
import { DiscordAPIError } from "@/stores/actions/messages";

export interface BillingConstraint { reason_code: number; name?: string; message?: string; actionable?: boolean }
export interface BillingOrder {
  id: string; revision: number; status: number; unsatisfied_constraints: BillingConstraint[];
  error?: { code: number; message: string; billing_error_code?: number };
}
export function billingSpendingLimited(code: number | undefined): boolean { return code === 100150 || code === 100151; }
export function billingOrderConstraint(order: BillingOrder | undefined): BillingConstraint | undefined {
  if (!order || order.status !== 1 && order.status !== 5) return;
  let blocking: BillingConstraint | undefined;
  for (const constraint of order.unsatisfied_constraints) {
    if (constraint.actionable || constraint.reason_code === 1037) continue;
    if (constraint.reason_code === 1035 || constraint.reason_code === 1036) return constraint;
    if (!blocking && constraint.reason_code !== 1000) blocking = constraint;
  }
  return blocking;
}
export function billingConstraintMessage(constraint: BillingConstraint, fallback = t("5mlOCW")): string {
  switch (constraint.reason_code) {
    case 1035: case 1036: return t("73Islf");
    case 1000: return t("keFvXM");
    case 1003: return t("m371Mx");
    case 1010: return t("v9oC0p");
    case 1004: return t("NbveHD");
    case 1033: return t("0LgOKH");
    case 1009: return t("Mssjzg", { premiumGroupProductName: t("aFBQ3d") });
    default: return constraint.message ?? fallback;
  }
}
function orderBillingCode(order: BillingOrder): number | undefined {
  if (order.unsatisfied_constraints.some((constraint) => constraint.reason_code === 1030)) return 100166;
  for (const constraint of order.unsatisfied_constraints) {
    if (constraint.reason_code === 1035) return 100151;
    if (constraint.reason_code === 1036) return 100150;
  }
  return order.error?.code !== 9999 ? order.error?.billing_error_code : undefined;
}
export class BillingOrderFailure extends DiscordAPIError {
  constructor(readonly order: BillingOrder) {
    const constraint = order.unsatisfied_constraints.find((constraint) => constraint.reason_code !== 1037);
    const code = orderBillingCode(order);
    super(400, { code, message: code === 100166 ? t("ngZimk") : constraint ? billingConstraintMessage(constraint) :
      order.error?.code === 4001 ? order.error.message : t("5mlOCW") });
  }
}
export interface BillingFailure { error: unknown; account: string | null; session: number }
export function currentBillingError(failure: BillingFailure | undefined, account: string | null, session: number, order?: BillingOrder): string {
  if (!failure || failure.account !== account || failure.session !== session) return "";
  const error = failure.error;
  if (error instanceof BillingOrderFailure && order && (error.order.id !== order.id || error.order.revision < order.revision)) return "";
  const constraint = billingOrderConstraint(order);
  const notice = constraint ? constraint.reason_code !== 1046 : order && (order.status === 1 || order.status === 5) && order.error != null;
  if (notice && (error instanceof BillingOrderFailure || error instanceof DiscordAPIError && billingSpendingLimited(error.code))) return "";
  return typeof error === "string" ? error : billingError(error);
}

let sessionId = 0;
on(["READY", "LOGOUT"], () => { sessionId++; });
export function billingSessionId(): number { return sessionId; }

let nitroOwner: object | undefined;
on(["READY", "LOGOUT", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], () => { nitroOwner = undefined; });
export function reserveNitro(order: object) {
  if (nitroOwner && nitroOwner !== order) throw new Error(t("TfxqUO"));
  nitroOwner = order;
}
export const nitroReserved = () => nitroOwner !== undefined;
export function releaseNitro(order: object) {
  if (nitroOwner === order) nitroOwner = undefined;
}

const immediateDeliveryCountries: Record<string, true> = {
  AT: true, BE: true, BG: true, CY: true, CZ: true, DE: true, DK: true, EE: true, EL: true, ES: true, FI: true, FR: true,
  GR: true, HR: true, HU: true, IE: true, IS: true, IT: true, LI: true, LT: true, LU: true, LV: true, MT: true,
  NL: true, NO: true, PL: true, PT: true, RO: true, SE: true, SI: true, SK: true,
};
export function requiresImmediateDelivery(country: string, includeUK: boolean): boolean {
  return immediateDeliveryCountries[country] === true || includeUK && country === "GB";
}

export interface SubscriptionPlan { id: string; sku_id: string; price: number; currency: string; interval: 1 | 2 | 3; interval_count: number }
export interface PaymentSource {
  id: string; type: number; payment_gateway: number; invalid?: boolean; default?: boolean; flags?: number;
  brand?: string; last_4?: string; expires_month?: number; expires_year?: number; email?: string; username?: string; bank?: string;
  pix?: { tax_id: string };
  billing_address?: { name?: string; email?: string; line_1?: string; line_2?: string; city?: string; state?: string; postal_code?: string; country?: string };
}
export interface InvoiceItem {
  id?: string; subscription_plan_id?: string | null; subscription_plan_price?: number; amount: number; description?: string; quantity: number;
  discounts?: { type: number; amount: number; discount_id?: string | null }[];
}
export interface CheckoutSource {
  id: string; enabled: boolean; disabled_reason?: string | null;
  relocation_info?: { country?: string; currency?: string; will_forfeit_gift_card_balance?: boolean } | null;
}
export const prepaidSourceTypes: ReadonlySet<number> = new Set([3, 4, 5, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17]);
export interface InvoicePreview {
  total: number; subtotal: number; tax: number; tax_inclusive: boolean; currency: string;
  subscription_period_start: string; subscription_period_end: string;
  orbs_reward?: number | null;
  invoice_items?: InvoiceItem[];
  checkout_context?: { payment_sources?: CheckoutSource[]; allowed_currencies?: string[]; available_plans?: { id: string; price: { amount: number; currency: string; exponent?: number } }[] };
}

interface CurrencyPrice { currency: string }
interface CurrencyPlan { prices?: Record<string, { country_prices: { prices: CurrencyPrice[] }; payment_source_prices: Record<string, CurrencyPrice[]> }> }
export function planCurrencies(allowed: readonly string[] | undefined, plan: CurrencyPlan, sourceId: string | null | undefined): readonly string[] {
  if (allowed?.length) return allowed;
  const prices = plan.prices?.["0"], own = sourceId ? prices?.payment_source_prices[sourceId] : undefined;
  return [...new Set((own?.length ? own : prices?.country_prices.prices ?? []).map((price) => price.currency))];
}

export function externalSubscription(gateway: number | null | undefined) {
  return gateway === 3 || gateway === 4 || gateway === 6 || gateway === 9;
}

export function planRate(plan: SubscriptionPlan, price = billingMoney(plan.price, plan.currency)) {
  return t(plan.interval === 2 ? "rS8FA+" : plan.interval_count === 1 ? "AbOLNu" : "Qc+9ww", { price, intervalCount: plan.interval_count });
}

export function recurringAmount(invoice: InvoicePreview, planId: string) {
  const items = invoice.invoice_items;
  if (!items?.some((item) => item.subscription_plan_id === planId)) return invoice.subtotal;
  return items.reduce((sum, item) => item.subscription_plan_id == null ? sum : sum + item.amount, 0);
}

type PricedPlan = Pick<SubscriptionPlan, "id" | "price" | "currency">;
export function renewalPrice({ invoice, plan }: { invoice: InvoicePreview; plan: PricedPlan }) {
  return invoice.checkout_context?.available_plans?.find((row) => row.id === plan.id)?.price ?? { amount: plan.price, currency: plan.currency };
}

export function validateInvoice(invoice: InvoicePreview, plan: PricedPlan, renewal: boolean) {
  if (invoice.currency !== plan.currency || !Number.isSafeInteger(invoice.total) || invoice.total < 0 || !Number.isSafeInteger(invoice.tax) ||
      !Number.isSafeInteger(invoice.subtotal) || typeof invoice.tax_inclusive !== "boolean" || !Number.isFinite(Date.parse(invoice.subscription_period_end)) ||
      invoice.invoice_items?.some((item) => !Number.isSafeInteger(item.amount)) ||
      renewal && invoice.invoice_items?.some((item) => item.subscription_plan_id != null && item.subscription_plan_id !== plan.id)) {
    throw new Error(t("teWe5G"));
  }
}

export function sameInvoice(a: InvoicePreview, b: InvoicePreview) {
  return a.total === b.total && a.currency === b.currency && a.tax === b.tax && a.tax_inclusive === b.tax_inclusive && a.subtotal === b.subtotal &&
    new Date(a.subscription_period_end).toDateString() === new Date(b.subscription_period_end).toDateString();
}

export function subscriptionSourceEnabled(checkout: { invoice: InvoicePreview; renewal: InvoicePreview }, id: string) {
  return ![checkout.invoice, checkout.renewal].some((invoice) => invoice.checkout_context?.payment_sources?.some((entry) => entry.id === id && !entry.enabled));
}

export function samePaymentSource(current: PaymentSource, source: PaymentSource) {
  return current.id === source.id && current.type === source.type && current.payment_gateway === source.payment_gateway &&
    current.last_4 === source.last_4 && current.brand === source.brand && current.email === source.email && current.bank === source.bank &&
    current.username === source.username;
}

export function billingAccess(guildId: string, account: string, session?: number): Guild;
export function billingAccess(guildId: null, account: string, session?: number): undefined;
export function billingAccess(guildId: string | null, account: string, session?: number): Guild | undefined;
export function billingAccess(guildId: string | null, account: string, session = sessionId): Guild | undefined {
  if (session !== sessionId || getCurrentUserId() !== account) throw new DOMException(t("w6zHX/"), "AbortError");
  if (guildId === null) return;
  const guild = getGuild(guildId);
  if (!guild || !isJoinedGuild(guildId) || !canViewGuildContent(guildId)) throw new DOMException(t("w6zHX/"), "AbortError");
  return guild;
}
export function billingMoney(amount: number, currency: string, currencyDisplay?: Intl.NumberFormatOptions["currencyDisplay"], wholeUnits = false): string {
  const formatter = new Intl.NumberFormat(getLocale(), { style: "currency", currency, currencyDisplay });
  const value = amount / 10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2);
  return wholeUnits ? new Intl.NumberFormat(getLocale(), { style: "currency", currency, currencyDisplay, maximumFractionDigits: 0 }).format(value) : formatter.format(value);
}
const billingErrorKeys = new Map<number | undefined, MessageKey>([
  [100166, "ngZimk"], [100027, "+4Empk"], [50048, "DtFqEI"], [100002, "yNYvK1"], [100042, "3jprCb"], [100078, "MHlpoJ"], [100096, "Hiwqua"],
  [100097, "c5zDr3"], [100107, "yX8s2v"], [100054, "p0UBvU"], [100111, "uhPY5p"], [100144, "ckFebQ"], [100011, "3RT0Iu"], [100155, "Zr0Z4K"],
  [100150, "73Islf"], [100151, "73Islf"], [100051, "mC1Fjz"], [50097, "ypuSd8"], [100060, "mXMmWE"], [100152, "ZHgEG7"], [590001, "keFvXM"],
]);
function requestErrorKey({ status, code, body }: DiscordAPIError): MessageKey | undefined {
  const known = billingErrorKeys.get(code);
  if (known) return known;
  if (status === 429) return "sUWxgR";
  if (code === 0 || status === 0 || status >= 500 || !body.message) return "5mlOCW";
  return status === 400 && "captcha_key" in body ? "3s/vDN" : undefined;
}
export function billingError(error: unknown): string {
  if (error instanceof BillingOrderFailure) return error.message;
  if (error instanceof DiscordAPIError) {
    const key = requestErrorKey(error);
    return key ? t(key) : error.message;
  }
  return error instanceof Error && !(error instanceof TypeError) ? error.message : t("5mlOCW");
}
export function purchaseToken(): string {
  const previous = readJSON<{ purchaseToken: string; expires: number } | null>("purchase_token", null);
  if (previous && previous.expires >= Date.now()) return previous.purchaseToken;
  const token = { purchaseToken: crypto.randomUUID(), expires: Date.now() + 60 * 86400_000 };
  writeJSON("purchase_token", token);
  return token.purchaseToken;
}
export const purchaseFields = () => ({ gateway_checkout_context: null, purchase_token: purchaseToken() });
