import type { ReactNode } from "react";
import { Tooltip } from "@/components/common";
import { CircleQuestionIcon } from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { trialLength, type Interval } from "@/views/nitroSubscription/offers";
import type { DiscountOffer } from "@/platform/native";
import { boostPlanIds } from "@/views/guildSpace/boosts/policy";
import { billingMoney, planRate, type InvoiceItem, type InvoicePreview, type SubscriptionPlan } from "./data";
import { billingPeriodEnd } from "./interval";
import { nitroPlanNames } from "./planNames";
import type { SummaryLine } from "./OrderSummary";
import "./invoiceItems.css";

type NamedPlan = SubscriptionPlan & { name?: string };
const emptyPlans: Readonly<Record<string, true>> = { "628379151761408000": true, "628381571568631808": true };
const planDiscount = 1, trialDiscount = 4, legacyUpgrade = 3;

const squadPlan = "1432523012455792640";
const trialNames: Readonly<Record<string, MessageKey>> = { "978380692553465866": "TZXHNj", "1024422698568122368": "eqRhC7", "511651880837840896": "aI6QXz", "511651885459963904": "1wBcPi" };

export function invoiceItemLabel(item: InvoiceItem, plan: NamedPlan, trial?: Interval): ReactNode {
  const nitro = nitroPlanNames[plan.id], free = trialNames[plan.id];
  if (free && trial && item.discounts?.some((entry) => entry.type === trialDiscount)) return tx(free, { duration: trialLength(trial) });
  if (nitro) return t(nitro);
  if (plan.id === squadPlan) return t("8bPDtb", { premiumGroupProductName: t("aFBQ3d") });
  const { interval, interval_count: intervalCount } = plan;
  if (boostPlanIds[plan.id]) {
    return tx(interval === 2 ? "JVW4UN" : intervalCount > 1 ? "YAIIWp" : "3BYyip", { num: item.quantity, intervalCount });
  }
  return t(interval === 2 ? "V6UFQM" : intervalCount > 1 ? "9ydggS" : "6oq128", { planName: plan.name ?? "", intervalCount });
}

export function mergeInvoiceItems(items: readonly InvoiceItem[]): InvoiceItem[] {
  const rows: { item: InvoiceItem; lines: number }[] = [];
  for (const item of items) {
    const same = rows.find(({ item: row }) => row.subscription_plan_id === item.subscription_plan_id && row.subscription_plan_price === item.subscription_plan_price &&
      row.amount === item.amount && JSON.stringify(row.discounts ?? []) === JSON.stringify(item.discounts ?? []));
    if (!same) rows.push({ item, lines: 1 });
    else {
      same.item = { ...same.item, quantity: same.item.quantity + item.quantity };
      same.lines++;
    }
  }
  return rows.map(({ item, lines }) => lines === 1 ? item : { ...item, amount: item.amount * item.quantity,
    discounts: item.discounts?.map((discount) => ({ ...discount, amount: discount.amount * item.quantity })) });
}

export interface InvoiceRow {
  id: string; label: ReactNode; value: string; tooltip?: ReactNode; tooltipLabel?: string;
  note?: string; oldValue?: string;
}

export function discountPeriod({ discount: { user_usage_limit_interval: unit, user_usage_limit_interval_count: count } }: DiscountOffer): Pick<SubscriptionPlan, "interval" | "interval_count"> {
  return unit === 4 ? { interval: 3, interval_count: 7 * count } : { interval: unit, interval_count: count };
}
export function renewalDiscount(item: InvoiceItem | undefined, offer: DiscountOffer | undefined): { ends?: Date } | undefined {
  if (!offer || !item?.discounts?.some((entry) => entry.type === planDiscount && entry.discount_id === offer.discount_id)) return;
  if (offer.discount.user_usage_limit_interval_count === 1) return {};
  return { ends: billingPeriodEnd(discountPeriod(offer), offer.applied_at ? Date.parse(offer.applied_at) : undefined) };
}

function boostTooltip() {
  return { tooltip: tx("UDop9c"), tooltipLabel: t("P68ePO") };
}

export function renewalRows(renewal: InvoicePreview, plans: readonly NamedPlan[], current?: InvoicePreview, offer?: DiscountOffer): InvoiceRow[] {
  const find = (id?: string | null) => plans.find((plan) => plan.id === id);
  const base = find(renewal.invoice_items?.[0]?.subscription_plan_id), before = find(current?.invoice_items?.[0]?.subscription_plan_id);
  const changed = !!base && !!before && (base.interval !== before.interval || base.interval_count !== before.interval_count);
  const rows: InvoiceRow[] = [];
  for (const item of mergeInvoiceItems(renewal.invoice_items ?? [])) {
    const plan = find(item.subscription_plan_id);
    if (!plan || emptyPlans[plan.id]) continue;
    const discount = renewalDiscount(item, offer), full = (item.subscription_plan_price ?? plan.price) * item.quantity;
    const rate = (amount: number) => planRate(plan, billingMoney(amount, renewal.currency));
    const row = { id: plan.id, label: invoiceItemLabel(item, plan), value: rate(discount && !discount.ends ? full : item.amount) };
    if (nitroPlanNames[plan.id]) rows.unshift(discount?.ends ? { ...row, note: t("Chj1Ke", { discountEndDate: discount.ends }) } : row);
    else rows.push({ ...row, ...(changed && boostPlanIds[plan.id] && boostTooltip()),
      oldValue: item.discounts?.some((entry) => entry.type === planDiscount) && full > item.amount ? rate(full) : undefined });
  }
  return rows;
}

export function planChangeLines(invoice: InvoicePreview, plan: NamedPlan): SummaryLine[] {
  const items = mergeInvoiceItems(invoice.invoice_items ?? []);
  const main = items.find((item) => item.subscription_plan_id === plan.id);
  if (!main) return [];
  const discount = main.discounts?.find((entry) => entry.type === planDiscount)?.amount ?? 0;
  const full = main.quantity * ((main.subscription_plan_price ?? plan.price) - discount);
  const credit = items.find((item) => !boostPlanIds[item.subscription_plan_id ?? ""] && item.amount < 0)?.amount ?? 0;
  const promotion = items.find((item) => item.subscription_plan_id == null && item.discounts?.some((entry) => entry.type === legacyUpgrade))?.amount ?? 0;
  const adjustment = main.amount + credit + promotion - full;
  let boosts = 0;
  for (const item of items) if (boostPlanIds[item.subscription_plan_id ?? ""]) boosts += item.amount;
  const lines: SummaryLine[] = [{ id: plan.id, label: invoiceItemLabel(main, plan), amount: full }];
  if (adjustment && !main.discounts?.some((entry) => entry.type === trialDiscount)) {
    const planName = t(plan.sku_id === "978380684370378762" ? "t9uG/o" : plan.sku_id === "521846918637420545" ? "FSOz78" : "lG6a5x");
    lines.push({ id: "plan-adjustment", kind: "adjustment", label: t("ZSVged", { planName }), amount: adjustment, tooltip: t("JmwQJM"), tooltipLabel: t("JmwQJM") });
  }
  if (boosts) lines.push({ id: "boost-adjustment", kind: "adjustment", label: t("+as5ZZ"), amount: boosts, ...boostTooltip() });
  return lines;
}

export const taxLine = (invoice: Pick<InvoicePreview, "tax">): SummaryLine => ({ id: "tax", kind: "tax", label: t("jiRvC7"), amount: invoice.tax });

export function addedBoostRate(invoice: InvoicePreview, plan: NamedPlan, quantity: number): { amount: number; full?: number } {
  const item = mergeInvoiceItems(invoice.invoice_items ?? []).find((row) => boostPlanIds[row.subscription_plan_id ?? ""] && row.amount >= 0);
  if (!item?.quantity) return { amount: plan.price * quantity };
  const unit = item.subscription_plan_price ?? plan.price;
  const saved = item.discounts?.reduce((sum, discount) => sum + discount.amount, 0) ?? 0;
  return { amount: Math.round((unit - saved / item.quantity) * quantity), full: item.discounts?.some(({ type }) => type === planDiscount) ? unit * quantity : undefined };
}

export function purchaseLines(invoice: InvoicePreview, plans: readonly NamedPlan[], trial?: Interval): SummaryLine[] {
  const lines: SummaryLine[] = [];
  for (const [index, item] of mergeInvoiceItems(invoice.invoice_items ?? []).entries()) {
    const plan = plans.find((entry) => entry.id === item.subscription_plan_id);
    if (!plan || emptyPlans[plan.id]) continue;
    const discount = item.discounts?.find((entry) => entry.type === planDiscount)?.amount ?? 0;
    lines.push({ id: `${plan.id}-${index}`, label: invoiceItemLabel(item, plan, trial), amount: item.amount + discount });
    if (discount) lines.push({ id: `discount-${index}`, kind: "discount", label: t("9yHcmL"), amount: -discount });
  }
  return [...lines, taxLine(invoice)];
}

export function InvoiceRows({ rows, className }: { rows: readonly InvoiceRow[]; className?: string }) {
  return <dl className={className ? `invoiceRows ${className}` : "invoiceRows"}>{rows.map(({ id, label, value, tooltip, tooltipLabel, note, oldValue }) => <div key={id}>
    <dt>{label}{tooltip != null && <Tooltip text={tooltip} labelChild={false}>
      <span tabIndex={0} role="img" aria-label={tooltipLabel}><CircleQuestionIcon size="xs" color="var(--icon-muted)" /></span></Tooltip>}</dt>
    <dd data-saving={oldValue ? true : undefined}>{value}{oldValue && <small><s>{oldValue}</s></small>}{note && <small className="invoiceSaving">{note}</small>}</dd>
  </div>)}</dl>;
}
