import { useEffect, useLayoutEffect, useState } from "react";
import { Anchor, Button, Checkbox, Modal, Select, Spinner, Text } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { TagIcon } from "@/icons";
import { useCountryCode, useCurrentUser, useExperimentBucket } from "@/stores";
import { AppPriceChanged, prepareAppCheckout } from "../discoverApps/subscription";
import { prepareTrial, TrialPriceChanged } from "./trial";
import { hostingError, HostingPriceChanged, hostingSourceEnabled, prepareHostingCheckout } from "./hosting";
import { RolePriceChanged, selectRolePaymentSource, type RoleCheckout } from "../roleSubscriptions/data";
import { RoleTierWelcome } from "../roleSubscriptions/RoleTierWelcome";
import { useBillingError } from "./BillingNotice";
import { pendingSubscription, SubscriptionPurchase, type SubscriptionReview } from "./subscriptionSettlement";
import { billingMoney, planRate, requiresImmediateDelivery, subscriptionSourceEnabled, type PaymentSource } from "./data";
import type { ActivityPayment } from "./activityPayment";
import { AddPaymentSource } from "./AddPaymentSource";
import { taxLine } from "./invoiceItems";
import { CheckoutItem, CheckoutTotal, OrderSummary, type SummaryLine } from "./OrderSummary";
import { NeedsSource, PaymentMethodSelect } from "./PaymentMethodSelect";
import { subscriptionButton, SubscriptionLegal } from "./SubscriptionLegal";
import "./subscription.css";

function rolePrice({ listing, invoice, trial }: RoleCheckout) {
  const plan = listing.subscription_plans[0];
  if (!trial) return { price: planRate(plan) };
  return { price: t("hXcaLT", { price: billingMoney(0, invoice.currency) }), priceNote: t(plan.interval === 2 ? "ECT4A5" : "v9QeON", { price: billingMoney(plan.price, plan.currency) }) };
}
function reviewLines(checkout: SubscriptionReview): SummaryLine[] {
  const { invoice } = checkout, tax = taxLine(invoice);
  if ("order" in checkout && checkout.active && checkout.plan.price !== invoice.subtotal) return [
    { id: "plan", label: checkout.order.planName, amount: checkout.plan.price },
    { id: "adjustment", kind: "adjustment", label: t("0PL2mz"), amount: invoice.subtotal - checkout.plan.price }, tax];
  return [{ id: "plan", label: t("0YJHm5"), amount: invoice.subtotal }, tax];
}
function Review({ checkout, guildName, busy, acceptedTerms, onTerms, onSource, onPlan, onAddCard, immediateDelivery, statutoryRefund }: {
  checkout: SubscriptionReview; guildName?: string; busy: boolean; acceptedTerms: boolean; onTerms: (value: boolean) => void;
  onSource: (id: string) => void; onPlan: (id: string) => void; onAddCard: () => void;
  immediateDelivery: boolean; statutoryRefund: boolean;
}) {
  const hosting = "order" in checkout;
  const downgrade = hosting && checkout.order.active?.upgrade === false;
  return <div className="checkoutReview">
    {hosting ? <>
      <CheckoutItem label={t("6AKZvg", { gameName: checkout.order.gameName })} description={checkout.order.planName} price={planRate(checkout.plan)} />
      {!checkout.active && <p>{checkout.order.serverName} ({checkout.order.regionId})</p>}
      {downgrade && <Text variant="body-sm/medium" color="text-muted" role="status">{t("MmcIbA")}</Text>}
    </> : "offer" in checkout ? <>
      <h3>{t("8CVUrV")}</h3>
      <div className="subscriptionPaymentSource"><span>{t("ZCsqqJ")}</span>
        <Select aria-label={t("ZCsqqJ")} value={checkout.plan.id} disabled={busy} onChange={onPlan}
          options={checkout.plans.map((plan) => ({ value: plan.id, label: `${t(plan.interval === 1 ? "PD6k79" : "LtJgTC")} (${planRate(plan)})` }))} />
      </div>
    </> : "tier" in checkout ? <>
      <CheckoutItem header={checkout.applicationName} label={checkout.tier.title} price={planRate(checkout.plan)} description={guildName ? undefined : t("2zUa6I")}
        target={guildName && tx("mXvZt2", { guildName, icon: null, $b: (children, key) => <b key={key}>{children}</b> })} />
      {checkout.tier.description && <p>{checkout.tier.description}</p>}
    </> : <>
      <CheckoutItem header={guildName} label={checkout.listing.name} description={t("2zUa6I")} {...rolePrice(checkout)} />
      <p>{checkout.listing.description}</p>
      {checkout.reviewWarning && <p role="status">{checkout.reviewWarning}</p>}
    </>}
    <PaymentMethodSelect sources={checkout.paymentSources} contexts={checkout.invoice.checkout_context?.payment_sources} value={checkout.paymentSourceId} disabled={busy}
      trial={"offer" in checkout || "trial" in checkout && !!checkout.trial}
      unavailable={({ id }) => hosting ? !hostingSourceEnabled(checkout, id) : "plan" in checkout && !subscriptionSourceEnabled(checkout, id)} onChange={onSource} onAdd={onAddCard} />
    {!downgrade && <OrderSummary lines={reviewLines(checkout)} currency={checkout.invoice.currency} />}
    <CheckoutTotal value={billingMoney(downgrade ? 0 : checkout.invoice.total, checkout.invoice.currency)} />
    <SubscriptionLegal checkout={checkout} immediateDelivery={immediateDelivery ? {
      accepted: acceptedTerms, onChange: onTerms, disabled: busy, statutoryRefund,
    } : undefined} />
  </div>;
}

type Receipt = NonNullable<SubscriptionPurchase["subscription"]>;
type Completion = "review" | "pending" | Receipt;

function checkoutTitle(checkout: SubscriptionReview, completion: Completion, guildName?: string) {
  if (completion === "review") return "trial" in checkout && checkout.trial && !("offer" in checkout) ?
    <span className="checkoutTitle">{t("Whxhpm")}<span><TagIcon size="xxs" color="currentColor" aria-hidden />{t("mWL08+")}</span></span> : t("Whxhpm");
  if (completion === "pending") return t("TfxqUO");
  if ("order" in checkout) return t(checkout.active ? "VPDgHa" : "CrCSF3");
  if ("offer" in checkout) return t("Y1q7js");
  if ("tier" in checkout) return tx("Q+qktS", { tier: checkout.tier.title });
  return tx("1HIsTk", { serverName: guildName });
}

function Confirmation({ checkout, completion, close }: { checkout: SubscriptionReview; completion: Receipt; close(): void }) {
  const plan = "plan" in checkout ? checkout.plan : checkout.listing.subscription_plans[0];
  const pendingChange = completion.renewal_mutations?.items.some((item) => item.plan_id === plan.id);
  if ("order" in checkout) return <>
    <h3>{t("6AKZvg", { gameName: checkout.order.gameName })}</h3>
    {!checkout.active && <p>{checkout.order.serverName}</p>}
    <p>{checkout.order.planName} ({planRate(checkout.plan)})</p>
    {pendingChange ? <p>{tx("+y0Tjy", { renewalDate: new Date(completion.current_period_end) })}</p> :
      <p>{tx(checkout.invoice.tax_inclusive ? "XH4raN" : "RUI48E")} {billingMoney(checkout.invoice.total, checkout.invoice.currency)}</p>}
  </>;
  if (pendingChange) return <p>{t("UlBRTl", { changeDate: new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(new Date(completion.current_period_end)) })}</p>;
  if ("offer" in checkout) return <p>{t("nP0ivR", { date: new Intl.DateTimeFormat(getLocale(), { dateStyle: "long" }).format(new Date(checkout.invoice.subscription_period_end)) })}</p>;
  if ("tier" in checkout) return <>
    <p>{checkout.guildId ? tx("vHkMF4", { tier: checkout.tier.title }) : tx("MAtQk/", { applicationName: checkout.applicationName })}</p>
    {!!checkout.tier.benefits?.length && <><h3>{t("ECKxXU")}</h3><ul>{checkout.tier.benefits.slice(0, 3).map((benefit) => <li key={benefit.id}>{benefit.name}</li>)}</ul></>}
  </>;
  return <RoleTierWelcome checkout={checkout} close={close} />;
}

function selectReview(checkout: SubscriptionReview, id: string, source?: PaymentSource, planId?: string) {
  if ("order" in checkout) {
    checkout.assertCurrent();
    return prepareHostingCheckout(checkout.order, id, checkout.loadId, checkout.mounted);
  }
  if ("offer" in checkout) return prepareTrial(checkout.session, checkout.offer, planId ?? checkout.plan.id, id || undefined, checkout.loadId);
  if ("tier" in checkout) return prepareAppCheckout(checkout, checkout.guildId, id, checkout.loadId);
  return selectRolePaymentSource(checkout, id, source);
}

export function SubscriptionCheckout({ initial, guildName, onClose, onChanged, onBack, activity }: {
  activity?: ActivityPayment;
  initial: SubscriptionReview; guildName?: string; onClose: (complete?: boolean) => void; onChanged?: () => void; onBack?: () => void;
}) {
  const account = useCurrentUser()?.id;
  const country = useCountryCode();
  const statutoryRefund = useExperimentBucket("2026-12-eea-uk-immediate-delivery-checkbox") === 1;
  const immediateDelivery = requiresImmediateDelivery(country, statutoryRefund);
  const [purchase, setPurchase] = useState(() => (!activity && pendingSubscription(initial)) || new SubscriptionPurchase(initial));
  const { checkout } = purchase;
  const [addingSource, setAddingSource] = useState(false);
  const hosting = "order" in checkout;
  const [acceptedTerms, setAcceptedTerms] = useState(!immediateDelivery);
  const [paidTerms, setPaidTerms] = useState(false);
  useLayoutEffect(() => { setAcceptedTerms(!immediateDelivery); setPaidTerms(false); },
    [country, statutoryRefund, immediateDelivery, checkout, addingSource]);
  const [busy, setBusy] = useState(false);
  const [error, setError, errorContent] = useBillingError(undefined, onClose);
  const [completion, setCompletion] = useState<Completion>(purchase.subscription ?? (purchase.state === "review" ? "review" : "pending"));
  useEffect(() => { if (account !== initial.account) onClose(); }, [account, initial.account, onClose]);
  const app = "tier" in checkout;
  const trial = "offer" in checkout;
  const close = () => { if (!busy) onClose(typeof completion === "object"); };
  const syncCompletion = () => {
    setCompletion(purchase.subscription ?? (purchase.state === "review" ? "review" : "pending"));
    if (purchase.subscription) onChanged?.();
  };
  const verify = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try { await purchase.verify("order" in initial ? initial.order.current : undefined); }
    catch (error) { setError(hosting ? hostingError(error) : error); }
    finally { syncCompletion(); setBusy(false); }
  };
  const selectSource = async (id: string, source?: PaymentSource, planId?: string) => {
    if (purchase.state !== "review") return;
    setBusy(true); setError(""); setAcceptedTerms(!immediateDelivery); setPaidTerms(false);
    try {
      const next = await selectReview(checkout, id, source, planId);
      setPurchase(new SubscriptionPurchase(next)); setAddingSource(false);
    } catch (error) { setError(hosting ? hostingError(error) : error); }
    finally { setBusy(false); }
  };
  const submit = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try { await purchase.submit(acceptedTerms && (!hosting || paidTerms), activity); }
    catch (error) {
      if (error instanceof RolePriceChanged || error instanceof AppPriceChanged || error instanceof TrialPriceChanged || error instanceof HostingPriceChanged) {
        setPurchase(new SubscriptionPurchase(error.checkout)); setAcceptedTerms(!immediateDelivery);
      }
      if (hosting) { setPaidTerms(false); setAcceptedTerms(!immediateDelivery); }
      setError(hosting ? hostingError(error) : error);
    } finally { syncCompletion(); setBusy(false); }
  };
  const missingSource = hosting ? !checkout.paymentSourceId || !hostingSourceEnabled(checkout, checkout.paymentSourceId) :
    (app || trial) && (!checkout.paymentSourceId || !subscriptionSourceEnabled(checkout, checkout.paymentSourceId));
  return <Modal title={checkoutTitle(checkout, completion, guildName)}
    onClose={close} dismissable={!busy} className="subscriptionCheckout" footer={addingSource ? undefined : completion === "review" ? <>
      <Button variant="secondary" onClick={onBack ?? close} disabled={busy}>{t(onBack ? "13/7kX" : "4gTnU0")}</Button>
      <NeedsSource missing={missingSource}><Button variant={app || hosting ? "success" : "brand"} onClick={() => void submit()} submitting={busy} disabled={!acceptedTerms || hosting && !paidTerms || missingSource}>
        {subscriptionButton(checkout)}
      </Button></NeedsSource>
    </> : completion === "pending" ? <>
      <Button variant="secondary" onClick={close} disabled={busy}>{t("ti7FrI")}</Button>
      <Button submitting={busy} onClick={() => void verify()}>{t("w3ND8L")}</Button>
    </> : <Button variant={app ? "secondary" : "brand"} onClick={close}>{t(app || trial || hosting ? "JtWl+a" : "Ph+ecI")}</Button>}>
    {addingSource ? <AddPaymentSource checkout={checkout} eligiblePaymentGateways={app ? checkout.tier.sku.eligible_payment_gateways : undefined}
      busy={busy} onBusyChange={setBusy} onSaved={(source) => selectSource(source.id, source)} onCancel={() => setAddingSource(false)} /> : completion === "review" ?
      <>
        <Review checkout={checkout} guildName={guildName} busy={busy} acceptedTerms={acceptedTerms} onTerms={setAcceptedTerms}
          onSource={(id) => void selectSource(id)} onPlan={(id) => void selectSource(checkout.paymentSourceId ?? "", undefined, id)}
          onAddCard={() => setAddingSource(true)} immediateDelivery={immediateDelivery} statutoryRefund={statutoryRefund} />
        {hosting && <Checkbox checked={paidTerms} onChange={setPaidTerms} disabled={busy || missingSource}>
          {tx("1EdAld", { paidURL: "https://discord.com/terms/paid-services-terms", $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}
        </Checkbox>}
      </> :
      completion === "pending" ? <div role="status"><Spinner aria-label={t("TfxqUO")} /><p>{t("TfxqUO")}</p></div> :
      <Confirmation checkout={checkout} completion={completion} close={close} />}
    {error && <div role="alert" className="subscriptionCheckoutError">{errorContent}</div>}
  </Modal>;
}
