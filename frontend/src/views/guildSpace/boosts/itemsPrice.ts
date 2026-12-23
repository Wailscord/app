import { t } from "@/i18n";
import type { InvoicePreview } from "@/views/billing/data";
import type { BoostPlan, PlanPrice } from "./checkoutData";
import { boostPlanIds, hasBoostDiscount, type SubscriptionItem } from "./policy";

export function itemsPrice(items: readonly SubscriptionItem[], plans: readonly BoostPlan[], currency: string, sourceId?: string | null, invoice?: InvoicePreview): PlanPrice {
  let amount = 0;
  const discount = hasBoostDiscount(items);
  for (const item of items) {
    const plan = plans.find((plan) => plan.id === item.plan_id);
    const prices = plan?.prices?.[boostPlanIds[item.plan_id] && discount ? "3" : "0"];
    const available = invoice?.checkout_context?.available_plans?.find((plan) => plan.id === item.plan_id)?.price;
    const price = available ?? (sourceId ? prices?.payment_source_prices[sourceId]?.find((price) => price.currency === currency) : undefined) ??
      prices?.country_prices.prices.find((price) => price.currency === currency);
    if (!price || price.currency !== currency) throw new Error(t("UqJCz6"));
    amount += price.amount * item.quantity;
  }
  return { amount, currency };
}
