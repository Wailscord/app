import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Anchor, Button, Heading, Modal, Spinner, Text, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t, tx, type MessageKey } from "@/i18n";
import { BoostGemIcon, CircleErrorIcon } from "@/icons";
import { api } from "@/stores/actions/messages";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { refreshed } from "@/stores/copyRefresh";
import { useCurrentUser } from "@/stores/user";
import { externalSubscription } from "@/views/billing/data";
import { prepaidSource } from "@/views/billing/planNames";
import { boostQuantity } from "@/views/guildSpace/boosts/policy";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { onReverseTrial } from "@/views/settings/nitroCreditAccess";
import { openSettings } from "@/views/settings/store";
import { LabeledSection } from "@/views/settings/ui";
import { useNitroActions } from "./actions";
import { useAction } from "./CancelFlow";
import { boostUnitPrice, loadNitroMembership, pricedPlan, type NitroMembership } from "./data";
import { availablePauses, boostOnly, boostsCanceled, gatewayLinks, isCanceled, isSquadPlan, pausedForCredit, pendingPlanName, planItem, planTier, SubscriptionStatus,
  switchBlocked, tierNames, type NitroSubscription } from "./model";
import { NitroPayment } from "./NitroPayment";
import { billingInformation, boostDescription, planDescription } from "./text";
import "./nitroSubscription.css";

const DAY = 86_400_000;
const duplicateHelp = "https://support.discord.com/hc/articles/115000435108";
const shown = new Set<number>([SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE, SubscriptionStatus.CANCELED, SubscriptionStatus.ACCOUNT_HOLD,
  SubscriptionStatus.BILLING_RETRY, SubscriptionStatus.PAUSED, SubscriptionStatus.PAUSE_PENDING, SubscriptionStatus.UNPAID]);
type Actions = ReturnType<typeof useNitroActions>;

function SwitchPlans({ subscription, actions }: { subscription: NitroSubscription; actions: Actions }) {
  const blocked = switchBlocked(subscription);
  const button = <Button variant="overlay-primary" disabled={blocked !== undefined || actions.busy} onClick={actions.switchPlan}>{t("dylp/7")}</Button>;
  return blocked?.reason ? <Tooltip text={t(blocked.reason)}><span>{button}</span></Tooltip> : button;
}

function CardButtons({ subscription, actions }: { subscription: NitroSubscription; actions: Actions }) {
  const { busy } = actions;
  const button = (key: MessageKey, onClick: () => void, variant: "overlay-primary" | "overlay-secondary" = "overlay-primary") =>
    <Button size="small" variant={variant} disabled={busy} onClick={onClick}>{t(key)}</Button>;
  if (externalSubscription(subscription.payment_gateway)) return <Button size="small" variant="overlay-primary" onClick={() => void Browser.OpenURL(gatewayLinks(subscription.payment_gateway).manage)}>{t("obRG6Y")}</Button>;
  if (isCanceled(subscription)) return button("iIvF2z", actions.resubscribe);
  const paused = subscription.status === SubscriptionStatus.PAUSED && !pausedForCredit(subscription);
  if (subscription.status === SubscriptionStatus.BILLING_RETRY) return button("ETE/oC", actions.cancel);
  if (subscription.status === SubscriptionStatus.PAUSE_PENDING) return <>{button("cM1H0K", actions.cancel, "overlay-secondary")}{button("TgV5Qf", actions.resume)}</>;
  if (paused) return <>{button(availablePauses(subscription).length ? "jNHWt6" : "cM1H0K", actions.pause, "overlay-secondary")}{button("zpi5pg", actions.resume)}</>;
  if (subscription.status === SubscriptionStatus.UNPAID || subscription.status === SubscriptionStatus.ACCOUNT_HOLD) return null;
  return <>{button("ETE/oC", actions.cancel, "overlay-secondary")}
    {subscription.status === SubscriptionStatus.PAST_DUE ? <Button size="small" variant="expressive" disabled={busy || !actions.payInvoice} onClick={actions.payInvoice}>{t("LvcUx4")}</Button> :
      <SwitchPlans subscription={subscription} actions={actions} />}</>;
}

function NitroCard({ membership, actions }: { membership: NitroMembership; actions: Actions }) {
  const { subscription, renewal, renewalWithCredit, discount } = membership;
  const user = useCurrentUser(), tier = planTier(subscription) ?? "nitro";
  const quiet = subscription.status !== SubscriptionStatus.ACTIVE && !pausedForCredit(subscription);
  const freePremium = user?.premium_type != null && user.premium_type > 0 && subscription.payment_source_id == null && renewal.total === 0;
  return <section className="nitroCard" data-tier={tier} data-quiet={quiet || isCanceled(subscription) || undefined}>
    <div className="nitroCardText">
      <div className="nitroCardTitle"><Heading variant="heading-lg/semibold">{t(tierNames[tier])}</Heading>
        {discount && <Text tag="span" variant="body-xs/semibold" color="none">{t("iiLbvu", { percent: discount.percent })}</Text>}</div>
      <Text variant="body-md/normal">{planDescription({ subscription, plan: pricedPlan(membership) ?? membership.plan, renewal, discount, freePremium,
        coveredByCredit: renewalWithCredit.subtotal === 0 })}</Text>
    </div>
    <div className="nitroCardButtons"><CardButtons subscription={subscription} actions={actions} /></div>
  </section>;
}

function EndBoosts({ subscription, close }: { subscription: NitroSubscription; close(changed: boolean): void }) {
  const { busy, error, run } = useAction();
  return <Modal title={t("LZunzZ")} subtitle={t("FClXh9")} onClose={() => close(false)} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={() => close(false)}>{t("oEAioF")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void run(async () => { await api("DELETE", `/users/@me/billing/subscriptions/${subscription.id}`); close(true); })}>{t("cY+Oob")}</Button>
  </>}>{error && <InlineNotice type="critical" role="alert">{t("5mlOCW")}</InlineNotice>}</Modal>;
}

const unpaidStatuses: readonly number[] = [SubscriptionStatus.PAST_DUE, SubscriptionStatus.ACCOUNT_HOLD, SubscriptionStatus.BILLING_RETRY];
export function BoostRow({ membership, reload }: { membership: NitroMembership; reload(): void }) {
  const [ending, setEnding] = useState(false);
  const { subscription, plan, renewal } = membership;
  if (!boostQuantity(subscription.items)) return null;
  const cancelable = boostOnly(subscription) && !boostsCanceled(subscription) && unpaidStatuses.includes(subscription.status);
  return <section className="nitroBoostRow">
    <div><BoostGemIcon size="md" color="var(--guild-boosting-pink)" /><Text variant="body-md/normal">{boostDescription({ subscription, plan, renewal, unitPrice: boostUnitPrice(membership) })}</Text></div>
    <div>{cancelable && <Button size="small" variant="secondary" onClick={() => setEnding(true)}>{t("ETE/oC")}</Button>}
      <Button size="small" variant="secondary" onClick={() => openSettings("server-boost")}>{t("NQ5g/U")}</Button></div>
    {ending && <EndBoosts subscription={subscription} close={(changed) => { setEnding(false); if (changed) reload(); }} />}
  </section>;
}

function Notice({ tone, children }: { tone: "warning" | "critical"; children: ReactNode }) {
  return <div className="nitroPending" role="status"><div><CircleErrorIcon size="sm" color={`var(--icon-feedback-${tone})`} /><Text variant="body-sm/normal">{children}</Text></div></div>;
}

function PaymentNotices({ membership, pay }: { membership: NitroMembership; pay?: () => void }) {
  const { subscription, renewalWithCredit, sources } = membership;
  if (externalSubscription(subscription.payment_gateway)) return null;
  const pastDue = subscription.status === SubscriptionStatus.PAST_DUE;
  const source = sources.find((row) => row.id === subscription.payment_source_id);
  const daysLeft = Math.trunc((Date.parse(subscription.current_period_end) - Date.now()) / DAY);
  const daysPastDue = Math.trunc((Date.now() - Date.parse(subscription.current_period_start)) / DAY);
  return <>
    {!subscription.payment_source_id && renewalWithCredit.total > 0 && (daysLeft <= 7 || pastDue) && <Notice tone="warning">{t("xFHEMa")}</Notice>}
    {source?.invalid && pastDue && <Notice tone="critical">{t("j+nuQZ")}</Notice>}
    {pastDue && prepaidSource(source?.type) && <Notice tone="warning">{tx("0nbf/G", { daysPastDue,
      $link: (children, key) => <Anchor key={key} onClick={pay ?? openNitroPurchase}>{children}</Anchor> })}</Notice>}
  </>;
}

function MembershipBody({ session, membership, reload }: { session: PrivatePanelSession; membership: NitroMembership; reload(): void }) {
  const { subscription, renewalWithCredit, openInvoice, sources } = membership;
  const actions = useNitroActions(session, membership, reload);
  const lent = onReverseTrial(useCurrentUser());
  const next = pendingPlanName(subscription), current = planItem(subscription)?.plan_id;
  const source = sources.find((row) => row.id === subscription.payment_source_id);
  return <div className="nitroMembership">
    <PaymentNotices membership={membership} pay={actions.payInvoice} />
    {next && <div className="nitroPending"><div><CircleErrorIcon size="sm" color="var(--icon-feedback-warning)" />
      <Text variant="body-md/normal">{tx("ar1cPl", { planName: next, date: new Date(subscription.current_period_end) })}</Text></div>
      {!externalSubscription(subscription.payment_gateway) && <Button size="small" variant="secondary" onClick={actions.cancelPlanChange}>{t("ETE/oC")}</Button>}</div>}
    {current && !isSquadPlan(current) && <NitroCard membership={membership} actions={actions} />}
    <BoostRow membership={membership} reload={reload} />
    {actions.error && <Text role="alert" variant="body-sm/normal">{actions.error}</Text>}
    <div className="nitroBilling">
      <div><Heading level={3} variant="heading-sm/semibold">{t("KXQjfc")}</Heading><Text variant="body-md/normal" color="text-subtle">{billingInformation({ subscription, renewal: renewalWithCredit, openInvoice, sourceType: source?.type, lent })}</Text></div>
      <NitroPayment session={session} membership={membership} reload={reload} onPay={actions.payInvoice} />
    </div>
    {actions.dialog}
  </div>;
}

export function Membership({ session, subscription, children }: { session: PrivatePanelSession; subscription: NitroSubscription; children(membership: NitroMembership): ReactNode }) {
  const [membership, setMembership] = useState<NitroMembership | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setMembership(undefined);
    loadNitroMembership(session, subscription).then((value) => { if (active) setMembership(value); }, () => { if (active) setMembership(null); });
    return () => { active = false; };
  }, [session, subscription, attempt]);
  if (membership === undefined) return <Spinner aria-label={t("pfChQr")} />;
  if (!membership) return <div className="billingFeedback" role="alert">{t("5mlOCW")}<Button size="small" variant="secondary" onClick={() => setAttempt(attempt + 1)}>{t("5911Lb")}</Button></div>;
  return children(membership);
}

export function NitroMembershipSection({ session, subscriptions, reload }: { session: PrivatePanelSession; subscriptions: readonly NitroSubscription[]; reload(): void }) {
  const [main, ...duplicates] = useMemo(() => subscriptions.filter((row) => shown.has(row.status)), [subscriptions]);
  if (!main) return null;
  const body = (membership: NitroMembership) => <MembershipBody session={session} membership={membership} reload={reload} />;
  return <>
    <LabeledSection label={t(refreshed("/gs+Pz", "jttrNh"))} description={t("D8UpUo")}>
      {duplicates.length > 0 && <Notice tone="critical">{tx("6eXiiC", { $link: (children, key) => <Anchor key={key} href={duplicateHelp}>{children}</Anchor> })}</Notice>}
      <Membership session={session} subscription={main}>{body}</Membership>
    </LabeledSection>
    {duplicates.map((row) => <LabeledSection key={row.id} label="Duplicate Subscriptions"><Membership session={session} subscription={row}>{body}</Membership></LabeledSection>)}
  </>;
}
