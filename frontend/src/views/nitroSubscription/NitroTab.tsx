import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { Button, DiscoveryCoachmark, TextBadge, Tooltip } from "@/components/common";
import { ClockIcon, NitroWheelIcon } from "@/icons";
import { t } from "@/i18n";
import { proxied, type DiscountOffer, type PremiumOffer } from "@/platform/native";
import { navigate } from "@/router";
import { listPrice, loadNitroPlans } from "@/screens/AppShell/nitroPlanPrices";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { DiscoveryContent, NITRO_NUDGE, dismissDiscoveryContent, dismissRecurring, useDiscoveryContent, useDismissedWithin } from "@/stores/discovery";
import { useLurkingStore } from "@/stores/lurking";
import { usePremiumReminders } from "@/stores/premiumReminders";
import { useReferralReminder } from "@/stores/referralReminder";
import { useStartupFacts } from "@/stores/startupFacts";
import { useCurrentUser } from "@/stores/user";
import { TrialPicker } from "@/views/billing/TrialPicker";
import { billingMoney } from "@/views/billing/data";
import { openModal } from "@/views/menus/shared";
import { onReverseTrial } from "@/views/settings/nitroCreditAccess";
import { freeWeekDays, useNitroCredit } from "./credit";
import { NitroOfferBadge } from "./NitroOffer";
import { discountedAmount, trialPrice, useNitroOffer, yearlyDiscounts } from "./offers";

const CANCELED = 3;
const followupTrial = "1268347360493174784";
const winbackDiscounts = new Set(["1204865493622587392", "1552063009336066098", "1552063020560154694", "1204867673024888832", "1565485890367913984"]);
const nudges = { 1: () => ({ title: t("7bhBym"), body: t("gyayqK", { maxSize: "500 MB" }) }), 2: () => ({ title: t("lDw27s"), body: t("Cr/M4o") }) };

function useWinbackDiscount(): DiscountOffer | undefined {
  const user = useCurrentUser(), connected = useLurkingStore((state) => state.connected);
  const canceled = usePremiumReminders((state) => state.account === user?.id && state.loaded.subscription?.status === CANCELED);
  const [found, setFound] = useState<DiscountOffer>();
  useEffect(() => {
    if (!canceled || !connected) { setFound(undefined); return; }
    let mounted = true;
    privatePanelSession(() => mounted).request<PremiumOffer | null>("POST", "/users/@me/billing/user-offer", { allow_triggers: true }).then((offer) => {
      const discount = offer?.user_discount_offer;
      if (mounted && discount && !discount.applied_at && winbackDiscounts.has(discount.discount_id)) setFound(discount);
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, [canceled, connected, user?.id]);
  return canceled ? found : undefined;
}

function useDiscountedPrice(offer: DiscountOffer | undefined) {
  const [found, setFound] = useState<{ id: string; price: string }>();
  useEffect(() => {
    if (!offer) return;
    const abort = new AbortController();
    loadNitroPlans(abort.signal).then((plans) => {
      const regular = listPrice(plans, offer.discount.plan_ids[0]);
      if (regular) setFound({ id: offer.id, price: billingMoney(discountedAmount(offer, regular.amount), regular.currency) });
    }).catch(() => undefined);
    return () => abort.abort();
  }, [offer]);
  return found && found.id === offer?.id ? found.price : undefined;
}

interface NitroTab { badge?: ReactNode; tip?: { title: string; body: string }; coachmark?: ReactNode; visit(): void }
const quiet = (work: Promise<unknown>) => void work.catch(() => undefined);

export function useNitroTab(selected: boolean, target: RefObject<HTMLElement | null>): NitroTab {
  const user = useCurrentUser(), offer = useNitroOffer(), credit = useNitroCredit(true), winback = useWinbackDiscount(), referral = useReferralReminder();
  const nudge = useStartupFacts((state) => state.premiumOffer?.available_nudge);
  const nudged = useDismissedWithin(NITRO_NUDGE, Infinity);
  const showWinback = useDiscoveryContent(DiscoveryContent.CHURN_DISCOUNT_PREMIUM_TAB_COACHMARK, !!winback);
  const yearly = offer.discount && !offer.discount.expires_at && yearlyDiscounts.has(offer.discount.discount_id) ? offer.discount : undefined;
  const discountedPrice = useDiscountedPrice(yearly);
  const fallback = <NitroOfferBadge selected={selected} />;
  const base = { badge: fallback, visit: () => referral && quiet(referral.dismiss()) };
  if (!user?.premium_type && nudge && !nudged) {
    return { badge: <TextBadge expressive>{t("01tRiQ")}</TextBadge>, tip: nudges[nudge](), visit: () => quiet(dismissRecurring(NITRO_NUDGE)) };
  }
  if (referral) {
    return { ...base, badge: <TextBadge expressive>{t("RDE0Sc")}</TextBadge>, coachmark: <ReferralCoachmark target={target} shown={!selected} {...referral} /> };
  }
  if (winback) {
    return { ...base, badge: <WinbackBadge percent={Number(winback.discount.amount)} selected={selected} expires={winback.expires_at} />,
      coachmark: <WinbackCoachmark target={target} shown={showWinback && !selected} offer={winback} /> };
  }
  if (onReverseTrial(user) && credit) return { ...base, tip: { title: t("AQd9tZ", { days: freeWeekDays(credit) }), body: t("aopiS6") } };
  const { discount, trial } = offer;
  if (trial?.trial_id === followupTrial && trial.expires_at) return { ...base, tip: { title: t("3iUE+U", { price: trialPrice() }), body: t("gzhz8w") } };
  if (trial?.referrer_id) return { ...base, badge: trial.expires_at ? fallback : <TextBadge expressive>{t("OS9KPu")}</TextBadge> };
  const waiting = discount ?? trial;
  if (!waiting || waiting.expires_at) return base;
  if (yearly) return discountedPrice ? { ...base, tip: { title: t("4FUWIL", { percent: Number(yearly.discount.amount) }), body: t("XTzCoo", { discountedPrice }) } } : base;
  return { ...base, tip: { title: t("KSbm1J"), body: t("XLyZxX") } };
}

function timeLeft(expires: string) {
  const minutes = Math.max(0, Math.floor((Date.parse(expires) - Date.now()) / 60_000)), hours = Math.floor(minutes / 60);
  if (hours >= 24) return t("qVGNkU", { days: Math.floor(hours / 24) });
  return hours ? t("wyg9a9", { hours, minutes: minutes % 60 }) : t("IzmIlV", { minutes });
}

function WinbackBadge({ percent, selected, expires }: { percent: number; selected: boolean; expires?: string | null }) {
  const fresh = useDiscoveryContent(DiscoveryContent.CHURN_DISCOUNT_PREMIUM_TAB_BADGE);
  useEffect(() => { if (selected && fresh) quiet(dismissDiscoveryContent(DiscoveryContent.CHURN_DISCOUNT_PREMIUM_TAB_BADGE)); }, [selected, fresh]);
  const label = t("AYcXGW", { discountOfferAmount: percent });
  if (fresh) return <TextBadge expressive>{label}</TextBadge>;
  const badge = <span className="nitroOfferBadge nitroOfferBadgeSeen"><ClockIcon size="custom" width={12} height={12} aria-hidden />{label}</span>;
  return expires ? <Tooltip text={timeLeft(expires)}>{badge}</Tooltip> : badge;
}

function WinbackCoachmark({ target, shown, offer }: { target: RefObject<HTMLElement | null>; shown: boolean; offer: DiscountOffer }) {
  const price = useDiscountedPrice(offer);
  const close = () => quiet(dismissDiscoveryContent(DiscoveryContent.CHURN_DISCOUNT_PREMIUM_TAB_COACHMARK));
  const { amount, user_usage_limit_interval: interval, user_usage_limit_interval_count: numMonths } = offer.discount;
  return <DiscoveryCoachmark target={target} shown={shown && !!price} gradient="nitro-pink" title={t("3yZP0G", { percent: Number(amount) })}
    body={t("3Q4wCy", { discountedPrice: price, billingPeriod: t(interval === 4 ? "tfqrhj" : "FPybU7"), numMonths })} onClose={close}
    actions={<Button variant="expressive" icon={NitroWheelIcon} onClick={() => { close(); navigate("/store"); }}>{t("zrCzVB")}</Button>} />;
}

const TRIAL_ART = "https://cdn.discordapp.com/assets/content/60fb932c6ca2a353188680784e8689fa8384d04e7b7abbb8660c25dbb70afb9c.svg";
function ReferralCoachmark({ target, shown, again, dismiss }: { target: RefObject<HTMLElement | null>; shown: boolean; again: boolean; dismiss(): Promise<unknown> }) {
  const close = () => quiet(dismiss());
  return <DiscoveryCoachmark target={target} shown={shown} gradient="nitro-pink" title={t(again ? "K2DyeS" : "KHF45W")} body={t(again ? "JICo+3" : "WJDeur")}
    graphic={<img src={proxied(TRIAL_ART)} alt="" />} onClose={close}
    actions={<Button onClick={() => { close(); openModal((done) => <TrialPicker current={() => true} close={done} />); }}>{t("t2N81y")}</Button>} />;
}
