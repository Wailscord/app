import { useId, type ReactNode } from "react";
import { Text, Tooltip } from "@/components/common";
import { ChevronSmallDownIcon, CircleQuestionIcon, NitroWheelIcon } from "@/icons";
import { t } from "@/i18n";
import { billingMoney, type InvoicePreview, type SubscriptionPlan } from "./data";
import { InvoiceRows, type InvoiceRow } from "./invoiceItems";
import "./checkout.css";

export interface SummaryLine {
  id: string; label: ReactNode; amount: number;
  kind?: "tax" | "discount" | "adjustment"; tooltip?: ReactNode; tooltipLabel?: string;
}

export function summaryLines(lines: readonly SummaryLine[]): SummaryLine[] {
  const shown = lines.filter((line) => line.kind !== "tax" || line.amount !== 0);
  const taxes = shown.filter((line) => line.kind === "tax");
  if (shown.length - taxes.length !== 1) return shown;
  return taxes.length > 1 ? shown : taxes;
}
export function summarySavings(lines: readonly SummaryLine[]): { amount: number; adjusted: boolean } | undefined {
  let amount = 0, adjusted = false;
  for (const line of lines) if (line.kind === "discount" || line.kind === "adjustment") {
    amount += line.amount; adjusted ||= line.kind === "adjustment";
  }
  return amount < 0 ? { amount: -amount, adjusted } : undefined;
}

function Line({ line, currency }: { line: SummaryLine; currency: string }) {
  const id = useId();
  return <div className="checkoutLine" role="group" aria-labelledby={id}>
    <span><span id={id}>{line.label}</span>{line.tooltip != null && <Tooltip text={line.tooltip} labelChild={false}>
      <span tabIndex={0} role="img" aria-label={line.tooltipLabel}><CircleQuestionIcon size="xs" color="var(--icon-muted)" /></span></Tooltip>}</span>
    <span data-saving={line.amount < 0 || undefined}>{billingMoney(line.amount, currency)}</span>
  </div>;
}

export function OrderSummary({ lines, currency, label = t("eoXh7B"), defaultOpen }: { lines: readonly SummaryLine[]; currency: string; label?: string; defaultOpen?: boolean }) {
  const shown = summaryLines(lines), savings = summarySavings(lines);
  if (!shown.length) return null;
  if (shown.length === 1) return <div className="checkoutSummary"><Line line={shown[0]} currency={currency} /></div>;
  return <details className="checkoutSummary" open={defaultOpen}>
    <summary className="wc-focus-ring"><span>{label}</span>
      {savings && <Text tag="span" variant="body-md/medium" color="text-feedback-positive" className="checkoutSavings">{t(savings.adjusted ? "i3Q/6S" : "pDVleg", { amount: billingMoney(savings.amount, currency) })}</Text>}
      <ChevronSmallDownIcon size="sm" aria-hidden /></summary>
    <div>{shown.map((line) => <Line key={line.id} line={line} currency={currency} />)}</div>
  </details>;
}

export function SubscriptionDetails({ rows, renewal, plan, renews, defaultOpen }: { rows: readonly InvoiceRow[]; renewal: InvoicePreview; plan: SubscriptionPlan; renews: Date; defaultOpen?: boolean }) {
  const label = plan.interval_count !== 1 || plan.interval === 3 ? "jxUJkZ" : plan.interval === 2 ? "SxKq52" : "WrFWOV";
  return <details className="checkoutSummary" open={defaultOpen}>
    <summary className="wc-focus-ring"><span>{t("GGn3pp")}</span><ChevronSmallDownIcon size="sm" aria-hidden /></summary>
    <div><InvoiceRows rows={rows} />
      <div className="checkoutLine checkoutRenewal"><span><span>{t(label)}<small>{t("MR4VnX", { renewalDate: renews })}</small></span></span>
        <span>{billingMoney(renewal.subtotal, renewal.currency)}{!renewal.tax_inclusive && <small>{t("yvUaHi")}</small>}</span></div></div>
  </details>;
}

export function CheckoutNotice({ children }: { children: ReactNode }) {
  return <div className="checkoutNotice"><NitroWheelIcon size="sm" aria-hidden /><span>{children}</span></div>;
}

export function CheckoutTotal({ label = t("R0cZsM"), value }: { label?: string; value: ReactNode }) {
  const id = useId();
  return <div className="checkoutTotal" role="group" aria-labelledby={id}>
    <Text tag="span" id={id} variant="body-lg/semibold" color="text-strong">{label}</Text>
    <Text tag="span" variant="body-lg/semibold" color="text-strong">{value}</Text>
  </div>;
}

export interface CheckoutItemProps {
  header?: ReactNode; label: ReactNode; description?: ReactNode; target?: ReactNode; graphic?: ReactNode;
  price: ReactNode; oldPrice?: ReactNode; priceNote?: ReactNode;
  noteCrossed?: boolean; note?: ReactNode;
}
export function CheckoutItem({ header, label, description, target, graphic, price, oldPrice, priceNote, noteCrossed, note }: CheckoutItemProps) {
  return <>
    <div className="checkoutItem">
      {graphic && <div className="checkoutGraphic">{graphic}</div>}
      <div>
        {header && <Text variant="body-sm/semibold" color="text-muted">{header}</Text>}
        <div className="checkoutItemRow">
          <div><Text>{label}</Text>
            {description && <Text variant="body-sm/normal" color="text-muted">{description}</Text>}
            {target && <Text variant="body-sm/normal" color="text-muted">{target}</Text>}</div>
          <div className="checkoutPrice"><Text variant="body-md/medium">{oldPrice && <s>{oldPrice}</s>} {price}</Text>
            {priceNote && <Text variant={noteCrossed ? "body-xs/medium" : "body-sm/normal"} color="text-muted">{noteCrossed ? <s>{priceNote}</s> : priceNote}</Text>}</div>
        </div>
      </div>
    </div>
    {note && <Text variant="body-sm/medium" color="text-muted">{note}</Text>}
  </>;
}
