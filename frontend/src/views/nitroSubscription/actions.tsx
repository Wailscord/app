import { useEffect, useState, type ReactNode } from "react";
import { Button, Modal, Select, Text, Tooltip } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { billingMoney, planRate, purchaseToken, type PaymentSource } from "@/views/billing/data";
import { PaymentSourceSummary } from "@/views/billing/PaymentSourceSummary";
import { nitroPlanTier } from "@/views/billing/planNames";
import { authenticatePayment, prepareSavedPayment } from "@/views/billing/provider";
import { openNitroPlan, openNitroPlanSwitch, openNitroPurchase } from "@/views/nitroOrbs";
import { basicSKU, nitroSKU } from "@/views/nitroOrbs/checkout";
import { InlineNotice } from "@/views/settings/ui";
import { CancelFlow, Celebration, celebrationArt, useAction, type CancelStep } from "./CancelFlow";
import { directResubscribe, keepNitroPlan, pricedPlan, resubscribeNitro, resumeNitro, type NitroMembership, type OpenInvoice } from "./data";
import { availablePauses, isSquadPlan, pausedForCredit, PauseReason, pendingPlanChange, planItem, planName, SubscriptionStatus } from "./model";

type Dialog = { kind: "cancel"; step: CancelStep } | { kind: "resubscribe" } | { kind: "keepPlan" } | { kind: "pay"; invoice: OpenInvoice };
interface DialogProps { session: PrivatePanelSession; membership: NitroMembership; close(changed: boolean): void }

interface Gift { sku_id: string; subscription_plan?: { id: string } | null; parent_id?: string | null; consumed?: boolean }
const nitroApplication = "521842831262875670";
function useStoredGift(session: PrivatePanelSession, planId: string): boolean {
  const [stored, setStored] = useState(false);
  useEffect(() => {
    let active = true;
    session.request<Gift[]>("GET", `/users/@me/applications/${nitroApplication}/entitlements`, undefined, { exclude_consumed: ["true"] }).then((gifts) => {
      if (active) setStored(gifts.some((gift) => gift.subscription_plan?.id === planId && gift.parent_id != null && !gift.consumed));
    }, () => {});
    return () => { active = false; };
  }, [session, planId]);
  return stored;
}

function Resubscribe({ session, membership, close }: DialogProps) {
  const { busy, error, run } = useAction();
  const [done, setDone] = useState(false);
  const { renewal, renewalWithCredit, plan, subscription } = membership;
  const gift = useStoredGift(session, plan.id);
  const price = billingMoney(renewal.total, renewal.currency), date = new Date(renewalWithCredit.subscription_period_start);
  if (done) return <Celebration basic={nitroPlanTier(subscription.items) === 3} onClose={() => close(true)} />;
  const values = { price, date, regularPrice: price, discountedPrice: billingMoney(renewalWithCredit.total, renewalWithCredit.currency), billingPeriod: t(plan.interval === 2 ? "tfqrhj" : "FPybU7") };
  return <IllustratedModal className="nitroModalPink" graphic={proxied(celebrationArt)} title={t("fYEWlq")}
    subtitle={tx(gift ? renewalWithCredit.tax_inclusive ? "G8IxyE" : "kXtIIn" : "dbGGui", values)} onClose={() => close(false)} dismissable={!busy}
    footer={<Button fullWidth submitting={busy} onClick={() => void run(async () => { await resubscribeNitro(session, membership); setDone(true); })}>{t("cY+Oob")}</Button>}>
    <div className="nitroModalBody"><Text variant="body-md/normal">{t("UQolSy")}</Text>{error && <Text role="alert" variant="body-sm/normal">{error}</Text>}</div>
  </IllustratedModal>;
}

function KeepPlan({ session, membership, close }: DialogProps) {
  const { busy, error, run } = useAction();
  const { subscription } = membership, current = planItem(subscription)?.plan_id;
  const next = pendingPlanChange(subscription), plan = pricedPlan(membership);
  const values = { existingPlan: current && planName(current), downgradedPlan: next && planName(next), existingRate: plan && planRate(plan) };
  return <Modal title={t("E9kB45")} subtitle={tx(current ? "vx/NZ0" : "GMp54C", values)} onClose={() => close(false)} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={() => close(false)}>{t("oEAioF")}</Button>
    <Button submitting={busy} onClick={() => void run(async () => { await keepNitroPlan(session, membership); close(true); })}>{t("frE8KO")}</Button>
  </>}>{error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text>}</Modal>;
}

async function payInvoice(session: PrivatePanelSession, membership: NitroMembership, invoice: OpenInvoice, source: PaymentSource) {
  const options = await prepareSavedPayment(null, session.account, source, true, session.assertCurrent);
  try {
    await api("POST", `/users/@me/billing/subscriptions/${membership.subscription.id}/invoices/${invoice.id}/pay`, { payment_source_id: source.id, ...options,
        currency: invoice.currency, purchase_token: purchaseToken(), load_id: crypto.randomUUID() }, undefined, undefined, undefined, session.assertCurrent);
    session.assertCurrent();
  } catch (error) {
    if (!(error instanceof DiscordAPIError) || error.code !== 100029 && error.code !== 100047 || typeof error.body.payment_id !== "string") throw error;
    const redirect = typeof error.body.adyen_redirect_url === "string" ? error.body.adyen_redirect_url : undefined;
    await authenticatePayment(null, session.account, error.body.payment_id, source, redirect, undefined, session.assertCurrent);
  }
}

function PayInvoice({ session, membership, invoice, close }: DialogProps & { invoice: OpenInvoice }) {
  const { busy, error, run } = useAction();
  const sources = membership.sources.filter((source) => !source.invalid);
  const [selected, setSelected] = useState(() => (sources.find((source) => source.id === membership.subscription.payment_source_id) ?? sources[0])?.id ?? null);
  const source = sources.find((row) => row.id === selected);
  return <Modal title={t("LvcUx4")} onClose={() => close(false)} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={() => close(false)}>{t("ETE/oC")}</Button>
    <Button variant="success" submitting={busy} disabled={!source} onClick={() => source && void run(async () => { await payInvoice(session, membership, invoice, source); showToast(t("t+xzd8"), { kind: "success" }); close(true); })}>{t("eUEeCt")}</Button>
  </>}>
    <div className="nitroDialogStack">
      <InlineNotice type="warning">{t("yrk+N6")}</InlineNotice>
      <Select aria-label={t("azZaZa")} placeholder={t("aRHpAB")} value={selected} disabled={busy} onChange={setSelected}
        options={sources.map((row) => ({ value: row.id, label: row.id === membership.subscription.payment_source_id
          ? <Tooltip text={t("hjsn+s")}><span><PaymentSourceSummary source={row} /></span></Tooltip> : <PaymentSourceSummary source={row} /> }))} />
      <Text variant="body-md/semibold">{tx(invoice.tax_inclusive ? "XH4raN" : "RUI48E")}: {billingMoney(invoice.total, invoice.currency)}</Text>
      {error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text>}
    </div>
  </Modal>;
}

export function useNitroActions(session: PrivatePanelSession, membership: NitroMembership, reload: () => void) {
  const [dialog, setDialog] = useState<Dialog>();
  const { busy, error, run } = useAction();
  const { subscription, openInvoice } = membership;
  const close = (changed: boolean) => { setDialog(undefined); if (changed) reload(); };
  const props = { session, membership, close };
  let content: ReactNode;
  if (dialog?.kind === "cancel") content = <CancelFlow {...props} initialStep={dialog.step} />;
  else if (dialog?.kind === "resubscribe") content = <Resubscribe {...props} />;
  else if (dialog?.kind === "keepPlan") content = <KeepPlan {...props} />;
  else if (dialog?.kind === "pay") content = <PayInvoice {...props} invoice={dialog.invoice} />;
  const open = (step: CancelStep) => setDialog({ kind: "cancel", step });
  const buyAgain = () => {
    const { id, sku_id: sku } = membership.plan;
    if (sku === basicSKU || sku === nitroSKU) openNitroPlan(sku, id); else openNitroPurchase();
  };
  return {
    busy, error, dialog: content,
    cancel: () => open(subscription.status === SubscriptionStatus.BILLING_RETRY ? "confirm" : "lose"),
    claimDiscount: () => open("discount"),
    pause: () => open(availablePauses(subscription).length ? "pause" : "lose"),
    resume: () => {
      if (subscription.status === SubscriptionStatus.PAUSED && subscription.pause_reason !== PauseReason.TEMPORARY_BAN && !pausedForCredit(subscription)) buyAgain();
      else void run(async () => { await resumeNitro(session, membership); reload(); });
    },
    resubscribe: () => { if (isSquadPlan(membership.plan.id)) void run(async () => { await resubscribeNitro(session, membership); reload(); });
      else if (directResubscribe(membership)) setDialog({ kind: "resubscribe" }); else buyAgain(); },
    switchPlan: () => openNitroPlanSwitch(),
    cancelPlanChange: () => setDialog({ kind: "keepPlan" }),
    payInvoice: openInvoice && (() => setDialog({ kind: "pay", invoice: openInvoice })),
  };
}
