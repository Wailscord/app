import type { InvoicePreview } from "@/views/billing/data";

const months: Readonly<Record<string, number>> = {
  "978380692553465866": 1, "1024422698568122368": 12, "511651871736201216": 1, "511651876987469824": 12, "511651880837840896": 1, "642251038925127690": 3,
  "944037208325619722": 6, "511651885459963904": 12, "1432523012455792640": 1, "511651856145973248": 1, "511651860671627264": 12,
};
export const planMonths = (planId: string): number | undefined => months[planId];

export function invoicePlan(invoice: InvoicePreview): string | undefined {
  return invoice.invoice_items?.find((item) => item.subscription_plan_id && months[item.subscription_plan_id])?.subscription_plan_id ?? undefined;
}
