import { useEffect, useRef, useState } from "react";
import { Button, Modal, RadioGroup, Spinner, Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t, tx } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { useExperimentBucket } from "@/stores/experiments";
import { assetURL } from "@/utils/cdn";
import { proxied } from "@/platform/native";
import { billingError, billingMoney, planRate, type InvoicePreview } from "@/views/billing/data";
import { InvoiceRows, renewalRows } from "@/views/billing/invoiceItems";
import { cancelHelpRegion, cancelNitro, cancelsImmediately, churnOffer, churnOfferEligible, discountedPrice, itemsWithoutNitro, pauseNitro, previewRenewal,
  pricedPlan, redeemOffer, type NitroMembership, type UserDiscountOffer } from "./data";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { LossList } from "./LossList";
import { availablePauses, isSquadPlan, planName, planTier, SubscriptionStatus, tierNames } from "./model";

export type CancelStep = "lose" | "confirm" | "preview" | "discount" | "applied" | "pause" | "pauseConfirm";
interface FlowProps { session: PrivatePanelSession; membership: NitroMembership; close(changed: boolean): void }
interface StepProps extends FlowProps { go(step: CancelStep): void }

const content = "https://cdn.discordapp.com/assets/content/";
const discountArt = `${content}c48172d89aab164d907d2e3ac1046228b709926b923a43668c688d0ae6aa5733.svg`;
export const celebrationArt = `${content}f1bfe35a7f8b08ff72c954ea9f05a0a563c95fd7a553809cd4c71d828331f3e7.png`;
const blockedPayments = "https://support.discord.com/hc/articles/4708041338391";
const paidTerms = "https://discord.com/terms/paid-services-terms";
export function Celebration({ basic = false, onClose }: { basic?: boolean; onClose(): void }) {
  return <IllustratedModal className={basic ? "nitroModalGreen" : "nitroModalPink"} graphic={proxied(celebrationArt)}
    title={t("fYEWlq")} subtitle={t("FCsTCk")} onClose={onClose} footer={<Button fullWidth onClick={onClose}>{t("TkTvBz")}</Button>} />;
}
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const run = async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setError("");
    try { await action(); }
    catch (failure) { setError(billingError(failure)); }
    finally { running.current = false; setBusy(false); }
  };
  return { busy, error, run };
}
const Failure = ({ error }: { error: string }) => error ? <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text> : null;

export const useSquadContinuation = () => useExperimentBucket("2026-11-premium-group-continuation-40") === 1;

function useCancelContext(session: PrivatePanelSession, membership: NitroMembership, initialStep: CancelStep) {
  const continuation = useSquadContinuation();
  const [offer, setOffer] = useState<UserDiscountOffer | null>();
  const [california, setCalifornia] = useState(false);
  const { subscription } = membership;
  useEffect(() => {
    let active = true;
    const squad = continuation && isSquadPlan(membership.plan.id);
    const eligible = squad || churnOfferEligible(subscription) && (subscription.status !== SubscriptionStatus.CANCELED || initialStep === "discount");
    void Promise.all([eligible ? churnOffer(session) : null, cancelHelpRegion(session)]).then(([found, region]) => {
      if (active) { setOffer(found); setCalifornia(region); }
    }, () => { if (active) setOffer(null); });
    return () => { active = false; };
  }, [session, subscription, continuation, membership.plan.id, initialStep]);
  return { offer, california };
}

type OfferState = "available" | "confirming" | "applied";
function OfferCard({ membership, offer, state }: { membership: NitroMembership; offer: UserDiscountOffer; state: OfferState }) {
  const price = discountedPrice(membership, offer);
  if (!price) return null;
  const canceled = membership.subscription.status === SubscriptionStatus.CANCELED;
  const { currency } = membership.subscription, numMonths = offer.discount.user_usage_limit_interval_count;
  const full = billingMoney(price.full, currency), discounted = billingMoney(price.discounted, currency);
  const values = { numMonths, percent: offer.discount.amount, fullPrice: full, regularPrice: full, price: full, discountedPrice: discounted, billingPeriod: t("FPybU7") };
  if (isSquadPlan(membership.plan.id)) {
    const squad = { ...values, premiumGroupProductName: t("aFBQ3d"), endDate: offer.expires_at && new Date(offer.expires_at) };
    return <div className="nitroOffer"><img alt="" src={assetURL("c46a59f95e12ccb5.svg")} /><div>
      <Text variant="body-md/semibold">{tx("zFqLyY", squad)}</Text>
      {(state === "applied" || state === "available" && offer.expires_at) && <Text variant="body-md/normal" color="text-subtle">{t(state === "applied" ? "9IpDKy" : "j1KrK1", squad)}</Text>}
    </div></div>;
  }
  const text = state === "available" ? "2gem05" : state === "applied" ? canceled ? "h2g1Ia" : "gPzMHa" : canceled ? "iDFk3v" : "Eq1RHL";
  return <div className="nitroOffer"><img alt="" src={assetURL("c46a59f95e12ccb5.svg")} /><div>
    <Text variant="body-md/semibold">{tx(canceled ? "DC+nPC" : "tQvNll", values)}</Text>
    <Text variant="body-md/normal" color="text-subtle">{tx(text, values)}</Text>
  </div></div>;
}

function LoseStep({ membership, go, close, offer, california }: StepProps & { offer: UserDiscountOffer | null; california: boolean }) {
  const { plan } = membership, squad = isSquadPlan(plan.id);
  const tier = planTier(membership.subscription) ?? "nitro";
  const discount = offer && discountedPrice(membership, offer) ? offer : null;
  const continuing = useSquadContinuation() && squad;
  return <Modal title={t(squad ? "z2vO3h" : "PWq8TL")} subtitle={continuing ? undefined : t(squad ? "stVlc6" : "SOC4ML", { cooldownMonths: 12 })} onClose={() => close(false)} footer={<>
    {discount ? <Button variant="secondary" icon={NitroWheelIcon} onClick={() => go("discount")}>{t("zrCzVB")}</Button> :
      <Button variant="secondary" onClick={() => close(false)}>{t("rzVN6j")}</Button>}
    <Button onClick={() => go("confirm")}>{t(california ? "PfnxqD" : "3PatSz")}</Button>
  </>}>
    <LossList tier={tier} onClose={() => close(false)} />
    {discount && <div className="nitroPreview"><OfferCard membership={membership} offer={discount} state="available" /></div>}
  </Modal>;
}

const cancelText = { basic: ["Y6Wfaw", "l+A50F"], classic: ["X7i9D8", "QN7eIt"], nitro: ["fCdmNs", "vuSNhj"] } as const;
function ConfirmStep({ session, membership, go, close }: StepProps) {
  const { busy, error, run } = useAction();
  const { subscription, plan, sources } = membership;
  const experiment = useExperimentBucket("2026-03-block-purchases") === 1;
  const source = sources.find((row) => row.default) ?? sources[0];
  const blocked = experiment || source?.billing_address?.country === "RU";
  const date = new Date(subscription.current_period_end), squad = isSquadPlan(plan.id);
  const more = itemsWithoutNitro(subscription).length > 0;
  const subtitle = cancelsImmediately(subscription) ? t("FClXh9") : squad ? t("MI8Rml", { endDate: date, premiumGroupProductName: t("aFBQ3d") }) :
    tx(cancelText[planTier(subscription) ?? "nitro"][blocked ? 1 : 0], { date, helpdeskArticle: blockedPayments });
  return <Modal title={t(squad ? "qbDPGM" : "LZunzZ")} subtitle={subtitle} onClose={() => close(false)} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={() => close(false)}>{t("rzVN6j")}</Button>
    {more ? <Button variant="danger" onClick={() => go("preview")}>{t("PDTjLN")}</Button> :
      <Button variant="danger" submitting={busy} onClick={() => void run(async () => { await cancelNitro(session, membership); close(true); })}>{t("cY+Oob")}</Button>}
  </>}><Failure error={error} /></Modal>;
}

function PreviewStep({ session, membership, close }: FlowProps) {
  const [invoice, setInvoice] = useState<InvoicePreview>();
  const { busy, error, run } = useAction();
  const { subscription, plan, plans } = membership;
  useEffect(() => { void run(async () => { setInvoice(await previewRenewal(session, subscription, { items: itemsWithoutNitro(subscription) })); }); }, [session, subscription]);
  const priced = pricedPlan(membership);
  const renewalDate = invoice && new Date(invoice.subscription_period_start);
  const subtitle = invoice && tx(invoice.total ? "ycyeBx" : "+y0Tjy", { renewalDate, rate: planRate(plan, billingMoney(invoice.total, invoice.currency)) });
  const rows = invoice ? renewalRows(invoice, plans) : [];
  return <Modal title={t("LZunzZ")} subtitle={subtitle} onClose={() => close(false)} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={() => close(false)}>{t("rzVN6j")}</Button>
    <Button variant="danger" submitting={busy} disabled={!invoice} onClick={() => void run(async () => { await cancelNitro(session, membership); close(true); })}>
      {t("yxFzdO", { planPremiumType: t(tierNames[planTier(subscription) ?? "nitro"]) })}</Button>
  </>}>
    {!invoice && !error ? <Spinner aria-label={t("pfChQr")} /> : <div className="nitroDialogStack"><Text variant="body-md/semibold">{t("iqhIp4")}</Text>
      <InvoiceRows rows={[{ id: "canceled", label: t("r3jVZq", { planName: planName(plan.id) }), value: priced ? planRate(priced) : "" }, ...rows]} /></div>}
    <Failure error={error} />
  </Modal>;
}

function DiscountStep({ session, membership, close, go, offer }: StepProps & { offer: UserDiscountOffer }) {
  const { busy, error, run } = useAction();
  const { subscription } = membership, price = discountedPrice(membership, offer);
  if (!price) return null;
  const canceled = subscription.status === SubscriptionStatus.CANCELED, percent = offer.discount.amount, squad = isSquadPlan(membership.plan.id);
  return <IllustratedModal className="nitroModalPink" graphic={proxied(discountArt)} title={t(squad ? "bu24P7" : canceled ? "2Otzti" : "q9Vxu4", { percent })}
    subtitle={tx(canceled ? "mY3ysK" : "hrGTjG", { discountedPrice: billingMoney(price.discounted, subscription.currency),
      fullPrice: billingMoney(price.full, subscription.currency), billingPeriod: t("FPybU7"), numMonths: offer.discount.user_usage_limit_interval_count,
      paidURL: paidTerms, helpdeskArticle: paidTerms })}
    onClose={() => close(false)} dismissable={!busy} footer={<>
      <Button variant="secondary" disabled={busy} onClick={() => close(false)}>{t("zl7LZp")}</Button>
      <Button submitting={busy} onClick={() => void run(async () => { await redeemOffer(session, subscription, offer); go("applied"); })}>{t("CKSuZJ")}</Button>
    </>}>
    <div className="nitroModalBody"><OfferCard membership={membership} offer={offer} state="confirming" /><Failure error={error} /></div>
  </IllustratedModal>;
}

function PauseStep({ membership, days, onDays, go, close }: StepProps & { days: number | undefined; onDays(days: number): void }) {
  const { subscription } = membership, paused = subscription.status === SubscriptionStatus.PAUSED;
  const used = paused && subscription.pause_ends_at ? Math.round((Date.parse(subscription.pause_ends_at) - Date.parse(subscription.current_period_start)) / 86_400_000) : 0;
  const options = [...availablePauses(subscription).map((value) => ({ value: String(value), label: t(paused ? "o3upfT" : "dBXZEm", { days: value - used }) })),
    { value: "0", label: t("OCPUM6") }];
  const selected = String(days ?? options[0].value);
  return <Modal title={t("f3nnB/")} subtitle={t(paused ? "Lp9WoG" : "eSR83U")} onClose={() => close(false)} footer={<>
    <Button variant="secondary" onClick={() => close(false)}>{t("rzVN6j")}</Button>
    <Button onClick={() => { onDays(Number(selected)); go(selected === "0" ? "lose" : "pauseConfirm"); }}>{t("3PatSz")}</Button>
  </>}><RadioGroup aria-label={t("f3nnB/")} options={options} value={selected} onChange={(value) => onDays(Number(value))} /></Modal>;
}

function PauseConfirmStep({ session, membership, days, close }: FlowProps & { days: number }) {
  const { busy, error, run } = useAction();
  const { subscription } = membership, { status } = subscription;
  const immediate = status === SubscriptionStatus.PAST_DUE || status === SubscriptionStatus.PAUSED;
  const pauseDate = new Date(immediate ? subscription.current_period_start : subscription.current_period_end);
  const resumeDate = new Date(pauseDate);
  resumeDate.setDate(resumeDate.getDate() + days);
  const key = status === SubscriptionStatus.PAST_DUE ? "xaS18/" : status === SubscriptionStatus.PAUSED ? "Vur3Fc" : "W85vFA";
  return <Modal title={t("AnMG5x")} onClose={() => close(false)} dismissable={!busy} footer={<>
    <Button disabled={busy} onClick={() => close(false)}>{t("rzVN6j")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void run(async () => { await pauseNitro(session, membership, days); close(true); })}>{t("cY+Oob")}</Button>
  </>}><div className="nitroDialogStack"><Failure error={error} /><Text variant="body-md/normal">{tx(key, { pauseDuration: days, pauseDate, resumeDate })}</Text></div></Modal>;
}

export function CancelFlow({ initialStep, ...props }: FlowProps & { initialStep: CancelStep }) {
  const [step, setStep] = useState(initialStep);
  const [days, setDays] = useState<number>();
  const { offer, california } = useCancelContext(props.session, props.membership, initialStep);
  const shared = { ...props, go: setStep };
  switch (step) {
    case "lose": return offer === undefined ? <Modal aria-label={t("PWq8TL")} onClose={() => props.close(false)}><Spinner aria-label={t("pfChQr")} /></Modal> :
      <LoseStep {...shared} offer={offer} california={california} />;
    case "confirm": return <ConfirmStep {...shared} />;
    case "preview": return <PreviewStep {...props} />;
    case "discount": return offer ? <DiscountStep {...shared} offer={offer} /> : offer === null ? <LoseStep {...shared} offer={null} california={california} /> : null;
    case "applied": return offer ? <IllustratedModal className="nitroModalPink" graphic={proxied(celebrationArt)} title={t(isSquadPlan(props.membership.plan.id) ? "rblVTR" : "PZSyRk")} subtitle={null} onClose={() => props.close(true)}>
      <div className="nitroModalBody"><OfferCard membership={props.membership} offer={offer} state="applied" /></div></IllustratedModal> : null;
    case "pause": return <PauseStep {...shared} days={days} onDays={setDays} />;
    case "pauseConfirm": return <PauseConfirmStep {...props} days={days ?? 30} />;
  }
}
