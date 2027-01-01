import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button, Modal, Spinner, Tooltip } from "@/components/common";
import { t, tx } from "@/i18n";
import { useCountryCode, useCurrentUser, useExperimentBucket } from "@/stores";
import { resendVerificationEmail } from "@/stores/actions/account";
import { openSettings } from "@/views/settings/store";
import { billingError, billingMoney, externalSubscription, planCurrencies, planRate, requiresImmediateDelivery } from "@/views/billing/data";
import { showExternalBoosts } from "@/views/billing/externalSubscription";
import { useBillingError } from "@/views/billing/BillingNotice";
import { AddPaymentSource } from "@/views/billing/AddPaymentSource";
import { Stepper } from "@/components/common/Stepper";
import { getGuild } from "@/stores/guild";
import { addedBoostRate, purchaseLines, renewalRows } from "@/views/billing/invoiceItems";
import { CheckoutItem, CheckoutTotal, OrderSummary, SubscriptionDetails } from "@/views/billing/OrderSummary";
import { NeedsSource, PaymentMethodSelect, payButtonText } from "@/views/billing/PaymentMethodSelect";
import { RecurringTerms } from "@/views/billing/RecurringTerms";
import { BoostGemIcon, NitroWheelIcon } from "@/icons";
import { nitroPlanTier } from "@/views/billing/planNames";
import { BoostActivated } from "./BoostActivated";
import { BoostPriceChanged, boostRecurringAmount, loadBoostBilling, prepareBoostCheckout, type BoostBillingContext, type BoostCheckout } from "./checkoutData";
import { boostSlotCanceled } from "./manageData";
import { BoostGuildIcon } from "./ServerPicker";
import { planChoice, BoostNitroUpsell, BoostPlanSelect } from "./PlanSelect";
import { boostPlanNameKey, ownedBoostSubscription } from "./policy";
import { refreshBoostSlots } from "./slots";
import { BoostPurchaseTransaction, BoostSlotSettlement } from "./settlement";
import { availableBoostSlots } from "./model";

function useBoostDelivery(): "none" | "legacy" | "statutory" {
  const country = useCountryCode();
  const statutoryRefund = useExperimentBucket("2026-12-eea-uk-immediate-delivery-checkbox") === 1;
  return requiresImmediateDelivery(country, statutoryRefund) ? statutoryRefund ? "statutory" : "legacy" : "none";
}
export function BoostLegal({ checkout, accepted, onChange, busy }: { checkout: BoostCheckout; accepted: boolean; onChange: (value: boolean) => void; busy: boolean }) {
  const policy = useBoostDelivery();
  const delivery = policy !== "none";
  const statutoryRefund = policy === "statutory";
  return <div className="boostLegal">
    <RecurringTerms button={boostButton(checkout)} totalDue={billingMoney(checkout.invoice.total, checkout.invoice.currency)}
      renewalPrice={billingMoney(boostRecurringAmount(checkout), checkout.renewal.currency)} plan={checkout.plan} startDate={new Date(checkout.invoice.subscription_period_end)}
      sourceType={checkout.paymentSources.find((source) => source.id === checkout.paymentSourceId)?.type}
      delivery={delivery ? { accepted, disabled: busy, statutoryRefund, onChange } : undefined} />
  </div>;
}
const boostButton = (checkout: BoostCheckout) => payButtonText(t("eUEeCt"), checkout.invoice.checkout_context?.payment_sources, checkout.paymentSourceId);
const boostCurrencies = (checkout: BoostCheckout) => planCurrencies(checkout.invoice.checkout_context?.allowed_currencies, checkout.plan, checkout.paymentSourceId);

function BoostVerification({ account, onClose }: { account: string; onClose: () => void }) {
  const user = useCurrentUser();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  return <Modal title={t("UZLrY1")} onClose={() => { if (!busy) onClose(); }} dismissable={!busy} footer={<>
    <Button variant={user?.email ? "secondary" : "brand"} disabled={busy} onClick={() => { onClose(); openSettings("account"); }}>{t(user?.email ? "Vm8akB" : "ydw5nX")}</Button>
    {user?.email && <Button submitting={busy} onClick={async () => {
      setBusy(true); setError("");
      try { await resendVerificationEmail(account); setSent(true); } catch (error) { setError(billingError(error)); } finally { setBusy(false); }
    }}>{t("lm1UKt")}</Button>}
  </>}>
    <p>{t("0LgOKH")}</p>{sent && <p role="status">{t("LykQYk")}</p>}{error && <p role="alert">{error}</p>}
  </Modal>;
}

interface BoostSettlement {
  guildId: string; account: string; checkout: BoostCheckout | undefined; accepted: boolean;
  onComplete: () => Promise<void>; onPending: () => void; onReview: () => void; onPriceChanged: (checkout: BoostCheckout) => void;
}
function useBoostSettlement({ guildId, account, checkout, accepted, onComplete, onPending, onReview, onPriceChanged }: BoostSettlement) {
  const [slots] = useState(() => new BoostSlotSettlement(guildId, account));
  const transaction = useRef<BoostPurchaseTransaction | undefined>(undefined);
  const finish = async (ids: string[]) => { onPending(); await slots.finish(undefined, undefined, ids); await onComplete(); };
  const verify = async () => {
    if (transaction.current) {
      await transaction.current.verify();
      if (transaction.current.state === "complete") await onComplete();
    } else { await slots.finish(undefined, undefined); await onComplete(); }
  };
  const submit = async () => {
    if (!checkout) return;
    const pending = new BoostPurchaseTransaction(checkout, (state) => { if (state === "pending") onPending(); else if (state === "review") onReview(); });
    transaction.current = pending;
    try { await pending.submit(accepted); if (pending.state === "complete") await onComplete(); }
    catch (error) { if (error instanceof BoostPriceChanged) onPriceChanged(error.checkout); throw error; }
  };
  return { finish, verify, submit };
}

export function BoostReview({ checkout, quantity, busy, accepted, onTerms, onSource, onCurrency, onAddCard }: {
  checkout: BoostCheckout; quantity: number; busy: boolean; accepted: boolean; onTerms: (value: boolean) => void;
  onSource: (id: string) => void; onCurrency: (currency: string) => void; onAddCard: () => void;
}) {
  const locked = checkout.active?.payment_source_id != null, guild = getGuild(checkout.guildId);
  const { amount, full } = addedBoostRate(checkout.invoice, checkout.plan, quantity);
  const rate = (value: number) => planRate(checkout.plan, billingMoney(value, checkout.invoice.currency));
  return <div className="checkoutReview">
    <CheckoutItem label={t("a3cAOg", { numGuildSubscriptions: quantity, planName: t(boostPlanNameKey(checkout.plan.id)) })} description={t("2zUa6I")}
      target={guild && tx("8imbq5", { guildName: guild.name, guildIcon: (_, key) => <span key={key} className="checkoutGuildIcon"><BoostGuildIcon guild={guild} size={16} /></span> })}
      graphic={<BoostGemIcon size="lg" color="var(--premium-perk-pink, #ff73fa)" aria-hidden />}
      price={full == null ? rate(amount) : <Tooltip text={t("YUNJJa")}><span className="checkoutNitroPrice" tabIndex={0}><NitroWheelIcon size="xs" aria-hidden />{rate(amount)}</span></Tooltip>}
      priceNote={full == null ? undefined : rate(full)} noteCrossed />
    <PaymentMethodSelect sources={checkout.paymentSources} contexts={checkout.invoice.checkout_context?.payment_sources} value={checkout.paymentSourceId}
      disabled={busy || locked} currency={{ value: checkout.invoice.currency, allowed: boostCurrencies(checkout), onChange: onCurrency }} onChange={onSource} onAdd={onAddCard} />
    {locked && <p>{t("UdSuwf")}</p>}
    {checkout.allocation.existingSlotIds.length > 0 && <p>{t("F8xlhr", { slotCount: checkout.allocation.existingSlotIds.length })}</p>}
    <p>{t("KPnDlu", { days: 7, slotCount: checkout.allocation.existingSlotIds.length + checkout.allocation.purchasedQuantity })}</p>
    <OrderSummary lines={purchaseLines(checkout.invoice, checkout.plans)} currency={checkout.invoice.currency} />
    <CheckoutTotal value={billingMoney(checkout.invoice.total, checkout.invoice.currency)} />
    <SubscriptionDetails rows={renewalRows(checkout.renewal, checkout.plans, checkout.invoice)} renewal={checkout.renewal} plan={checkout.plan}
      renews={new Date(checkout.invoice.subscription_period_end)} />
    <BoostLegal checkout={checkout} accepted={accepted} onChange={onTerms} busy={busy} />
  </div>;
}

type Step = "loading" | "slots" | "quantity" | "upsell" | "review" | "pending" | "done";

function usePurchaseBilling({ guildId, account, required, verified, onReady, onError }: {
  guildId: string; account: string; required: number; verified: boolean; onReady(billing: BoostBillingContext): void; onError(error: unknown): void;
}) {
  const [billing, setBilling] = useState<BoostBillingContext>();
  const [attempt, setAttempt] = useState(0);
  const ready = useEffectEvent(onReady), failed = useEffectEvent(onError);
  useEffect(() => {
    if (!verified) return;
    let active = true;
    loadBoostBilling(guildId, account).then((value) => { if (active) { setBilling(value); ready(value); } }, (error) => { if (active) failed(error); });
    return () => { active = false; };
  }, [guildId, account, required, attempt, verified]);
  return { billing, retry: () => setAttempt((n) => n + 1) };
}

function UnusedBoosts({ billing, account, required, count, busy, onCount }: {
  billing: BoostBillingContext; account: string; required: number; count: number; busy: boolean; onCount(count: number): void;
}) {
  const free = availableBoostSlots(billing.slots);
  const active = ownedBoostSubscription(billing.subscriptions, account);
  const canceled = active ? free.slice(0, count).filter((slot) => boostSlotCanceled(slot, active)).length : 0;
  return <>
    <p>{t("yTlZV0")}</p><p>{t("KPnDlu", { days: 7, slotCount: count })}</p>
    <div className="boostQuantity"><Stepper aria-label={t("Vl8TC+")} value={count} min={required} max={free.length} disabled={busy} onChange={onCount} />
      <span>{t("Vl8TC+")}</span></div>
    {canceled > 0 && active && <p>{t("SFpsCH", { canceledCount: canceled, date: new Date(active.current_period_end) })}</p>}
  </>;
}

interface PurchaseProps {
  guildId: string; account: string; required: number; onClose: () => void;
  onComplete: () => Promise<void>; quiet?: boolean;
}
export function BoostPurchase({ guildId, account, required, onClose, onComplete, quiet = false }: PurchaseProps) {
  const user = useCurrentUser();
  const delivery = useBoostDelivery() !== "none";
  const [step, setStep] = useState<Step>("loading");
  const [selected, setSelected] = useState(required);
  const [quantity, setQuantity] = useState(1);
  const [checkout, setCheckout] = useState<BoostCheckout>();
  const [addingSource, setAddingSource] = useState(false);
  const [accepted, setAccepted] = useState(!delivery);
  const [busy, setBusy] = useState(false);
  const [error, setError, errorContent] = useBillingError(undefined, onClose, !!checkout && boostCurrencies(checkout).length > 1);
  const running = useRef(false);
  const complete = async () => { void refreshBoostSlots(); if (quiet) await onComplete(); else setStep("done"); };
  const { finish, verify, submit } = useBoostSettlement({ guildId, account, checkout, accepted, onComplete: complete,
    onPending: () => setStep("pending"), onReview: () => { setStep("review"); setAccepted(!delivery); },
    onPriceChanged: (fresh) => { setCheckout(fresh); setAccepted(!delivery); setStep("review"); } });
  useEffect(() => { setAccepted(!delivery); }, [delivery]);
  useEffect(() => { if (user?.id !== account) onClose(); }, [user?.id, account, onClose]);
  const { billing, retry } = usePurchaseBilling({ guildId, account, required, verified: !!user?.verified, onError: setError, onReady: ({ slots, subscriptions }) => {
    const free = availableBoostSlots(slots).length;
    const gateway = ownedBoostSubscription(subscriptions, account)?.payment_gateway;
    if (free < required && gateway && externalSubscription(gateway)) { onClose(); showExternalBoosts(gateway); return; }
    setQuantity(Math.min(30, Math.max(1, required - free)));
    setStep(free >= required ? "slots" : "quantity");
  } });
  const run = async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setError("");
    try { await action(); } catch (error) { setAccepted(!delivery); setError(error); }
    finally { running.current = false; setBusy(false); }
  };
  const review = async (sourceId?: string, currency?: string) => {
    setAccepted(!delivery);
    setCheckout(await prepareBoostCheckout(guildId, account, required, quantity, sourceId, currency));
    setAddingSource(false); setStep("review");
  };
  const close = () => { if (!busy) onClose(); };
  if (!user?.verified) return <BoostVerification account={account} onClose={onClose} />;
  const free = billing ? availableBoostSlots(billing.slots) : [];
  if (step === "done") return <BoostActivated guild={getGuild(guildId)} onClose={() => void onComplete().catch(onClose)}
    count={checkout ? checkout.allocation.existingSlotIds.length + checkout.allocation.purchasedQuantity : selected} />;
  const choice = billing && step !== "slots" ? planChoice(billing, account, user.premium_type) : undefined;
  if (step === "upsell" && billing && choice) return <BoostNitroUpsell billing={billing} choice={choice} busy={busy} onClose={close}
    onBack={() => { setError(""); setStep("quantity"); }} onSkip={() => void run(() => review())} error={errorContent} />;
  const full = choice?.active && nitroPlanTier(choice.active.items) === 2;
  return <Modal title={step === "slots" ? t("7KP/fI") : step === "pending" ? t("TfxqUO") : t("hjvcLO")} onClose={close} dismissable={!busy} className="boostCheckout"
    footer={addingSource ? undefined : <>
      {step === "review" ? <Button variant="secondary" disabled={busy} onClick={() => { setError(""); setStep("quantity"); }}>{t("13/7kX")}</Button> :
        <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>}
      {step === "slots" && <Button submitting={busy} onClick={() => void run(() => finish(free.slice(0, selected).map((slot) => slot.id)))}>{t("ZU5x5w", { slotCount: selected })}</Button>}
      {step === "quantity" && <Button submitting={busy} disabled={!choice} onClick={() => { if (full) void run(() => review()); else setStep("upsell"); }}>{t("3PatSz")}</Button>}
      {step === "review" && <NeedsSource missing={!checkout?.paymentSourceId}>
        <Button variant="success" submitting={busy} disabled={!accepted || !checkout?.paymentSourceId} onClick={() => void run(submit)}>{checkout ? boostButton(checkout) : t("eUEeCt")}</Button></NeedsSource>}
      {step === "pending" && <Button submitting={busy} onClick={() => void run(verify)}>{t("w3ND8L")}</Button>}
    </>}>
    {step === "loading" && !error && <Spinner aria-label={t("pfChQr")} />}
    {step === "slots" && billing && <UnusedBoosts billing={billing} account={account} required={required} count={selected} busy={busy} onCount={setSelected} />}
    {step === "quantity" && billing && (choice ? <BoostPlanSelect billing={billing} choice={choice} quantity={quantity} onQuantity={setQuantity} disabled={busy} onClose={close} /> :
      <p role="alert">{t("teWe5G")}</p>)}
    {step === "review" && checkout && (addingSource ? <AddPaymentSource checkout={checkout} busy={busy} onBusyChange={setBusy}
      onSaved={async (source) => { await review(source.id); }} onCancel={() => setAddingSource(false)} /> :
      <BoostReview checkout={checkout} quantity={quantity} busy={busy} accepted={accepted} onTerms={setAccepted}
        onSource={(id) => void run(() => review(id))} onCurrency={(currency) => void run(() => review(checkout.paymentSourceId ?? undefined, currency))} onAddCard={() => { setAccepted(!delivery); setAddingSource(true); }} />)}
    {step === "pending" && <p role="status">{t("TfxqUO")}</p>}
    {error && <div role="alert" className="boostError">{errorContent}{step === "loading" && <Button variant="secondary" onClick={() => { setError(""); retry(); }}>{t("w3ND8L")}</Button>}</div>}
  </Modal>;
}
