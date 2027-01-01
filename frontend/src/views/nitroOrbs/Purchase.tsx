import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Modal, Spinner } from "@/components/common";
import { NitroWheelIcon } from "@/icons";
import { t, tx } from "@/i18n";
import type { TrialOffer } from "@/platform/native";
import { useCountryCode, useCurrentUser } from "@/stores/user";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { resendVerificationEmail } from "@/stores/actions/account";
import { billingMoney, nitroReserved, planCurrencies, planRate, requiresImmediateDelivery } from "@/views/billing/data";
import { billingPeriodEnd } from "@/views/billing/interval";
import { RecurringTerms, type ReducedTerms } from "@/views/billing/RecurringTerms";
import { roleTrialPeriod } from "@/views/roleSubscriptions/data";
import { useBillingError } from "@/views/billing/BillingNotice";
import { AddPaymentSource } from "@/views/billing/AddPaymentSource";
import { BillingWarning } from "@/views/billing/BillingWarning";
import { BrowserCheckout } from "@/views/billing/BrowserCheckout";
import { CheckoutItem, CheckoutNotice, CheckoutTotal, OrderSummary, SubscriptionDetails } from "@/views/billing/OrderSummary";
import { NeedsSource, PaymentMethodSelect, payButtonText } from "@/views/billing/PaymentMethodSelect";
import { openSettings } from "@/views/settings/store";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { showExternalNitro } from "@/views/billing/externalSubscription";
import { basicSKU, creditCovers, ExternalSubscriptionError, isNitroSKU, loadNitroBilling, nitroSKU, NitroPriceChanged, NitroPurchaseTransaction, pendingNitroPurchase, prepareNitroCheckout, tierNames, type NitroBilling, type NitroCheckout, type NitroSKU } from "./checkout";
import { planMonths } from "@/views/nitroSubscription/planMonths";
import { discountPeriod, planChangeLines, purchaseLines, renewalDiscount, renewalRows, taxLine } from "@/views/billing/invoiceItems";
import { nitroPlanNames, nitroPlanTier } from "@/views/billing/planNames";
import { isSquadPlan, planName, SubscriptionStatus } from "@/views/nitroSubscription/model";
import { LossList } from "@/views/nitroSubscription/LossList";
import { trialPrice, useNitroOffer, yearlyDiscounts, type NitroOffer } from "@/views/nitroSubscription/offers";
import { currentPlan, NitroPlanSelect, NitroTierSelect, PlanRadio, purchaseLabel, selectablePlan, classicYearly } from "./PlanSelect";
import { isUpgrade, NitroReceipt, type NitroReceiptGuild } from "./NitroReceipt";

function purchaseButton(checkout: NitroCheckout, change: ChangeKind): string {
  const { active, plan, invoice, paymentSourceId } = checkout;
  const text = active ? t(change === "resume" ? "zpi5pg" : change === "upgrade" ? "IJI7yk" : "VPuTc5") : purchaseLabel(plan, false);
  if (creditCovers(checkout)) {
    return `${text}: ${t("LzobT9", { planName: t(tierNames[isNitroSKU(plan.sku_id) ? plan.sku_id : nitroSKU]) })}, ${t("ess/xl", { count: planMonths(plan.id) ?? 1 })}`;
  }
  return payButtonText(text, invoice.checkout_context?.payment_sources, paymentSourceId);
}
const nitroCurrencies = ({ invoice, plan, paymentSourceId }: NitroCheckout) => planCurrencies(invoice.checkout_context?.allowed_currencies, plan, paymentSourceId);

function nitroTerms({ renewal, plan, trial }: NitroCheckout, discount: NitroOffer["discount"]): { renewalPrice: string; reduced?: ReducedTerms } {
  const money = (amount: number) => billingMoney(amount, renewal.currency), offer = trial?.subscription_trial;
  if (offer) return { renewalPrice: money(renewal.subtotal), reduced: offer.interval_count > 1 ? { price: money(0), period: roleTrialPeriod(offer, false), until: billingPeriodEnd(offer) } : undefined };
  const item = renewal.invoice_items?.find((row) => row.subscription_plan_id === plan.id), saved = discount && renewalDiscount(item, discount);
  if (!item || !discount || !saved) return { renewalPrice: money(renewal.subtotal) };
  const full = money(renewal.subtotal - item.amount + (item.subscription_plan_price ?? plan.price) * item.quantity);
  return { renewalPrice: full, reduced: saved.ends && { price: money(renewal.subtotal), period: roleTrialPeriod(discountPeriod(discount), false), until: saved.ends } };
}

function NitroLegal({ checkout, button, discount, accepted, onChange, busy }: {
  checkout: NitroCheckout; button: string; discount: NitroOffer["discount"]; accepted: boolean; onChange(value: boolean): void; busy: boolean;
}) {
  const country = useCountryCode();
  const statutory = useExperimentBucket("2026-12-eea-uk-immediate-delivery-checkbox") === 1;
  const delivery = requiresImmediateDelivery(country, statutory);
  return <div className="nitroOrbsLegal">
    <RecurringTerms {...nitroTerms(checkout, discount)} button={button} totalDue={billingMoney(checkout.invoice.total, checkout.invoice.currency)}
      plan={checkout.plan} startDate={new Date(checkout.invoice.subscription_period_end)} trial={!!checkout.trial}
      sourceType={checkout.sources.find((source) => source.id === checkout.paymentSourceId)?.type}
      delivery={delivery ? { accepted, disabled: busy, statutoryRefund: statutory, onChange } : undefined} />
  </div>;
}
function planPrice({ invoice, plan, trial }: NitroCheckout, discount: NitroOffer["discount"]) {
  const item = invoice.invoice_items?.find((row) => row.subscription_plan_id === plan.id);
  const money = (amount: number) => billingMoney(amount, invoice.currency);
  const amount = item?.subscription_plan_price ?? plan.price, regular = money(amount), rate = planRate(plan, regular);
  if (trial) return { price: t("hXcaLT", { price: trialPrice() }), priceNote: t(plan.interval === 2 ? "ECT4A5" : "v9QeON", { price: regular }) };
  const off = item?.discounts?.find((entry) => entry.discount_id != null && entry.discount_id === discount?.discount_id)?.amount;
  if (!discount || !off) return { price: rate };
  return { price: t("hXcaLT", { price: money(amount - off) }), oldPrice: regular, priceNote: yearlyDiscounts.has(discount.discount_id) ? t("VZ8Tvh", { regularPrice: regular }) :
    tx("JsSin7", { priceRate: rate, intervalCount: discount.discount.user_usage_limit_interval_count }) };
}
function savingNotice({ invoice, trial }: NitroCheckout, discount: NitroOffer["discount"]) {
  const $b = (children: ReactNode, key: string) => <b key={key}>{children}</b>;
  if (trial?.subscription_trial) {
    const { interval, interval_count: count } = trial.subscription_trial;
    return tx("IAsfR5", { daysCount: interval === 3 ? count : count * (interval === 2 ? 365 : 30), $b });
  }
  if (!discount || !invoice.invoice_items?.some((item) => item.discounts?.some((entry) => entry.discount_id === discount.discount_id))) return;
  const { amount, user_usage_limit_interval: unit, user_usage_limit_interval_count: intervalCount } = discount.discount;
  return unit === 1 ? tx("wCkwJf", { percentOff: Number(amount), intervalCount, $b }) : unit === 2 ? tx("tUzT/U", { percentOff: Number(amount), $b }) : undefined;
}
type ChangeKind = "new" | "resume" | "upgrade" | "later";
function changeKind(checkout: NitroCheckout): ChangeKind {
  const { active, plan } = checkout;
  if (!active) return "new";
  if (active.status === SubscriptionStatus.PAUSED && currentPlan(checkout) === plan.id) return "resume";
  return isUpgrade(checkout) ? "upgrade" : "later";
}
function changeNote({ invoice, renewal, plans }: NitroCheckout, change: ChangeKind): ReactNode {
  if (change === "resume") return t("spIYou");
  if (change === "later") return tx("+y0Tjy", { renewalDate: new Date(renewal.subscription_period_start) });
  if (change !== "upgrade") return;
  const [now, next] = [invoice, renewal].map((row) => plans.find((plan) => plan.id === row.invoice_items?.[0]?.subscription_plan_id));
  const sameDate = Date.parse(invoice.subscription_period_end) === Date.parse(renewal.subscription_period_start);
  if (sameDate || now?.interval !== next?.interval || now?.interval_count !== next?.interval_count) return;
  return tx("JWWD4E", { renewalDate: new Date(invoice.subscription_period_end) });
}
function reviewLines({ active, invoice, renewal, plan, plans, trial }: NitroCheckout, change: ChangeKind) {
  if (trial) return purchaseLines(invoice, plans, trial.subscription_trial ?? undefined);
  if (change === "later") return purchaseLines(renewal, plans);
  return active && change === "upgrade" ? [...planChangeLines(invoice, plan), taxLine(invoice)] : purchaseLines(invoice, plans);
}
interface ReviewProps {
  checkout: NitroCheckout; change: ChangeKind; button: string; offer: NitroOffer; busy: boolean; accepted: boolean;
  choice?: { plans: NitroBilling["plans"]; sku: NitroSKU; onPlan(id: string): void };
  onTerms(value: boolean): void; onSource(id: string): void; onCurrency(currency: string): void; onAdd(): void;
}
function NitroReview({ checkout, change, button, offer, busy, accepted, choice, onTerms, onSource, onCurrency, onAdd }: ReviewProps) {
  const { active, invoice, plan, trial } = checkout, saving = savingNotice(checkout, offer.discount);
  const later = change === "later", total = later ? checkout.renewal : invoice, note = changeNote(checkout, change);
  return <>
    {choice ? <PlanRadio billing={checkout} plans={choice.plans} sku={choice.sku} value={plan.id} offer={offer} disabled={busy} note={note} onChange={choice.onPlan} /> :
      <CheckoutItem label={isSquadPlan(plan.id) || nitroPlanNames[plan.id] ? planName(plan.id) : plan.name} description={t("2zUa6I")} graphic={<NitroWheelIcon data-nitro={plan.sku_id === nitroSKU || undefined} size="lg" aria-hidden />} {...planPrice(checkout, offer.discount)} note={note} />}
    {saving && <CheckoutNotice>{saving}</CheckoutNotice>}
    {checkout.credit && <CheckoutNotice>{tx("2wPRSF", { months: checkout.credit, $b: (children, key) => <b key={key}>{children}</b> })}</CheckoutNotice>}
    <PaymentMethodSelect optional={!!checkout.credit} label={active ? t("mmDvV+") : undefined} sources={checkout.sources} contexts={invoice.checkout_context?.payment_sources} value={checkout.paymentSourceId}
      disabled={busy || !!active?.payment_source_id} trial={!!trial} currency={saving && !trial ? undefined : { value: invoice.currency, allowed: nitroCurrencies(checkout), onChange: onCurrency }} onChange={onSource} onAdd={onAdd} />
    {active?.payment_source_id && <p>{t("UdSuwf")}</p>}
    <OrderSummary lines={reviewLines(checkout, change)} currency={invoice.currency} label={change === "resume" ? t("2eh+Co") : undefined} />
    <SubscriptionDetails rows={renewalRows(checkout.renewal, checkout.plans, invoice, offer.discount)} renewal={checkout.renewal} plan={plan} defaultOpen={later}
      renews={new Date(later ? checkout.renewal.subscription_period_start : invoice.subscription_period_end)} />
    <CheckoutTotal label={later ? t("11g67A") : undefined} value={billingMoney(total.total, total.currency)} />
    <NitroLegal checkout={checkout} button={button} discount={offer.discount} accepted={accepted} onChange={onTerms} busy={busy} />
  </>;
}
function useNitroConsent() {
  const country = useCountryCode();
  const statutory = useExperimentBucket("2026-12-eea-uk-immediate-delivery-checkbox") === 1;
  const delivery = requiresImmediateDelivery(country, statutory);
  const [accepted, setAccepted] = useState(!delivery);
  useEffect(() => { setAccepted(!delivery); }, [delivery]);
  return { delivery, accepted, setAccepted };
}
function NitroVerification({ busy, sent, error, onClose, onSend }: { busy: boolean; sent: boolean; error: string; onClose(): void; onSend(): void }) {
  const user = useCurrentUser();
  const claimed = !!user?.email;
  return <Modal title={t(claimed ? "UZLrY1" : "Nn0Px8")} onClose={onClose} dismissable={!busy} footer={<>
    <Button variant={claimed ? "secondary" : "brand"} disabled={busy} onClick={() => { onClose(); openSettings("account"); }}>{t(claimed ? "Vm8akB" : "ydw5nX")}</Button>
    {claimed && <Button submitting={busy} onClick={onSend}>{t("lm1UKt")}</Button>}
  </>}><p>{t(claimed ? "0LgOKH" : "7btfmI")}</p>{sent && <p role="status">{t("LykQYk")}</p>}{error && <p role="alert">{error}</p>}</Modal>;
}
function NitroPendingPurchase({ transaction, failure, onClose, onReview, onComplete }: { transaction: NitroPurchaseTransaction; failure: ReactNode; onClose(): void; onReview(problem: unknown): void; onComplete(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError, errorContent] = useBillingError(undefined, onClose);
  const running = useRef(false);
  const verify = async () => {
    if (running.current) return;
    running.current = true; setBusy(true); setError("");
    let problem: unknown = "";
    try { await transaction.verify(); if (transaction.state === "complete") onComplete(); }
    catch (error) { problem = error; setError(error); }
    finally { running.current = false; setBusy(false); if (transaction.state === "review") onReview(problem); }
  };
  return <Modal title={t("TfxqUO")} onClose={onClose} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button submitting={busy} onClick={() => void verify()}>{t("w3ND8L")}</Button>
  </>}><p role="status">{t("TfxqUO")}</p>{(error || failure) && <div role="alert" className="nitroOrbsError">{error ? errorContent : failure}</div>}</Modal>;
}
function DowngradeWarning({ tier, onContinue, onClose }: { tier: 1 | 2; onContinue(): void; onClose(): void }) {
  return <Modal title={t("7VcWW0")} subtitle={tx("Qk34Ik", { subscriptionName: t(tier === 1 ? "FSOz78" : "lG6a5x") })} onClose={onClose} footer={<>
    <Button variant="secondary" onClick={onClose}>{t("rzVN6j")}</Button><Button onClick={onContinue}>{t("3PatSz")}</Button>
  </>}><LossList tier={tier === 1 ? "classic" : "nitro"} downgrade onClose={onClose} /></Modal>;
}

interface PurchaseProps { onClose(): void; sku?: NitroSKU; planId?: string; guild?: NitroReceiptGuild; chooseTier?: boolean }
function useNitroBilling(ready: boolean, sku: NitroSKU, planId: string | undefined, offer: NitroOffer, onError: (error: unknown) => void) {
  const [billing, setBilling] = useState<NitroBilling>();
  const [plan, setPlan] = useState(planId ?? "");
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ offer, onError });
  latest.current = { offer, onError };
  useEffect(() => {
    if (!ready) return;
    let mounted = true;
    loadNitroBilling().then((context) => {
      if (!mounted) return;
      if (planId && !context.plans.some((row) => row.id === planId)) latest.current.onError(new Error(t("N65ZrW")));
      else setBilling(context);
    }, (error: unknown) => { if (mounted) latest.current.onError(error); });
    return () => { mounted = false; };
  }, [ready, attempt, planId]);
  const plans = useMemo(() => billing?.plans.filter((row) => row.sku_id === sku && (row.id === planId || !isSquadPlan(row.id) && row.id !== classicYearly)) ?? [], [billing, sku, planId]);
  useEffect(() => {
    if (billing) setPlan((selected) => plans.some((row) => row.id === selected) ? selected : selectablePlan(billing, plans, latest.current.offer));
  }, [billing, plans]);
  return { billing, setBilling, plans, plan, setPlan, retry: () => setAttempt((count) => count + 1) };
}

function CheckoutTitle({ sku, squad, offer: { discount }, trial }: { sku: NitroSKU; squad: boolean; offer: NitroOffer; trial?: TrialOffer }) {
  const badge = discount ? t(yearlyDiscounts.has(discount.discount_id) ? "mYNXed" : "iiLbvu", { percent: Number(discount.discount.amount) }) :
    trial && t(trial.referrer_id ? "gtNqJQ" : "IBYG5U");
  return <span className="checkoutTitle">{t(squad ? "aFBQ3d" : tierNames[sku])}{badge && <span>{badge}</span>}</span>;
}

function usePurchaseOwner(onClose: () => void) {
  const user = useCurrentUser(), session = useLurkingStore(), hidden = useStreamerMode(hidePersonalInformation);
  const [owner] = useState({ account: user?.id, generation: session.generation,
    credits: (user?.premium_state as { premium_source?: number } | undefined)?.premium_source === 2 });
  const lost = !owner.account || hidden || user?.id !== owner.account || session.generation !== owner.generation;
  useEffect(() => { if (lost || !session.connected) onClose(); }, [lost, session.connected, onClose]);
  return { ...owner, lost, verified: !!user?.verified };
}

function usePurchaseRun(onFailure: (error: unknown) => void, setError: (error: unknown) => void) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false), active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const run = async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setError("");
    try { await action(); }
    catch (error) { if (active.current) { onFailure(error); setError(error); } }
    finally { running.current = false; if (active.current) setBusy(false); }
  };
  return { busy, setBusy, run, active };
}

function useDirectReview(ready: boolean, key: string, review: () => void) {
  const reviewed = useRef("");
  const run = useEffectEvent(review);
  useEffect(() => {
    if (!ready || reviewed.current === key) return;
    reviewed.current = key;
    run();
  }, [ready, key]);
  return () => { reviewed.current = ""; };
}

const showError = (node: HTMLElement | null) => node?.scrollIntoView({ block: "nearest" });

function PurchaseProblem({ children, onRetry, onBrowser }: { children: ReactNode; onRetry?(): void; onBrowser?(): void }) {
  return <div role="alert" className="nitroOrbsError" ref={showError}>{children}
    {onBrowser && <Button variant="secondary" size="small" onClick={onBrowser}>Subscribe in your browser</Button>}
    {onRetry && <Button variant="secondary" onClick={onRetry}>{t("w3ND8L")}</Button>}
  </div>;
}

type Stage = "tier" | "plan" | "browser" | "add";
function useStages(first: Stage, setError: (error: unknown) => void) {
  const [stage, setStage] = useState(first);
  const [payHere, setPayHere] = useState<Stage>("add");
  const [browserLoad] = useState(() => crypto.randomUUID());
  return {
    stage, setStage, browserLoad,
    payInBrowser(returnTo: Stage) { setPayHere(returnTo); setError(""); setStage("browser"); },
    leaveBrowser(problem?: unknown) { setStage(payHere); if (problem) setError(problem); },
  };
}

export function NitroPurchase({ onClose, sku: initialSKU = nitroSKU, planId, guild, chooseTier = false }: PurchaseProps) {
  const { account, credits, lost, verified } = usePurchaseOwner(onClose);
  const offers = useNitroOffer();
  const [sku, setSKU] = useState(initialSKU);
  const [bought, setBought] = useState<NitroCheckout>();
  const [downgrading, setDowngrading] = useState(false);
  const { delivery, accepted, setAccepted } = useNitroConsent();
  const [checkout, setCheckout] = useState<NitroCheckout>();
  const [error, setError, errorContent] = useBillingError(undefined, onClose, !!checkout && nitroCurrencies(checkout).length > 1);
  const [sent, setSent] = useState(false);
  const { stage, setStage, browserLoad, payInBrowser, leaveBrowser } = useStages(chooseTier ? "tier" : "plan", setError);
  const [pending, setPending] = useState(() => account ? pendingNitroPurchase(account) : undefined);
  const { billing, setBilling, plans, plan, setPlan, retry } = useNitroBilling(verified && !pending, sku, planId, offers, (error) => {
    if (error instanceof ExternalSubscriptionError) { onClose(); showExternalNitro(error.gateway); }
    else setError(error);
  });
  const { busy, setBusy, run, active } = usePurchaseRun((error) => {
    if (error instanceof NitroPriceChanged) { setCheckout(error.checkout); setPending(undefined); }
    setAccepted(!delivery);
  }, setError);
  const trial = !billing?.active && offers.trial?.subscription_trial.sku_id === sku ? offers.trial : undefined;
  const offer: NitroOffer = !billing?.active && sku === nitroSKU && offers.discount ? { discount: offers.discount } : {};
  const review = async (sourceId?: string, next = plan, currency?: string) => {
    const quote = await prepareNitroCheckout(next, sourceId, sku, trial, currency);
    if (!active.current) return;
    setCheckout(quote); setBilling(quote); setStage("plan"); setAccepted(!delivery);
  };
  const selected = plans.find((row) => row.id === plan);
  const oneStep = !trial && !isSquadPlan(plan) && !!billing?.sources.some((source) => !source.invalid);
  const direct = oneStep || !!planId;
  const forgetReview = useDirectReview(direct && stage === "plan" && !!selected && !checkout && !busy && !error, sku, () => void run(() => review()));
  const reset = () => { setCheckout(undefined); setAccepted(!delivery); setError(""); };
  const changePlan = (id: string) => {
    setPlan(id);
    void run(async () => {
      try { await review(checkout?.paymentSourceId ?? undefined, id, checkout?.currency); } catch (error) { if (active.current) setCheckout(undefined); throw error; }
    });
  };
  const close = () => { if (!busy) onClose(); };
  const submit = async () => {
    if (!checkout) return;
    const transaction = new NitroPurchaseTransaction(checkout);
    try {
      await transaction.submit(accepted);
      if (transaction.state === "complete") setBought(checkout);
    } finally { if (active.current && transaction.state === "pending") setPending(transaction); }
  };
  if (!account || lost) return null;
  if (bought) return <NitroReceipt checkout={bought} guild={guild} credits={credits} onClose={onClose} />;
  if (!verified) return <NitroVerification busy={busy} sent={sent} error={error} onClose={close} onSend={() => void run(async () => { await resendVerificationEmail(account); if (active.current) setSent(true); })} />;
  const tier = billing?.active && nitroPlanTier(billing.active.items);
  if (stage !== "tier" && sku === basicSKU && !downgrading && (tier === 1 || tier === 2)) return <DowngradeWarning tier={tier} onClose={onClose} onContinue={() => setDowngrading(true)} />;
  if (pending) return <NitroPendingPurchase transaction={pending} failure={error && errorContent} onClose={onClose} onComplete={() => setBought(pending.checkout)}
    onReview={(problem) => { setPending(undefined); setAccepted(!delivery); setError(problem); }} />;
  const payable = !!checkout && (!!checkout.paymentSourceId || creditCovers(checkout));
  const change = checkout && changeKind(checkout), button = checkout && change ? purchaseButton(checkout, change) : "";
  const back = !checkout ? undefined : chooseTier && direct ? () => { reset(); forgetReview(); setStage("tier"); } : direct ? undefined : reset;
  const addSource = () => { if (billing?.active || trial) setStage("add"); else payInBrowser("add"); setAccepted(!delivery); };
  let content: ReactNode;
  if (!billing) content = !error && <Spinner aria-label={t("pfChQr")} />;
  else if (stage === "tier") content = <NitroTierSelect billing={billing} onSelect={(next) => { setSKU(next); setStage("plan"); }} />;
  else if (stage === "browser") content = <BrowserCheckout account={account} planId={plan} loadId={browserLoad} onDone={onClose} onPayHere={leaveBrowser} />;
  else if (stage === "add") content = <AddPaymentSource checkout={{ guildId: null, account }} busy={busy} onBusyChange={setBusy} onSaved={async (source) => { await review(source.id); }} onCancel={() => setStage("plan")} />;
  else if (checkout && change) content = <NitroReview checkout={checkout} change={change} button={button} offer={offer} busy={busy} accepted={accepted}
    choice={oneStep && change !== "resume" ? { plans, sku, onPlan: changePlan } : undefined} onTerms={setAccepted} onSource={(id) => void run(() => review(id))}
    onCurrency={(currency) => void run(() => review(checkout.paymentSourceId ?? undefined, plan, currency))} onAdd={addSource} />;
  else if (direct && !!selected && !error) content = <Spinner aria-label={t("pfChQr")} />;
  else content = <NitroPlanSelect billing={billing} plans={plans} sku={sku} value={plan} offer={offer} trial={trial} disabled={busy} onChange={(id) => { setPlan(id); reset(); }} />;
  return <Modal title={stage === "tier" ? t("r+SebU") : <CheckoutTitle sku={sku} squad={isSquadPlan(plan)} offer={offer} trial={trial} />} onClose={close} dismissable={!busy} className="nitroOrbsCheckout" footer={stage !== "plan" ? undefined : <>
    <Button variant="secondary" disabled={busy} onClick={back ?? close}>{t(back ? "13/7kX" : "ETE/oC")}</Button>
    {checkout ? <NeedsSource missing={!payable}><Button submitting={busy} disabled={!accepted || !payable} onClick={() => void run(submit)}>{button}</Button></NeedsSource> :
      <Button submitting={busy} disabled={!selected} onClick={() => void run(() => review())}>{selected ? trial ? t("cRCCJ3") : purchaseLabel(selected, !!tier) : t("3PatSz")}</Button>}
  </>}>
    {(stage === "plan" || stage === "add") && <BillingWarning />}
    {content}
    {error && <PurchaseProblem onRetry={billing ? undefined : () => { setError(""); retry(); }}
      onBrowser={checkout && stage === "plan" && !checkout.active && !checkout.trial && !nitroReserved() ? () => payInBrowser("plan") : undefined}>{errorContent}</PurchaseProblem>}
  </Modal>;
}
