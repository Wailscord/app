import { useEffect, useId, useState, type ReactNode } from "react";
import { Button, Heading, Modal, Spinner, Text, Tooltip } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { ArrowSmallUpIcon, ChevronSmallDownIcon, ChevronSmallRightIcon, CircleInformationIcon } from "@/icons";
import { navigate } from "@/router";
import { useGuild } from "@/stores/guild";
import { showReturnNotice } from "@/stores/returnNotice";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { assetURL } from "@/utils/cdn";
import { monetizationEnabled } from "@/utils/monetizationEnabled";
import { openModal } from "@/views/menus/shared";
import { AddPaymentSource } from "../billing/AddPaymentSource";
import { billingMoney, externalSubscription, type PaymentSource } from "../billing/data";
import { useBillingError } from "../billing/BillingNotice";
import { PaymentMethodSelect } from "../billing/PaymentMethodSelect";
import { PendingRoleChange } from "../roleSubscriptions";
import { cancelRoleMembership, changeRolePayment, loadRoleMembership, restartRoleMembership, type RoleMembership } from "./roleMembershipData";
import { ServerIcon } from "./ServerIcon";
import { closeSettings, openSettings } from "./store";
import { Category, LabeledSection } from "./ui";
import "./roleMemberships.css";

const shortDate = (value: string) => new Intl.DateTimeFormat(getLocale(), { month: "numeric", day: "numeric", year: "2-digit" }).format(new Date(value));
type Page = { session: PrivatePanelSession; reload(): void };

interface SummaryProps { kind: "server" | "app"; title: string; description: string; image: string; text: ReactNode; label: string; manage(): void }

export function MembershipSummary({ kind, title, description, image, text, label, manage }: SummaryProps) {
  return <section>
    <SubscriptionHeading title={title} description={description} />
    <div className="membershipSummary" data-kind={kind}>
      <img src={assetURL(image)} alt="" />
      <div>
        <Heading variant="heading-xl/semibold" color="currentColor">{title}</Heading>
        <Text color="currentColor">{text}</Text>
      </div>
      <Button size="small" variant="overlay-primary" onClick={manage}>{label}</Button>
    </div>
  </section>;
}

export function SubscriptionHeading({ title, description }: { title: string; description: ReactNode }) {
  return <div className="subscriptionHeading"><Heading variant="heading-sm/semibold">{title}</Heading><Text>{description}</Text></div>;
}

export function RoleMembershipSummary({ count, manage }: { count: number; manage(): void }) {
  return <MembershipSummary kind="server" title={t("KzCF/6")} description={t("3D7qCu")} image="5a420feed295b595.svg"
    text={tx("m+pcOO", { numSubscriptions: count })} label={t("3a8Xxj")} manage={manage} />;
}

function Badge({ tone, text, tooltip }: { tone: "critical" | "primary" | "warning" | "secondary"; text: string; tooltip?: string }) {
  const badge = <Text tag="span" variant="body-xs/semibold" color="none" className="roleMembershipBadge" data-tone={tone}>{text}</Text>;
  return tooltip ? <Tooltip text={tooltip}>{badge}</Tooltip> : badge;
}

function Status({ membership: { subscription } }: { membership: RoleMembership }) {
  const trial = !!subscription.trial_ends_at && Date.parse(subscription.trial_ends_at) > Date.now();
  return <>
    {subscription.status === 3 ? <Badge tone="critical" text={t("7uFZGt")} /> : trial ? <Badge tone="primary" text={t("6anton")} /> :
      subscription.status === 2 && <Badge tone="warning" text={t("NrRwIl")} tooltip={t("eSuJE2")} />}
    {externalSubscription(subscription.payment_gateway) && <Badge tone="secondary" text={t("sBl3X/")} tooltip={t("nv1IqK")} />}
  </>;
}

function CancelMembership({ session, membership, reload, close }: Page & { membership: RoleMembership; close(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError, content] = useBillingError();
  const { listing: { role_benefits: { benefits } }, subscription } = membership;
  const date = new Intl.DateTimeFormat(getLocale(), { dateStyle: "long" }).format(new Date(subscription.current_period_end));
  const confirm = async () => {
    setBusy(true); setError("");
    try { await cancelRoleMembership(session, membership); close(); reload(); }
    catch (reason) { setError(reason); }
    finally { setBusy(false); }
  };
  return <Modal title={t("O6l5tM")} subtitle={t("KsMRP5", { numChannels: benefits.filter((benefit) => benefit.ref_type === 1).length,
    numAdditionalBenefits: benefits.filter((benefit) => benefit.ref_type === 2).length, subscriptionEndDate: date })} onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("EP6EPb")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void confirm()}>{t("F6lUDF")}</Button></>}>
    {error && <div role="alert" className="subscriptionCheckoutError">{content}</div>}
  </Modal>;
}

function Restarted({ close }: { close(): void }) {
  return <Modal title={t("oPV2cy")} onClose={close} footer={<Button onClick={close}>{t("NX+WJN")}</Button>}><Text>{t("DdRizV")}</Text></Modal>;
}

interface PaymentMethodProps extends Page { current?: string | null; change(source: PaymentSource): Promise<unknown> }

export function PaymentMethod({ session, current, change, reload }: PaymentMethodProps) {
  const [sources, setSources] = useState<PaymentSource[]>();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError, content] = useBillingError();
  useEffect(() => {
    let active = true;
    session.request<PaymentSource[]>("GET", "/users/@me/billing/payment-sources").then((rows) => { if (active) setSources(rows.filter((row) => !row.invalid)); },
      (reason: unknown) => { if (active) setError(reason); });
    return () => { active = false; };
  }, [session, setError]);
  const choose = async (source: PaymentSource) => {
    setBusy(true); setError("");
    try { await change(source); setAdding(false); reload(); }
    catch (reason) { setError(reason); }
    finally { setBusy(false); }
  };
  if (!sources) return error ? <div role="alert">{content}</div> : <Spinner />;
  return <div className="roleMembershipPayment">
    <PaymentMethodSelect label={t("wmMFvA")} sources={sources} value={current} disabled={busy} onAdd={() => setAdding(true)}
      onChange={(id) => { const source = sources.find((row) => row.id === id); if (source && id !== current) void choose(source); }} />
    {error && <div role="alert" className="subscriptionCheckoutError">{content}</div>}
    {adding && <Modal title={t("CpOiEO")} onClose={() => setAdding(false)} dismissable={!busy}>
      <AddPaymentSource checkout={{ guildId: null, account: session.account }} busy={busy} onBusyChange={setBusy} onCancel={() => setAdding(false)} onSaved={choose} />
    </Modal>}
  </div>;
}

function Fact({ label, value, tooltip }: { label: string; value: ReactNode; tooltip?: string }) {
  return <div><dt>{label}{tooltip && <Tooltip text={tooltip}><span className="roleMembershipHint"><CircleInformationIcon size="xs" /></span></Tooltip>}</dt><dd>{value}</dd></div>;
}

function Actions({ session, membership, reload, canceled, trial, leave }: Page & { membership: RoleMembership; canceled: boolean; trial: boolean; leave?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError, content] = useBillingError();
  if (canceled && (trial || !leave)) return null;
  const restart = async () => {
    setBusy(true); setError("");
    try {
      await restartRoleMembership(session, membership);
      openModal((close) => <Restarted close={close} />);
      reload();
    } catch (reason) { setError(reason); } finally { setBusy(false); }
  };
  return <div className="roleMembershipManage">
    <Text variant="body-md/medium" color="text-strong">{t("4neDM+")}</Text>
    {canceled ? <Button submitting={busy} onClick={() => void restart()}>{t("y3mAE4")}</Button> : <div className="roleMembershipRows">
      {!trial && leave && <button type="button" role="link" onClick={leave}><span>{t("FRbWR8")}</span><ChevronSmallRightIcon size="md" color="currentColor" /></button>}
      <button type="button" onClick={() => openModal((close) => <CancelMembership session={session} membership={membership} reload={reload} close={close} />)}>
        <span>{t("Dx0lF7")}</span><ChevronSmallRightIcon size="md" color="currentColor" /></button>
    </div>}
    {error && <div role="alert" className="subscriptionCheckoutError">{content}</div>}
  </div>;
}

function chooseTier(guildId: string) {
  closeSettings();
  navigate(`/channels/${guildId}/role-subscriptions`);
  showReturnNotice("DvbaM4", () => openSettings("subscriptions", { serverMemberships: true }));
}

function MembershipCard({ session, membership, reload }: Page & { membership: RoleMembership }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { subscription, listing, group } = membership;
  const guild = useGuild(group.guild_id);
  const canceled = subscription.status === 3, trial = !!subscription.trial_ends_at && Date.parse(subscription.trial_ends_at) > Date.now();
  const external = externalSubscription(subscription.payment_gateway);
  const plan = listing.subscription_plans.find((row) => row.id === subscription.items[0].plan_id);
  return <section className="roleMembership">
    <button type="button" className="roleMembershipHeader wc-focus-ring" aria-label={t("e5eQOy")} aria-describedby={`${id}-name`} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      {guild && <ServerIcon id={guild.id} size={40} />}
      <span id={`${id}-name`}><Text tag="span" variant="body-md/medium" color="text-strong">{guild?.name ?? t("He+cmd")}</Text>
        <span className="roleMembershipTier"><Text tag="span" variant="body-sm/normal">{listing.name}</Text><Status membership={membership} /></span></span>
      <ChevronSmallDownIcon size="md" className={open ? "roleMembershipOpen" : undefined} />
    </button>
    {open && <div id={id} className="roleMembershipBody">
      {guild && <PendingRoleChange active={subscription} group={group} account={session.account} guildId={guild.id} reload={reload} />}
      <dl><Fact label={t(canceled ? "UAfot2" : "CVjLcM")} value={shortDate(subscription.current_period_end)} />
        <Fact label={t("dltUMH")} value={plan && billingMoney(plan.price, plan.currency)} tooltip={trial ? t("/q6fpa") : undefined} />
        <Fact label={t("AOcwWB")} value={shortDate(subscription.created_at ?? subscription.current_period_start)} /></dl>
      {!canceled && !external && <PaymentMethod session={session} current={subscription.payment_source_id} change={(source) => changeRolePayment(session, membership, source)} reload={reload} />}
      {!listing.soft_deleted && guild && !external && <Actions session={session} membership={membership} reload={reload} canceled={canceled} trial={trial}
        leave={monetizationEnabled(guild) ? () => chooseTier(guild.id) : undefined} />}
    </div>}
  </section>;
}

export function RoleMemberships({ session, subscriptions, back, reload }: Page & { subscriptions: readonly RoleMembership["subscription"][]; back(): void }) {
  const [rows, setRows] = useState<RoleMembership[]>();
  useEffect(() => {
    let active = true;
    void Promise.all(subscriptions.map((subscription) => loadRoleMembership(session, subscription).catch(() => undefined))).then((loaded) => {
      if (active) setRows(loaded.filter((row) => row !== undefined));
    });
    return () => { active = false; };
  }, [session, subscriptions]);
  return <Category><div className="roleMemberships">
    <Button className="roleMembershipBack" variant="secondary" icon={ArrowSmallUpIcon} onClick={back}>{t("hqyhKQ")}</Button>
    <LabeledSection label={t("KzCF/6")} description={t("Y+ucR7")}>
      {rows ? rows.map((row) => <MembershipCard key={row.subscription.id} session={session} membership={row} reload={reload} />) : <Spinner />}
    </LabeledSection>
  </div></Category>;
}
