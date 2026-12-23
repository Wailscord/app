import { useEffect, useState } from "react";
import { Anchor, Text } from "@/components/common";
import { tx, type MessageKey } from "@/i18n";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { billingMoney, externalSubscription, type InvoicePreview } from "../billing/data";
import { previewRenewal } from "../nitroSubscription/data";
import { SubscriptionStatus, type NitroSubscription } from "../nitroSubscription/model";
import { invoicePlan, planMonths } from "../nitroSubscription/planMonths";

function terms(planId: string): { text: MessageKey; intervalCount: number } {
  const months = planMonths(planId) ?? 1;
  return { text: months === 12 ? "jPz/39" : months === 1 ? "m27GpI" : "9xf5Vx", intervalCount: months };
}

export function SubscriptionTerms({ session, subscription }: { session: PrivatePanelSession; subscription: NitroSubscription }) {
  const [invoice, setInvoice] = useState<InvoicePreview>();
  const hidden = subscription.status === SubscriptionStatus.CANCELED || externalSubscription(subscription.payment_gateway);
  useEffect(() => {
    if (hidden) return;
    let active = true;
    void previewRenewal(session, subscription).then((value) => { if (active) setInvoice(value); }, () => {});
    return () => { active = false; };
  }, [session, subscription, hidden]);
  const planId = invoice && invoicePlan(invoice);
  if (hidden || !planId) return null;
  const { text, intervalCount } = terms(planId);
  return <Text variant="body-xs/normal" color="text-muted">{tx(text, { price: billingMoney(invoice.total, invoice.currency), intervalCount,
    termsUrl: "https://discord.com/terms", paidURL: "https://discord.com/terms/paid-services-terms", privacyUrl: "https://discord.com/privacy",
    $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</Text>;
}
