import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Anchor, Button, Heading, Spinner, Text } from "@/components/common";
import type { CurrentUser } from "@/discord/types";
import { t, tx } from "@/i18n";
import { BoostGemIcon, NitroWheelIcon, ReactionIcon, ScreenArrowIcon, SuperReactionIcon, UploadIcon, UserSquareIcon, FriendsIcon, type IconProps } from "@/icons";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { squadRole, subscriptionInventory } from "@/stores/actions/billing";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils";
import { billingMoney, planRate, type SubscriptionPlan } from "@/views/billing/data";
import { TrialSharing } from "@/views/billing/TrialSharing";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { activeDiscount } from "@/views/nitroSubscription/data";
import { planItem, premiumItem, SubscriptionStatus, type NitroSubscription } from "@/views/nitroSubscription/model";
import { ChooseGift } from "./GiftInventory";
import { useSettingsNavigation } from "./navigation";
import { closeSettings } from "./store";
import { Panel } from "./ui";
import "./nitroSettings.css";

const NitroHome = lazy(async () => ({ default: (await import("@/screens/AppShell/NitroHome")).NitroHome }));
const MemberComparison = lazy(async () => ({ default: (await import("@/screens/AppShell/NitroHome")).MemberComparison }));
const NitroPlanTable = lazy(async () => ({ default: (await import("@/screens/AppShell/NitroPlanTable")).NitroPlanTable }));
const nitroPlans = "/store/published-listings/skus/521847234246082599/subscription-plans";
const DAY = 86_400_000;
const bold = { $b: (children: ReactNode, key?: string | number) => <b key={key}>{children}</b> };

type Perk = readonly [ComponentType<IconProps>, string];
type Coverage = "plan" | "credits" | "freeWeek" | "squadOwner" | "squadMember";

export function nitroCoverage(user: CurrentUser): Coverage {
  const role = squadRole(user);
  if (role) return role === "owner" ? "squadOwner" : "squadMember";
  const state = user.premium_state as { premium_source?: number; premium_subscription_type?: number } | null | undefined;
  if (state?.premium_source !== 2) return "plan";
  return state.premium_subscription_type === 4 ? "freeWeek" : "credits";
}

function perks(coverage: Coverage): Perk[] {
  const uploads: Perk = [UploadIcon, t("p8QVLT", { maxUploadPremium: "500MB" })], profiles: Perk = [UserSquareIcon, t("CNIZfy")];
  const reactions: Perk = [SuperReactionIcon, t("taMwg/")], emoji: Perk = [ReactionIcon, t("KjrZ8Z")], video: Perk = [ScreenArrowIcon, t("W180bY")];
  switch (coverage) {
    case "squadOwner": return [[FriendsIcon, t("eP3Ar7", { totalSeats: 6 })], uploads, reactions, emoji, video, [BoostGemIcon, t("HVCRVf", { numBoosts: 2 })], profiles];
    case "squadMember": return [uploads, reactions, emoji, video, profiles];
    case "plan": return [uploads, emoji, reactions, video, [BoostGemIcon, t("cdfuUU")], profiles];
    default: return [uploads, emoji, reactions, video, profiles];
  }
}

const trialActive = ({ trial_id: id, trial_ends_at: end }: NitroSubscription) => id != null && end != null && Date.parse(end) > Date.now();

interface Status { pill?: string; text: ReactNode }
export function subscriptionStatus(subscription: NitroSubscription, plan: SubscriptionPlan | undefined, squad: boolean): Status {
  const price = plan && planRate(plan);
  if (trialActive(subscription)) {
    const remainingTime = Math.trunc((Date.parse(subscription.trial_ends_at ?? "") - Date.now()) / DAY);
    return { pill: t("qYKftX"), text: tx("2CGBri", { ...bold, remainingTime, price: price ?? "" }) };
  }
  const discount = activeDiscount(subscription);
  if (!discount || !plan) return { text: price };
  const values = { ...bold, percent: discount.percent, regularPrice: price ?? "" };
  const ends = subscription.metadata?.active_discount_expires_at;
  if (squad && typeof ends === "string") return { pill: t("EyjDRE"),
    text: tx("FwjZzr", { ...values, discountEndDate: new Date(ends), regularPrice: billingMoney(plan.price, plan.currency) }) };
  return { pill: t("EyjDRE"), text: plan.interval === 2 ? tx("z2oQtA", { ...values, renewalDate: new Date(subscription.current_period_end) })
    : t("3ZiutU", { percent: discount.percent, numMonths: discount.months, regularPrice: price ?? "" }) };
}

function creditStatus(coverage: Coverage): Status | undefined {
  if (coverage === "freeWeek") return { pill: t("qYKftX"), text: tx("/SfHwl", { weeks: 1 }) };
  if (coverage === "credits") return { pill: t("uXF4c4"), text: tx("sK7fGl", { ...bold,
    $p: (children: ReactNode, key?: string | number) => <span key={key}>{children} </span>,
    $link: (children: ReactNode, key?: string | number) => <Anchor key={key} href="https://support.discord.com/hc/articles/26362805097623">{children}</Anchor> }) };
}

function PlanCard({ coverage, subscription, plan }: { coverage: Coverage; subscription?: NitroSubscription; plan?: SubscriptionPlan }) {
  const refreshed = useExperimentBucket("2026-10-nitro-settings-marketing-page-refresh") === 1;
  const { navigate: openPage } = useSettingsNavigation();
  const squad = coverage === "squadOwner" || coverage === "squadMember";
  const status = creditStatus(coverage) ?? (subscription ? subscriptionStatus(subscription, plan, squad) : undefined);
  const shown = squad && !status?.pill ? undefined : status;
  const credits = coverage === "credits" || coverage === "freeWeek";
  const main = refreshed ? "brand" : "overlay-primary", other = refreshed ? "secondary" : "overlay-secondary";
  const home = () => { closeSettings(); navigate("/store"); };
  return <article className="nitroPlanCard" data-refreshed={refreshed || undefined}>
    {shown?.pill && <Text tag="span" className="nitroPlanPill" variant="body-xs/semibold" color="none">{shown.pill}</Text>}
    <div className="nitroPlanInfo">
      <Text tag="h2" variant="nitro-md" color="currentColor">{t(squad ? "aFBQ3d" : "lG6a5x")}</Text>
      {shown && <Text className="nitroPlanStatus" variant={refreshed ? "body-sm/medium" : "heading-sm/medium"} color="currentColor">{shown.text}</Text>}
      <ul>{perks(coverage).map(([Icon, text]) => <li key={text}><Icon size={refreshed ? "xs" : "sm"} color="currentColor" aria-hidden />
        <Text variant={refreshed ? "body-sm/medium" : "body-md/normal"} color="currentColor">{text}</Text></li>)}</ul>
      <div className="nitroPlanActions">{credits && !subscription ? <>
        <Button variant={main} icon={NitroWheelIcon} fullWidth={!refreshed} onClick={openNitroPurchase}>{t(coverage === "freeWeek" ? "YScQSF" : "0b3YRn")}</Button>
        <Button variant={other} fullWidth={!refreshed} onClick={home}>{t(coverage === "freeWeek" ? "VR2iVB" : "T1aUAX")}</Button>
      </> : <>
        <Button variant={main} fullWidth={!refreshed} onClick={home}>{t(refreshed ? "rVjt5j" : "VR2iVB")}</Button>
        <Button variant={other} fullWidth={!refreshed} onClick={() => openPage("subscriptions")}>{t(refreshed ? "FVEaqm" : "9uDy6C")}</Button>
      </>}</div>
    </div>
    <img alt="" src={refreshed ? proxied("https://cdn.discordapp.com/assets/content/4e7462093b85c105a20baea89e1e03ef3ad3cb15eac1aa3a9579569427b68c60.png") : assetURL("3aaa2c2d1874c196.svg")} />
  </article>;
}

function GiftNitro() {
  const [selecting, setSelecting] = useState(false);
  return <article className="nitroGiftCard">
    <img alt="" src={assetURL("9f5bdd034cc313ae.svg")} />
    <div>
      <Heading variant="heading-xl/semibold">{t("3KomGa")}</Heading>
      <Text variant="body-sm/normal">{t("yQ06u1")}</Text>
      <Button variant="secondary" fullWidth onClick={() => setSelecting(true)}>{t("Ve9Ge6")}</Button>
    </div>
    {selecting && <ChooseGift close={() => setSelecting(false)} />}
  </article>;
}

interface Membership { subscription?: NitroSubscription; plan?: SubscriptionPlan }

async function loadMembership(session: PrivatePanelSession): Promise<Membership> {
  const [subscriptions, plans] = await Promise.all([subscriptionInventory(session), session.request<SubscriptionPlan[]>("GET", nitroPlans)]);
  const subscription = subscriptions.find((row): row is typeof row & NitroSubscription => row.type === 1 && !row.gift_subscription &&
    row.status !== SubscriptionStatus.ENDED && premiumItem(row.items) !== undefined);
  const planId = subscription && planItem(subscription)?.plan_id;
  return { subscription, plan: plans.find((plan) => plan.id === planId) };
}

function NitroMember({ user }: { user: CurrentUser }) {
  const active = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [session] = useState(() => privatePanelSession(() => active.current));
  const [membership, setMembership] = useState<Membership>();
  const refreshed = useExperimentBucket("2026-10-nitro-settings-marketing-page-refresh") === 1;
  const coverage = nitroCoverage(user);
  useEffect(() => {
    let canceled = false;
    loadMembership(session).catch((): Membership => ({})).then((value) => { if (!canceled) setMembership(value); });
    return () => { canceled = true; };
  }, [session]);
  if (!membership) return <div className="billingFeedback"><Spinner aria-label={t("pfChQr")} /></div>;
  if (!membership.subscription && coverage === "plan") return <Text role="alert">{t("dyq9TR")}</Text>;
  return <div className="nitroSettings">
    <PlanCard coverage={coverage} {...membership} />
    <TrialSharing settings />
    <GiftNitro />
    <Suspense fallback={null}>{refreshed ? <div className="nitro-comparison"><MemberComparison /></div> :
      <NitroPlanTable title="dnVvQS" creditsOnly={coverage === "credits" && !membership.subscription} />}</Suspense>
  </div>;
}

export function NitroSettings() {
  const user = useCurrentUser();
  if (!user) return null;
  if (user.premium_type !== 2) return <Suspense fallback={<Panel><Spinner aria-label={t("pfChQr")} /></Panel>}><NitroHome settings /></Suspense>;
  return <Panel><NitroMember user={user} /></Panel>;
}
