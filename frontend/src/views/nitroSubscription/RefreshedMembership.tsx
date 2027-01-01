import { useMemo, type ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Anchor, Button, Heading, Text, Tooltip } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { CircleErrorIcon, NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { refreshed } from "@/stores/copyRefresh";
import { useStartupFacts } from "@/stores/startupFacts";
import { useCurrentUser } from "@/stores/user";
import { billingMoney, externalSubscription, planRate } from "@/views/billing/data";
import { nitroPlanTier } from "@/views/billing/planNames";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { hasFreePremium, onReverseTrial } from "@/views/settings/nitroCreditAccess";
import { closeSettings } from "@/views/settings/store";
import { Category } from "@/views/settings/ui";
import { useNitroActions } from "./actions";
import { pricedPlan, type NitroMembership } from "./data";
import { availablePauses, gatewayLinks, isSquadPlan, pausedForCredit, pendingPlanName, planItem, planTier, SubscriptionStatus, switchBlocked, tierNames, type NitroSubscription } from "./model";
import { BoostRow, Membership, NitroMembershipSection } from "./NitroMembershipSection";
import { activeOffer } from "./offers";
import { NitroPayment } from "./NitroPayment";
import { offerPrice, refreshedView, type RefreshedView } from "./refreshModel";
import { billingInformation } from "./text";
import "./refreshed.css";

const art = (hash: string) => proxied(`https://cdn.discordapp.com/assets/content/${hash}.svg`);
const images = {
  plain: art("bc78760e7f580a14be5bcb5aad301fc92e5b09d89999bc50ae3b27495893dd73"), none: art("1d00a050cd700c6e45758772fab0a1c713478acb43b8f179162ec85f0ea67b4d"),
  discount: art("44c174fe5b2d4d5d63ae502269342904afdfa7ea9fcc06a7ed693ae69bffebbb"), offer: art("c48172d89aab164d907d2e3ac1046228b709926b923a43668c688d0ae6aa5733"),
};
const bold = (children: ReactNode, key: string) => <b key={key}>{children}</b>;
const link = (children: ReactNode, key: string, url?: string) => <Anchor key={key} href={url}>{children}</Anchor>;
const format = (key: MessageKey, values: Record<string, unknown> = {}) => tx(key, { $b: bold, $link: link, ...values });
const duplicateText = () => format("P2lSsV", { helpCenterLink: "https://support.discord.com/hc/articles/115000435108" });

const pricedLines: Readonly<Record<"basic" | "classic" | "nitro", readonly [MessageKey, MessageKey]>> = {
  basic: ["eT7Nh3", "O66l5m"], classic: ["VsKcFB", "hJ5xEX"], nitro: ["jRy6/J", "tTNE8M"],
};
const tierOf = (planId: string) => (["nitro", "classic", "nitro", "basic"] as const)[nitroPlanTier([{ plan_id: planId }]) ?? 0];
interface CardText { title: string; description?: ReactNode; expiry?: ReactNode }

function warningText(warning: NonNullable<RefreshedView["warning"]>, pay?: () => void): CardText {
  if (warning.kind === "no-method") return { title: t("orTp0Q"), description: format("qs4eRA", { endDate: warning.end }) };
  if (warning.kind === "expired") return { title: t("eYCykm"), description: format(pay ? "0nbf/G" : "zxU0Kp", { daysPastDue: warning.days,
    $link: (children: ReactNode, key: string) => <Anchor key={key} onClick={pay}>{children}</Anchor> }) };
  return { title: t(warning.kind === "hold" ? "eYCykm" : "FbyVpi"), description: format("KfUIO8", { endDate: warning.end, helpCenterLink: "https://support.discord.com/hc/articles/23082866222871" }) };
}

function offerText(membership: NitroMembership, view: RefreshedView, ends?: string | null): CardText {
  const { subscription, renewalWithCredit: invoice, plan } = membership;
  const priced = pricedPlan(membership) ?? plan, inclusive = invoice.tax_inclusive;
  const price = planRate(priced, billingMoney(offerPrice(membership, view, priced.price), priced.currency)), fullPrice = planRate(priced);
  if (view.offer === "trial") return { title: t("4DlMr1"), description: format("jRy6/J", { price, num: 2 }),
    expiry: subscription.trial_ends_at && t("NDI1Xx", { date: new Date(subscription.trial_ends_at) }) };
  if (view.offer === "churn-offer") return { title: t("sFO20P", { percent: view.percent }), description: format("PH7Q+R", { billingPeriod: t("FPybU7"), numMonths: view.months,
    discountedPrice: billingMoney(offerPrice(membership, view, priced.price), priced.currency) }), expiry: ends && t("8S04El", { expiryDate: new Date(ends) }) };
  const title = view.active || view.offer === "discount" ? t("53BCd6") : t("50bA2I", { percent: view.percent });
  const values = { percent: view.percent, months: view.months, fullPrice, regularPrice: fullPrice, price, renewalDate: new Date(subscription.current_period_end) };
  const expires = subscription.metadata?.active_discount_expires_at;
  if (view.offer === "referral-discount" || view.offer === "churn-discount" && !view.active) return { title, description: format("1dGMQP", values),
    expiry: view.offer === "referral-discount" && typeof expires === "string" ? t("u8bQ1q", { expiryDate: new Date(expires) }) : undefined };
  const key = plan.interval === 2 ? inclusive ? "b4b/nr" : "z2oQtA" : inclusive ? "iNCopK" : "4HF/pb";
  return { title, description: format(key, values) };
}

function cardText(membership: NitroMembership, view: RefreshedView, freePremium: boolean, pay?: () => void, ends?: string | null): CardText {
  const { subscription, renewalWithCredit: invoice, plan } = membership;
  const tier = planTier(subscription) ?? "classic", subscriptionName = t(tierNames[tier]);
  const kind = tier === "basic" || tier === "classic" ? tier : "nitro", taxed = invoice.tax_inclusive ? 0 : 1;
  if (view.variant === "duplicate") return { title: t("x0akIq"), description: duplicateText() };
  if (view.warning) return warningText(view.warning, pay);
  if (view.offer) return offerText(membership, view, ends);
  if (view.canceled) return { title: t("W0tJLZ", { subscriptionName, date: new Date(subscription.current_period_end) }), description: t("pF66Dv") };
  if (view.pausing) return { title: t("qV2Lhg", { subscriptionName, date: new Date(subscription.current_period_end) }), description: t("wBUToS") };
  if (view.paused) return subscription.pause_ends_at ? { title: t("9b5akL", { subscriptionName, date: new Date(subscription.pause_ends_at) }), description: t("L4QajD") } :
    { title: t("6EKrh4"), description: t("fMz6Lg") };
  if (view.next) {
    const next = pricedPlan(membership, view.next);
    const key = next ? (kind === "nitro" ? ["TtLaB9", "fi4LZG"] as const : ["5oPI4m", "OtsnVU"] as const)[taxed] : kind === "nitro" ? "0AERDB" : "3CPKlT";
    return { title: t("CGnRaI", { subscriptionName: externalSubscription(subscription.payment_gateway) ? pendingPlanName(subscription) : t(tierNames[tierOf(view.next)]), date: new Date(subscription.current_period_end) }), expiry: t("e/9otH"),
      description: format(key, { subscriptionName, price: next && planRate(next) }) };
  }
  const covered = freePremium || invoice.subtotal === 0, priced = pricedPlan(membership) ?? plan;
  return { title: t("wfgnPj", { subscriptionName }), description: format(pricedLines[kind][taxed], { price: planRate(priced, covered ? billingMoney(0, priced.currency) : undefined), num: 2 }) };
}

type Actions = ReturnType<typeof useNitroActions>;
function Buttons({ subscription, view, actions }: { subscription: NitroSubscription; view: RefreshedView; actions: Actions }) {
  const { busy } = actions;
  const primary = (key: MessageKey, onClick: () => void, nitro = false) => <Button variant={nitro ? "expressive" : "overlay-primary"} icon={nitro ? NitroWheelIcon : undefined} disabled={busy} onClick={onClick}>{t(key)}</Button>;
  const secondary = (key: MessageKey, onClick: () => void) => <Button variant="secondary" disabled={busy} onClick={onClick}>{t(key)}</Button>;
  if (externalSubscription(subscription.payment_gateway)) return <Button variant="overlay-primary" onClick={() => void Browser.OpenURL(gatewayLinks(subscription.payment_gateway).manage)}>{t("obRG6Y")}</Button>;
  if (view.offer === "churn-offer") return <Button variant="expressive" icon={NitroWheelIcon} disabled={busy} onClick={actions.claimDiscount}>{t("XIVblY", { percent: view.percent })}</Button>;
  if (view.canceled) return primary("lTCb0c", actions.resubscribe, true);
  const { warning } = view;
  const showPayment = () => document.getElementById("nitro-payment")?.scrollIntoView({ block: "center" });
  if (warning?.kind === "no-method" || warning?.kind === "expired") return <>{primary("7vRj5F", actions.payInvoice ?? showPayment)}{secondary("ETE/oC", actions.cancel)}</>;
  switch (subscription.status) {
    case SubscriptionStatus.PAST_DUE: return <><Button variant="expressive" icon={NitroWheelIcon} disabled={busy || !actions.payInvoice} onClick={actions.payInvoice}>{t("LvcUx4")}</Button>{secondary("ETE/oC", actions.cancel)}</>;
    case SubscriptionStatus.BILLING_RETRY: return secondary("ETE/oC", actions.cancel);
    case SubscriptionStatus.PAUSE_PENDING: return <>{primary("TgV5Qf", actions.resume)}{secondary("cM1H0K", actions.cancel)}</>;
    case SubscriptionStatus.PAUSED: if (!pausedForCredit(subscription)) return <>{primary("zpi5pg", actions.resume, true)}{secondary(availablePauses(subscription).length ? "jNHWt6" : "cM1H0K", actions.pause)}</>; break;
    case SubscriptionStatus.UNPAID: case SubscriptionStatus.ACCOUNT_HOLD: return null;
  }
  const blocked = switchBlocked(subscription), upgradable = ["basic", "classic"].includes(planTier(subscription) ?? "");
  const change = <Button variant="overlay-primary" icon={upgradable ? NitroWheelIcon : undefined} disabled={!!blocked || busy} onClick={actions.switchPlan}>{t("dylp/7")}</Button>;
  return <>{blocked?.reason ? <Tooltip text={t(blocked.reason)}><span>{change}</span></Tooltip> : change}{secondary("ETE/oC", actions.cancel)}</>;
}

function Card({ tier, text, image, quiet, critical, badge, children }: { tier: string; text: CardText; image?: string; quiet?: boolean; critical?: boolean; badge?: string; children: ReactNode }) {
  return <section className="refreshedNitro" data-quiet={quiet || undefined}>
    <header><Text tag="span" variant="nitro-xs" color="text-strong">{tier}</Text>{badge && <Text tag="span" variant="body-xs/semibold" color="none" className="refreshedNitroBadge">{badge}</Text>}
      {text.expiry && <Text variant="body-sm/medium">{text.expiry}</Text>}</header>
    <div className="refreshedNitroBody"><div>
      <Heading variant="heading-xl/semibold">{quiet && <CircleErrorIcon size="md" color={critical ? "var(--icon-feedback-critical)" : "var(--icon-default)"} />}{text.title}</Heading>
      {text.description && <Text variant="body-md/medium">{text.description}</Text>}
      <div className="refreshedNitroButtons">{children}</div></div>
      {!quiet && <img src={image} alt="" />}</div>
  </section>;
}

function Body({ session, membership, primary, reload }: { session: PrivatePanelSession; membership: NitroMembership; primary: boolean; reload(): void }) {
  const actions = useNitroActions(session, membership, reload);
  const user = useCurrentUser(), freePremium = hasFreePremium(user);
  const stored = useStartupFacts((state) => state.premiumOffer);
  const offer = primary && user ? activeOffer(stored, user.id).discount : undefined;
  const ready = offer && { discountId: offer.discount_id, percent: Number(offer.discount.amount), months: offer.discount.user_usage_limit_interval_count };
  const { subscription, renewalWithCredit, openInvoice, sources } = membership;
  const view = refreshedView(membership, { primary, freePremium, ready });
  const text = cardText(membership, view, freePremium, actions.payInvoice, offer?.expires_at);
  if (view.next && !externalSubscription(subscription.payment_gateway)) text.description = <>{text.description} {tx("mGezoP", {
    keepPlan: (children, key) => <Anchor key={key} onClick={actions.cancelPlanChange}>{children}</Anchor> })}</>;
  const quiet = view.variant === "warning" || view.variant === "ending" || view.variant === "duplicate";
  const pausing = view.paused || view.pausing;
  return <div className="nitroMembership">
    <Card tier={t(tierNames[planTier(subscription) ?? "nitro"])} text={text} quiet={quiet} critical={!pausing} badge={view.offer === "discount" ? t("v5WSns", { percent: view.percent }) : undefined}
      image={view.offer === "discount" || view.offer === "referral-discount" ? images.discount : view.offer ? images.offer : images.plain}>
      <Buttons subscription={subscription} view={view} actions={actions} /></Card>
    <BoostRow membership={membership} reload={reload} />
    {actions.error && <Text role="alert" variant="body-sm/normal">{actions.error}</Text>}
    <Heading variant="heading-lg/semibold">{t(subscription.status === SubscriptionStatus.ACCOUNT_HOLD ? refreshed("/gs+Pz", "jttrNh") : "Sb6wI1")}</Heading>
    <div className="refreshedDetails">
      <div><Heading level={3} variant="heading-sm/semibold">{t("KXQjfc")}</Heading><Text variant="body-sm/normal">{view.warning ? warningText(view.warning, actions.payInvoice).description :
        billingInformation({ subscription, renewal: renewalWithCredit, openInvoice, sourceType: sources.find((row) => row.id === subscription.payment_source_id)?.type })}</Text></div>
      <div id={primary ? "nitro-payment" : undefined}><NitroPayment session={session} membership={membership} reload={reload} onPay={actions.payInvoice} /></div>
    </div>
    {actions.dialog}
  </div>;
}

function trialLength(credit: TrialCredit) {
  let minutes = Math.max(1, (credit.end - credit.start) / 60_000);
  minutes = minutes >= 60 ? Math.round(minutes / 60) * 60 : Math.round(minutes);
  if (minutes % 10_080 === 0) return t("EmoBD2", { weeks: minutes / 10_080 });
  if (minutes % 1440 === 0) return t("k2UNz+", { days: minutes / 1440 });
  return minutes % 60 === 0 ? t("xCjYxK", { hours: minutes / 60 }) : t("iXLF9W", { minutes });
}

export interface TrialCredit { start: number; end: number }
function Unsubscribed({ credit }: { credit?: TrialCredit }) {
  const trial = onReverseTrial(useCurrentUser());
  const text: CardText = trial ? { title: t("4DlMr1"), description: credit && t("1xXyBR", { duration: trialLength(credit) }), expiry: credit && t("NDI1Xx", { date: new Date(credit.end) }) } :
    { title: t("UU5vc8"), description: t("BsiPak") };
  return <Card tier={t(trial ? "lG6a5x" : "hIVbiP")} text={text} image={trial ? images.offer : images.none}>
    <Button variant="expressive" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("YScQSF")}</Button>
    <Button variant="secondary" onClick={() => { closeSettings(); navigate("/store"); }}>{t("0Q61kF")}</Button>
  </Card>;
}

export function RefreshedMembershipSection({ session, subscriptions, credit, reload }: {
  session: PrivatePanelSession; subscriptions: readonly NitroSubscription[]; credit?: TrialCredit; reload(): void;
}) {
  const rows = useMemo(() => subscriptions.filter((row) => row.status !== SubscriptionStatus.UNPAID), [subscriptions]);
  const legacy = (row: NitroSubscription) => { const item = planItem(row); return !item || isSquadPlan(item.plan_id); };
  const [main, ...others] = rows;
  if (main && legacy(main)) return <NitroMembershipSection session={session} subscriptions={subscriptions} reload={reload} />;
  return <Category title={t(refreshed("/gs+Pz", "jttrNh"))} subtitle={t("D8UpUo")}>
    {others.length > 0 && others.every(legacy) && <div role="alert"><Text variant="body-sm/normal">{duplicateText()}</Text></div>}
    {main ? <Membership session={session} subscription={main}>
      {(membership) => <Body session={session} membership={membership} primary reload={reload} />}
    </Membership> : <Unsubscribed credit={credit} />}
    {others.map((row) => legacy(row) ? <NitroMembershipSection key={row.id} session={session} subscriptions={[row]} reload={reload} /> :
      <Membership key={row.id} session={session} subscription={row}>
        {(membership) => <Body session={session} membership={membership} primary={false} reload={reload} />}
      </Membership>)}
  </Category>;
}
