import { useState } from "react";
import { Anchor, Button, Modal, Select, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { refreshed } from "@/stores/copyRefresh";
import { AddPaymentSource } from "@/views/billing/AddPaymentSource";
import { currencyOptions } from "@/views/billing/currencies";
import { billingMoney, externalSubscription, planCurrencies, type InvoicePreview, type PaymentSource } from "@/views/billing/data";
import { PaymentSourceSummary } from "@/views/billing/PaymentSourceSummary";
import { useAction } from "./CancelFlow";
import { changeCurrency, changeSource, previewRenewal, type NitroMembership } from "./data";
import { gatewayLinks, gatewayName } from "./model";

interface Quote { invoice: InvoicePreview; source?: PaymentSource }
const pricingHelp = "https://support.discord.com/hc/articles/4407269525911";

function sourceOptions({ sources, renewal }: NitroMembership) {
  const enabled = renewal.checkout_context?.payment_sources;
  return sources.filter((source) => !source.invalid && enabled?.find((row) => row.id === source.id)?.enabled !== false);
}

export function NitroPayment({ session, membership, reload, onPay }: { session: PrivatePanelSession; membership: NitroMembership; reload(): void; onPay?: () => void }) {
  const { subscription, renewal } = membership;
  const { busy, error, run } = useAction();
  const [quote, setQuote] = useState<Quote>();
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const gateway = subscription.payment_gateway;
  if (externalSubscription(gateway)) return <div className="nitroPayment"><Text variant="body-md/semibold">{t(refreshed("rTk9v/", "ysyLl5"), { paymentGatewayName: gatewayName(gateway) })}</Text>
    <Anchor href={gatewayLinks(gateway).payment}>{t("SgX7Ra")}</Anchor></div>;
  const apply = async ({ source, invoice }: Quote) => {
    if (source) await changeSource(session, membership, source, invoice);
    else await changeCurrency(session, membership, invoice);
    setQuote(undefined); reload();
  };
  const change = async (next: { source: PaymentSource } | { currency: string }) => {
    const invoice = await previewRenewal(session, subscription, "source" in next ? { payment_source_id: next.source.id } : { currency: next.currency });
    const review: Quote = { invoice, source: "source" in next ? next.source : undefined };
    if (invoice.currency !== renewal.currency || invoice.total !== renewal.total) setQuote(review);
    else await apply(review);
  };
  const sources = sourceOptions(membership), allowed = planCurrencies(renewal.checkout_context?.allowed_currencies, membership.plan, subscription.payment_source_id);
  const current = sources.find((source) => source.id === subscription.payment_source_id);
  const pick = (id: string) => {
    const source = sources.find((row) => row.id === id);
    if (source && source.id !== current?.id) void run(() => change({ source }));
  };
  return <div className="nitroPayment"><Text variant="body-md/semibold">{t("iRzXKd")}</Text>
    {sources.length > 0 && <Select aria-label={t("iRzXKd")} value={current?.id ?? null} placeholder={t("iA5vA1")} disabled={busy} onChange={onPay ?? pick}
      options={sources.map((source) => ({ value: source.id, label: <PaymentSourceSummary source={source} /> }))} />}
    <Button size="small" variant="secondary" disabled={busy} onClick={() => setAdding(true)}>{t("CpOiEO")}</Button>
    {current && current.type !== 19 && allowed.length > 1 && <label className="nitroCurrency"><Text variant="body-sm/normal">{t("0YjaXf")}</Text>
      <Select aria-label={t("0YjaXf")} value={subscription.currency} disabled={busy} options={currencyOptions(allowed)}
        onChange={(currency) => { if (currency !== subscription.currency) void run(() => change({ currency })); }} /></label>}
    {error && !quote && <Text role="alert" variant="body-sm/normal">{error}</Text>}
    {quote && <Modal title={t("eZFTbu")} onClose={() => setQuote(undefined)} dismissable={!busy} footer={<>
      <Button variant="secondary" disabled={busy} onClick={() => setQuote(undefined)}>{t("gm1Vej")}</Button>
      <Button submitting={busy} onClick={() => void run(() => apply(quote))}>{t("p89ACt")}</Button>
    </>}><Text>{tx("oZBduD", { newCurrencyAndPrice: `${billingMoney(quote.invoice.total, quote.invoice.currency)} (${quote.invoice.currency.toUpperCase()})`, helpCenterLink: pricingHelp,
      $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</Text>
      {error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text>}</Modal>}
    {adding && <Modal title={t("eQ2bLp")} onClose={() => setAdding(false)} dismissable={!saving}>
      <AddPaymentSource checkout={{ guildId: null, account: session.account }} busy={saving} onBusyChange={setSaving} onCancel={() => setAdding(false)}
        onSaved={async (source) => { setAdding(false); await run(() => change({ source })); }} /></Modal>}
  </div>;
}
