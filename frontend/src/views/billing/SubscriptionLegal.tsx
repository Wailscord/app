import { t } from "@/i18n";
import { roleTrialPeriod } from "../roleSubscriptions/data";
import { billingMoney, recurringAmount } from "./data";
import { billingPeriodEnd } from "./interval";
import { hostingAction } from "./hosting";
import { payButtonText } from "./PaymentMethodSelect";
import { RecurringTerms, type DeliveryConsent } from "./RecurringTerms";
import type { SubscriptionReview } from "./subscriptionSettlement";

export function subscriptionButton(checkout: SubscriptionReview): string {
  if ("order" in checkout) return hostingAction(checkout.order);
  const text = t("offer" in checkout ? "O0etsF" : "tier" in checkout ? "YScQSF" : "fM5ZsX");
  return payButtonText(text, checkout.invoice.checkout_context?.payment_sources, checkout.paymentSourceId);
}

export function SubscriptionLegal({ checkout, immediateDelivery }: { checkout: SubscriptionReview; immediateDelivery?: DeliveryConsent }) {
  const app = "tier" in checkout;
  const plan = "plan" in checkout ? checkout.plan : checkout.listing.subscription_plans[0];
  const hosting = "order" in checkout;
  const downgrade = hosting && checkout.order.active?.upgrade === false;
  const trial = app || hosting ? undefined : checkout.trial;
  return <div className="subscriptionLegal">
    <RecurringTerms app={app} button={subscriptionButton(checkout)} plan={plan} trial={!!trial} delivery={immediateDelivery}
      totalDue={billingMoney(downgrade ? 0 : checkout.invoice.total, checkout.invoice.currency)}
      renewalPrice={billingMoney(recurringAmount(checkout.renewal, plan.id), checkout.renewal.currency)}
      startDate={new Date(downgrade && checkout.active ? checkout.active.current_period_end : checkout.invoice.subscription_period_end)}
      reduced={trial && trial.interval_count > 1 ? { price: billingMoney(0, checkout.renewal.currency), period: roleTrialPeriod(trial, false),
        until: "offer" in checkout ? new Date(checkout.invoice.subscription_period_end) : billingPeriodEnd(trial) } : undefined}
      sourceType={checkout.paymentSources.find((source) => source.id === checkout.paymentSourceId)?.type} />
  </div>;
}
