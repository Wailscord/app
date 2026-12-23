import type { User } from "@/discord/types";
import { getLocale, t, type MessageKey } from "@/i18n";
import { externalSubscription, type PaymentSource } from "@/views/billing/data";
import { prepaidSource } from "@/views/billing/planNames";
import { boostPlanIds, boostPlanNameKey } from "@/views/guildSpace/boosts/policy";
import { isNitroPlan, planName } from "@/views/nitroSubscription/model";
import { api } from "./messages";
import type { PrivatePanelSession } from "./privatePanelSession";

export const ReceiptStatus = { PENDING: 1, PAID: 2, FAILED: 3, CANCELED: 4, PARTIALLY_REFUNDED: 5, REFUNDED: 6, REVERSED: 7 } as const;
export const GameItemStatus = { CLAIMED: 1, UNCLAIMED: 2, REDEEMED: 3, FAILED: 4, UNREDEEMED: 5, REFUNDED: 6 } as const;
export const RefundPolicy = { PREMIUM: 1, GIFT: 2, APPLICATION: 3, COLLECTIBLE: 4, IN_GAME_ITEM: 5 } as const;
const COMPLETED = 1;

export interface ReceiptPayment {
  id: string; amount: number; currency?: string | null; status: number; payment_gateway?: number | null; payment_source?: PaymentSource | null;
  tag?: number | null;
}
export interface Refund { policy: number; eligible: boolean; window?: { days: number; days_since_purchase: number } | null }
export interface ReceiptApplication { id: string; name: string; icon: string | null; guild_id?: string | null }
export interface Receipt {
  id: string; created_at: string; description: string; status: number; currency: string;
  subtotal?: number | null; tax: number; total: number; net: number; amount_refunded: number;
  icon?: number | null;
  is_gift?: boolean; has_invoice_url?: boolean; has_refund_invoice_urls?: boolean; payments: ReceiptPayment[];
  sku?: { id: string; name: string | { default: string }; application?: ReceiptApplication | null } | null;
  subscription?: { type: number; plans: { plan_id: string; quantity: number }[]; plan_name?: string | null; interval?: number | null } | null;
  guild_product?: { guild_id?: string | null; listing_id: string; delisted?: boolean } | null;
  game_item?: { status: number; gift_recipient?: User | null } | null;
  refund?: Refund | null;
}
export interface ReceiptPage { receipts: Receipt[]; cursor?: string }

export async function fetchReceipts(session: PrivatePanelSession, before?: string): Promise<ReceiptPage> {
  const page = await session.request<{ receipts: Receipt[]; cursor: string | null }>("GET", "/users/@me/billing/history", undefined,
    before ? { before: [before], limit: ["10"] } : { limit: ["30"] });
  if (!Array.isArray(page?.receipts)) throw new Error("Invalid billing history");
  return { receipts: page.receipts, cursor: page.cursor ?? undefined };
}

export interface InvoiceLinks { invoiceLink: string; refundInvoiceLinks: string[] }
export async function fetchInvoiceLinks(session: PrivatePanelSession, paymentId: string): Promise<InvoiceLinks> {
  session.assertCurrent();
  const links = await api<InvoiceLinks>("GET", "/users/@me/billing/invoice/breakdown", undefined, { payment_id: [paymentId] });
  session.assertCurrent();
  return links;
}

export const skuName = (sku: Receipt["sku"]) => typeof sku?.name === "string" ? sku.name : sku?.name.default ?? "";
export const receiptPayment = (receipt: Receipt) => receipt.payments.find((payment) => payment.id === receipt.id);

const prepaidNames: Readonly<Record<string, MessageKey>> = {
  "978380692553465866": "81iAgs", "1024422698568122368": "UvzqY1", "511651871736201216": "g/dH5g", "511651876987469824": "pdZJaq",
  "511651880837840896": "SmVbHc", "1432523012455792640": "SmVbHc", "511651885459963904": "JIq4O1",
  "590665532894740483": "6ZR3By", "590665538238152709": "YDpAzZ",
};
const giftPlans: Readonly<Record<string, string>> = { "1557530423154966550": "511651880837840896", "1557530423154966551": "511651885459963904" };

function planLabel(id: string, prepaid: boolean): string {
  const once = prepaid ? prepaidNames[id] : undefined;
  if (once) return t(once);
  return boostPlanIds[id] ? t(boostPlanNameKey(id)) : planName(id);
}

function subscriptionTitle(receipt: Receipt, { type, plans, plan_name, interval }: NonNullable<Receipt["subscription"]>): string | undefined {
  const prepaid = prepaidSource(receiptPayment(receipt)?.payment_source?.type);
  if (type === 1) return plans.map(({ plan_id: id, quantity }) => {
    const name = planLabel(id, prepaid);
    return quantity > 1 && !isNitroPlan(id) ? `${quantity}x ${name}` : name;
  }).join(", ");
  if (type === 5) return plans.flatMap(({ plan_id: id }) => giftPlans[id] ? [planLabel(giftPlans[id], prepaid)] : []).join(", ") || undefined;
  if (type === 2 && plan_name != null) return t(interval === 2 ? "V6UFQM" : "6oq128", { planName: plan_name });
  if (type === 3) return receipt.sku?.application ? t("0wL/VI", { tier: skuName(receipt.sku) }) : t("9czSYu");
}

export function receiptTitle(receipt: Receipt): string {
  if (receipt.subscription) return subscriptionTitle(receipt, receipt.subscription) ?? receipt.description;
  return receipt.guild_product?.delisted ? t("O7uLmw") : receipt.description;
}

export type TagTone = "positive" | "critical" | "warning" | "muted";
export function receiptTag(receipt: Receipt, linked: boolean): { label: MessageKey; tone: TagTone } | undefined {
  const { status, game_item: item } = receipt;
  if (item && status === ReceiptStatus.PAID) switch (item.status) {
    case GameItemStatus.CLAIMED: return { label: "lIsIFo", tone: "positive" };
    case GameItemStatus.UNCLAIMED: return { label: "+tqSi3", tone: "warning" };
    case GameItemStatus.REDEEMED: return { label: "Osji1u", tone: "positive" };
    case GameItemStatus.FAILED: return { label: "Yo4ru6", tone: "critical" };
    default: return { label: linked ? "y7F0Re" : "HHC5Z4", tone: "warning" };
  }
  switch (status) {
    case ReceiptStatus.PENDING: return { label: "y7F0Re", tone: "muted" };
    case ReceiptStatus.FAILED: return { label: "Yo4ru6", tone: "critical" };
    case ReceiptStatus.REVERSED: return { label: "YQv9Li", tone: "critical" };
    case ReceiptStatus.CANCELED: return { label: "ttkBhy", tone: "critical" };
    case ReceiptStatus.PARTIALLY_REFUNDED: return { label: "lYbZzz", tone: "positive" };
    case ReceiptStatus.REFUNDED: return { label: "ZBb6NK", tone: "positive" };
  }
}

export function refundText({ policy, eligible, window }: Refund): MessageKey {
  if (!window) return policy === RefundPolicy.IN_GAME_ITEM ? "5lvoVS" : "s9TZM1";
  if (policy === RefundPolicy.PREMIUM) return eligible ? "EPYteX" : "dk7vyL";
  if (policy === RefundPolicy.GIFT) return eligible ? "16eP/L" : "owlOWc";
  return eligible ? "8uEuEe" : "dt2jVC";
}

export type InvoiceAccess = { note: MessageKey } | "invoice" | "receipt" | undefined;
export function invoiceAccess(receipt: Receipt): InvoiceAccess {
  const payment = receiptPayment(receipt), completed = payment?.status === COMPLETED;
  if (externalSubscription(payment?.payment_gateway)) return completed ? { note: payment?.payment_gateway === 4 ? "tgWZR/" : "zzBl6T" } : undefined;
  if (receipt.has_invoice_url) return "invoice";
  return payment?.payment_source && completed ? "receipt" : undefined;
}

export const supportURL = () => `https://support.discord.com/hc/${getLocale().toLowerCase()}/requests/new?ticket_form_id=360000118612`;
