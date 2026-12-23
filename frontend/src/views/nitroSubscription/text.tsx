import type { ReactNode } from "react";
import { Anchor } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { boostQuantity } from "@/views/guildSpace/boosts/policy";
import { billingMoney, externalSubscription, planRate, type InvoicePreview, type SubscriptionPlan } from "@/views/billing/data";
import { nitroPlanTier, prepaidSource } from "@/views/billing/planNames";
import { formatDate } from "@/utils/dates";
import { boostsCanceled, gatewayLinks, gatewayName, gracePeriodEnd, holdEnd, invoiceAmount, isCanceled, pausedForCredit, pauseLength,
  planItem, SubscriptionStatus, type NitroSubscription } from "./model";

const pastDueHelp = "https://support.discord.com/hc/articles/23082866222871";
const link = (children: ReactNode, key: string, url?: string) => <Anchor key={key} href={url}>{children}</Anchor>;
const bold = (children: ReactNode, key: string) => <b key={key}>{children}</b>;
const format = (key: MessageKey, values: Record<string, unknown> = {}) => tx(key, { $b: bold, $link: link, ...values });

function pastDue(subscription: NitroSubscription) {
  return format("d+0vwo", { endDate: formatDate(gracePeriodEnd(subscription), "LL"),
    $link: (children: ReactNode, key: string) => link(children, key, pastDueHelp) });
}

type Priced = "plain" | "inclusive" | "exclusive";
const lines: Readonly<Record<"basic" | "classic" | "nitro", Record<"active" | "canceled" | "hold", Record<Priced, MessageKey>> & { unpaid: MessageKey }>> = {
  basic: {
    active: { plain: "zYx3Y6", inclusive: "cd+hqB", exclusive: "NUkcpF" }, canceled: { plain: "JshLzq", inclusive: "USi/nc", exclusive: "FS//l2" },
    hold: { plain: "SsLIXS", inclusive: "5mv+2i", exclusive: "nkAEfZ" }, unpaid: "cmkbFB",
  },
  classic: {
    active: { plain: "8rSipI", inclusive: "VsKcFB", exclusive: "hJ5xEX" }, canceled: { plain: "K6tYFa", inclusive: "cXy8Bp", exclusive: "C/XsHt" },
    hold: { plain: "0+/WH7", inclusive: "HBkIBi", exclusive: "ZsO1Sx" }, unpaid: "McIzwj",
  },
  nitro: {
    active: { plain: "U+z/HJ", inclusive: "jRy6/J", exclusive: "tTNE8M" }, canceled: { plain: "EcSdRH", inclusive: "xoFgRh", exclusive: "nXdbKo" },
    hold: { plain: "ivjxcn", inclusive: "5C/0QG", exclusive: "xfYkhu" }, unpaid: "0HopYf",
  },
};

export interface ActiveDiscount { percent: number; months: number }
interface PlanDescription {
  subscription: NitroSubscription; plan: SubscriptionPlan; renewal: InvoicePreview; discount?: ActiveDiscount; freePremium?: boolean; coveredByCredit?: boolean;
}

function discountNote(subscription: NitroSubscription, plan: SubscriptionPlan, inclusive: boolean, discount: ActiveDiscount) {
  const values = { percent: discount.percent, regularPrice: planRate(plan), numMonths: discount.months };
  if (plan.interval === 2) return format("z2oQtA", { ...values, renewalDate: new Date(subscription.current_period_end) });
  return t(inclusive ? "3ZiutU" : "G6+XOT", values);
}

export function planDescription({ subscription, plan, renewal, discount, freePremium = false, coveredByCredit = false }: PlanDescription): ReactNode {
  const tier = nitroPlanTier([{ plan_id: plan.id }]);
  const nitro = tier === 2, text = lines[tier === 3 ? "basic" : tier === 1 ? "classic" : "nitro"];
  const external = externalSubscription(subscription.payment_gateway);
  const amount = invoiceAmount(renewal, "nitro");
  const priced: Priced = subscription.payment_gateway != null && external ? "plain" : renewal.tax_inclusive ? "inclusive" : "exclusive";
  const values = { price: planRate(plan, billingMoney(amount ?? plan.price, renewal.currency)), num: 2 };
  const unpaidSource = subscription.payment_source_id == null && !external && !freePremium && !coveredByCredit;
  if (isCanceled(subscription) || unpaidSource) return format(text.canceled[priced], values);
  switch (subscription.status) {
    case SubscriptionStatus.ACCOUNT_HOLD: return format(text.hold[priced], values);
    case SubscriptionStatus.UNPAID: return subscription.latest_invoice?.status === 1 ? format(text.unpaid, values) : format(text.active[priced], values);
    case SubscriptionStatus.PAUSE_PENDING: {
      const pauseDuration = pauseLength(subscription), pauseDate = new Date(subscription.current_period_end);
      return pauseDuration === undefined ? format("VlWufv", { pauseDate }) : format("WUfOD5", { pauseDate, pauseDuration });
    }
    case SubscriptionStatus.PAUSED:
      if (pausedForCredit(subscription) || !subscription.pause_ends_at) return format(text.active[priced], values);
      return format("6RTdZA", { resumeDate: new Date(subscription.pause_ends_at) });
    case SubscriptionStatus.BILLING_RETRY: return nitro ? format("IlJ/HV", { endDate: holdEnd(subscription) }) : format(text.active[priced], values);
    case SubscriptionStatus.PAST_DUE: return pastDue(subscription);
    default: return discount && nitro ? discountNote(subscription, plan, renewal.tax_inclusive, discount) : format(text.active[priced], values);
  }
}

function pausedInformation(subscription: NitroSubscription, price: string, nitroOnly: boolean) {
  if (pausedForCredit(subscription)) return format("Q18lRK", { renewalDate: new Date(subscription.current_period_end), price });
  const planName = t("Ipxkog");
  if (!subscription.pause_ends_at) return nitroOnly ? format("KTYQCg", { planName, price }) : t("fMz6Lg");
  const resumeDate = new Date(subscription.pause_ends_at);
  return nitroOnly ? format("zcgtzf", { planName, resumeDate, price }) : format("V8+l6k", { resumeDate });
}

export function billingInformation({ subscription, renewal, openInvoice, sourceType, nitroOnly = false, lent = false }: {
  subscription: NitroSubscription; renewal: InvoicePreview; openInvoice?: InvoicePreview; sourceType?: number; nitroOnly?: boolean; lent?: boolean;
}): ReactNode {
  const { status, payment_gateway: gateway } = subscription;
  const pastDue = status === SubscriptionStatus.PAST_DUE;
  const invoice = pastDue && openInvoice ? openInvoice : renewal;
  const price = billingMoney(nitroOnly ? invoiceAmount(invoice, "nitro") ?? 0 : invoice.total, invoice.currency);
  const external = externalSubscription(gateway);
  const gatewayValues = { paymentGatewayName: gatewayName(gateway), paymentSourceLink: gatewayLinks(gateway).payment, subscriptionManagementLink: gatewayLinks(gateway).manage };
  const renewalDate = new Date(renewal.subscription_period_start);
  if (lent) return format("7ZS2m1", { trialEnd: new Date(subscription.current_period_end) });
  if (status === SubscriptionStatus.CANCELED) return format("Whp/qk", { endDate: renewalDate });
  if (status === SubscriptionStatus.PAUSE_PENDING) return format("uBLUGU", { pauseDate: new Date(subscription.current_period_end), resumeDate: new Date(subscription.pause_ends_at ?? subscription.current_period_end) });
  if (status === SubscriptionStatus.PAUSED) return pausedInformation(subscription, price, nitroOnly);
  if (pastDue) return format(external ? "U2hb3W" : "qEIzyi", { ...gatewayValues, endDate: gracePeriodEnd(subscription), price });
  if (status === SubscriptionStatus.BILLING_RETRY || status === SubscriptionStatus.ACCOUNT_HOLD) return format(external ? "dtcxw+" : "EMTLOT", { ...gatewayValues, endDate: holdEnd(subscription), price });
  if (prepaidSource(sourceType)) return format("awpB0C", { prepaidEndDate: new Date(subscription.current_period_end) });
  if (status === SubscriptionStatus.UNPAID) return format("CzTKom", { maxProcessingTimeInDays: 14 });
  if (external) return format("ZlWXgR", { ...gatewayValues, renewalDate });
  return nitroOnly ? format("Vl3cED", { planName: t("Ipxkog"), renewalDate, price }) : format("Q18lRK", { renewalDate, price });
}

export function boostDescription({ subscription, plan, renewal, unitPrice }: {
  subscription: NitroSubscription; plan: Pick<SubscriptionPlan, "interval" | "interval_count">; renewal?: InvoicePreview; unitPrice?: number;
}): ReactNode {
  const quantity = boostQuantity(subscription.items);
  const next = subscription.renewal_mutations ? boostQuantity(subscription.renewal_mutations.items) : quantity;
  const pending = Math.max(0, quantity - next), partial = next > 0 && pending > 0;
  const external = externalSubscription(subscription.payment_gateway);
  const amount = external ? undefined : (renewal && invoiceAmount(renewal, "boost")) ?? (unitPrice === undefined ? undefined : unitPrice * (partial ? next : quantity));
  const rate = amount === undefined ? undefined : planRate({ ...plan, id: "", sku_id: "", price: amount, currency: subscription.currency }, billingMoney(amount, subscription.currency));
  const priced: Priced = rate === undefined ? "plain" : renewal?.tax_inclusive ?? true ? "inclusive" : "exclusive";
  const pick = (keys: Record<Priced, MessageKey>, values: Record<string, unknown>) => format(keys[priced], { ...values, rate });
  if (boostsCanceled(subscription)) return pick({ plain: "3/WTrI", inclusive: "0ozBSB", exclusive: "yjsv/s" }, { quantity });
  switch (subscription.status) {
    case SubscriptionStatus.ACCOUNT_HOLD: return pick({ plain: "Nlf3nc", inclusive: "oiRy7v", exclusive: "0QxOAi" }, { quantity, boostQuantity: quantity });
    case SubscriptionStatus.PAUSE_PENDING: case SubscriptionStatus.PAUSED:
      return pausedForCredit(subscription) ? format("5iud9s", { quantity }) : t("CduWAm");
    case SubscriptionStatus.PAST_DUE: if (!planItem(subscription)) return pastDue(subscription);
  }
  if (partial) return pick({ plain: "krRy+d", inclusive: "4nc7+E", exclusive: "BmaudS" }, { activeQuantity: next, pendingQuantity: pending });
  return pick({ plain: "5iud9s", inclusive: "eDwrLA", exclusive: "ijSDcI" }, { quantity });
}
