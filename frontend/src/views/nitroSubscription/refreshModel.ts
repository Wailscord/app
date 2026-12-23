import { externalSubscription, type InvoicePreview } from "@/views/billing/data";
import { prepaidSource } from "@/views/billing/planNames";
import { directResubscribe, type NitroMembership } from "./data";
import { gracePeriodEnd, holdEnd, invoiceAmount, isCanceled, pausedForCredit, pendingPlanChange, planTier, SubscriptionStatus } from "./model";

const DAY = 86_400_000;
const referralDiscount = "1542641936282681344";
const churnDiscounts: Readonly<Record<string, readonly [number, number]>> = {
  "1204865493622587392": [30, 1], "1552063009336066098": [10, 1], "1552063020560154694": [50, 1], "1204867673024888832": [30, 3], "1565485890367913984": [40, 1],
};

export type RefreshOffer = "trial" | "discount" | "churn-discount" | "churn-offer" | "referral-discount";
export interface ReadyOffer { discountId: string; percent: number; months: number }
export type PaymentWarning = { kind: "no-method"; end: Date } | { kind: "failed" | "hold"; end: Date } | { kind: "expired"; days: number };
export interface RefreshedView {
  offer?: RefreshOffer; percent?: number; months?: number; active: boolean;
  warning?: PaymentWarning; canceled: boolean; pausing: boolean; paused: boolean; next?: string; variant: "normal" | "offer" | "warning" | "ending" | "duplicate";
}

function invoiceDiscount(invoice: InvoicePreview) {
  for (const { discounts } of invoice.invoice_items ?? []) for (const { discount_id: id } of discounts ?? []) if (id && churnDiscounts[id]) return churnDiscounts[id];
}

function paymentWarning(membership: NitroMembership, primary: boolean, freePremium: boolean, now: number): PaymentWarning | undefined {
  const { subscription, renewalWithCredit, sources, openInvoice } = membership;
  if (externalSubscription(subscription.payment_gateway)) return;
  const { status } = subscription, pastDue = status === SubscriptionStatus.PAST_DUE;
  const source = sources.find((row) => row.id === subscription.payment_source_id);
  const soon = Date.parse(subscription.current_period_end) - now < 8 * DAY;
  if (!subscription.payment_source_id && renewalWithCredit.total > 0 && (soon || pastDue) && !freePremium) return { kind: "no-method", end: new Date(subscription.current_period_end) };
  if (primary && pastDue && openInvoice && prepaidSource(source?.type)) return { kind: "expired", days: Math.trunc((now - Date.parse(subscription.current_period_start)) / DAY) };
  if (status === SubscriptionStatus.ACCOUNT_HOLD || status === SubscriptionStatus.BILLING_RETRY && planTier(subscription) === "nitro") return { kind: "hold", end: holdEnd(subscription) };
  if (pastDue) return { kind: "failed", end: gracePeriodEnd(subscription) };
}

function offerOf(membership: NitroMembership, warning: boolean, ready: ReadyOffer | undefined, now: number): Pick<RefreshedView, "offer" | "percent" | "months" | "active"> {
  const { subscription, discount, renewalWithCredit } = membership;
  const id = subscription.metadata?.active_discount_id, canceled = isCanceled(subscription);
  const active = { active: !!discount, percent: discount?.percent, months: discount?.months };
  if (!warning && canceled && ready && churnDiscounts[ready.discountId] && directResubscribe(membership)) return { ...ready, active: false, offer: "churn-offer" };
  if (warning || canceled) return active;
  if (discount && id === referralDiscount) return { ...active, offer: "referral-discount" };
  const upcoming = invoiceDiscount(renewalWithCredit);
  if (directResubscribe(membership) && (upcoming || discount && typeof id === "string" && churnDiscounts[id])) {
    const [percent, months] = upcoming ?? [];
    return { active: !!discount, offer: "churn-discount", percent: discount?.percent ?? percent, months: discount?.months ?? months };
  }
  if (planTier(subscription) !== "nitro" || externalSubscription(subscription.payment_gateway) || subscription.status !== SubscriptionStatus.ACTIVE) return active;
  if (subscription.trial_ends_at && Date.parse(subscription.trial_ends_at) > now) return { ...active, offer: "trial" };
  return discount ? { ...active, offer: "discount" } : active;
}

export function refreshedView(membership: NitroMembership, options: { primary: boolean; freePremium: boolean; ready?: ReadyOffer }, now = Date.now()): RefreshedView {
  const { subscription } = membership;
  const warning = paymentWarning(membership, options.primary, options.freePremium, now);
  const canceled = isCanceled(subscription), pausing = subscription.status === SubscriptionStatus.PAUSE_PENDING;
  const paused = subscription.status === SubscriptionStatus.PAUSED && !pausedForCredit(subscription);
  const offer = offerOf(membership, !!warning, options.ready, now);
  const next = options.primary && !offer.offer && !warning && !canceled && !pausing && !paused ? pendingPlanChange(subscription) : undefined;
  const variant = !options.primary ? "duplicate" : warning ? "warning" : offer.offer === "churn-offer" ? "offer" : canceled || pausing || paused ? "ending" : offer.offer ? "offer" : "normal";
  return { ...offer, warning, canceled, pausing, paused, next, variant };
}

export function offerPrice(membership: NitroMembership, { offer, percent = 0 }: RefreshedView, full: number): number {
  if (offer === "trial") return 0;
  const billed = offer === "churn-discount" || offer === "referral-discount" ? invoiceAmount(membership.renewalWithCredit, "nitro") : undefined;
  return billed ?? Math.round(full * (1 - percent / 100));
}
