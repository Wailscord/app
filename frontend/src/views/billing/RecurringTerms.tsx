import type { ReactNode } from "react";
import { Anchor, Checkbox } from "@/components/common";
import { t, tx } from "@/i18n";
import type { SubscriptionPlan } from "./data";

export interface DeliveryConsent { accepted: boolean; disabled: boolean; statutoryRefund: boolean; onChange(value: boolean): void }
export interface ReducedTerms { price: string; period: string; until: Date }
interface RecurringTermsProps {
  app?: boolean;
  button: string; totalDue: string; renewalPrice: string; plan: Pick<SubscriptionPlan, "interval" | "interval_count">; startDate: Date;
  trial?: boolean; reduced?: ReducedTerms; sourceType?: number; delivery?: DeliveryConsent;
}

export const termsLink = (children: ReactNode, key: string, url?: string) => <Anchor key={key} href={url}>{children}</Anchor>;

export function DeliveryTerms({ accepted, disabled, statutoryRefund, onChange }: DeliveryConsent) {
  return <>
    <p>{statutoryRefund ? tx("WW8FQx", { refundPolicyUrl: "https://support.discord.com/hc/en-us/articles/360012668071", $link: termsLink }) : t("5dmUS+")}</p>
    <Checkbox checked={accepted} onChange={onChange} disabled={disabled}>{t("XBtSMa")}</Checkbox>
  </>;
}

export function RecurringTerms({ app, button, totalDue, renewalPrice, plan, startDate, trial, reduced, sourceType, delivery }: RecurringTermsProps) {
  const key = app ? "bbgJdE" : reduced ? "A+qfZ+" : trial ? "2pNIbI" : "OH1Evm";
  return <>
    {delivery && <DeliveryTerms {...delivery} />}
    <p>{tx(key, { purchaseButtonText: button, totalDue, renewalPrice, startDate,
      interval: t(plan.interval === 1 ? "8CYJ8Y" : plan.interval === 2 ? "gvaGGA" : "iPorlt", { intervalCount: plan.interval_count }),
      ...(reduced && { trialOrDiscountPrice: reduced.price, trialDuration: reduced.period, trialOrDiscountEndDate: reduced.until, fullRenewalPrice: renewalPrice }),
      paidServicesTermsUrl: "https://discord.com/terms/paid-services-terms", contactUsUrl: "https://dis.gd/contact",
      subscriptionsFaqUrl: "https://support.discord.com/hc/en-us/articles/360017693772", $link: termsLink })}</p>
    {sourceType === 7 && <p>{t("kj9VLI")}</p>}
    {sourceType === 4 && <p>{t("UYy1/h")}</p>}
  </>;
}
