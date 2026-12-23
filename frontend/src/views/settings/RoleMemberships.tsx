import { useEffect, useId, useState, type ReactNode } from "react";
import { Button, Heading, Modal, Select, Spinner, Text, Tooltip } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { ArrowSmallUpIcon, ChevronSmallDownIcon, CircleInformationIcon } from "@/icons";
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
import { paymentSourceLabel } from "../billing/PaymentSourceSummary";
import { PendingRoleChange } from "../roleSubscriptions";
import { cancelRoleMembership, changeRolePayment, loadRoleMembership, restartRoleMembership, type RoleMembership } from "./roleMembershipData";
import { ServerIcon } from "./ServerIcon";
import { closeSettings, openSettings } from "./store";
import { Category, ControlItem } from "./ui";
import "./roleMemberships.css";

const shortDate = (value: string) => new Intl.DateTimeFormat(getLocale(), { month: "numeric", day: "numeric", year: "2-digit" }).format(new Date(value));
type Page = { session: PrivatePanelSession; reload(): void };

export function RoleMembershipSummary({ count, manage }: { count: number; manage(): void }) {
  return <Category title={t("KzCF/6")} subtitle={t("3D7qCu")}>
    <div className="appBillingHeader"><div className="appBillingHeading"><img width={56} height={56} src={assetURL("5a420feed295b595.svg")} alt="" />
      <div><Heading variant="heading-xl/semibold">{t("KzCF/6")}</Heading><Text variant="body-md/normal">{tx("m+pcOO", { numSubscriptions: count })}</Text></div></div>
      <Button size="small" variant="secondary" onClick={manage}>{t("3a8Xxj")}</Button></div>
  </Category>;
}

function Badge({ tone, text, tooltip }: { tone: string; text: string; tooltip?: string }) {
  const badge = <span className="roleMembershipBadge" data-tone={tone}>{text}</span>;
  return tooltip ? <Tooltip text={tooltip}>{badge}</Tooltip> : badge;
}

function Status({ membership: { subscription } }: { membership: RoleMembership }) {
  const trial = !!subscription.trial_ends_at && Date.parse(subscription.trial_ends_at) > Date.now();
  return <>
    {subscription.status === 3 ? <Badge tone="critical" text={t("7uFZGt")} /> : trial ? <Badge tone="brand" text={t("6anton")} /> :
      subscription.status === 2 && <Badge tone="warning" text={t("NrRwIl")} tooltip={t("eSuJE2")} />}
    {externalSubscription(subscription.payment_gateway) && <Badge tone="neutral" text={t("sBl3X/")} tooltip={t("nv1IqK")} />}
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
  return <Modal title={t("O6l5tM")} onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("EP6EPb")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void confirm()}>{t("F6lUDF")}</Button></>}>
    <Text>{t("KsMRP5", { numChannels: benefits.filter((benefit) => benefit.ref_type === 1).length,
      numAdditionalBenefits: benefits.filter((benefit) => benefit.ref_type === 2).length, subscriptionEndDate: date })}</Text>
    {error && <div role="alert" className="subscriptionCheckoutError">{content}</div>}
  </Modal>;
}

function Restarted({ close }: { close(): void }) {
  return <Modal title={t("oPV2cy")} onClose={close} footer={<Button onClick={close}>{t("NX+WJN")}</Button>}><Text>{t("DdRizV")}</Text></Modal>;
}

function PaymentMethod({ session, membership, reload }: Page & { membership: RoleMembership }) {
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
    try { await changeRolePayment(session, membership, source); setAdding(false); reload(); }
    catch (reason) { setError(reason); }
    finally { setBusy(false); }
  };
  if (!sources) return error ? <div role="alert">{content}</div> : <Spinner />;
  return <div className="roleMembershipPayment">
    <Text variant="body-md/medium" color="text-strong">{t("wmMFvA")}</Text>
    <div>{!!sources.length && <Select fullWidth aria-label={t("wmMFvA")} placeholder={t("iA5vA1")} value={membership.subscription.payment_source_id ?? undefined} disabled={busy}
      options={sources.map((source) => ({ value: source.id, label: paymentSourceLabel(source) }))}
      onChange={(id) => { const source = sources.find((row) => row.id === id); if (source && id !== membership.subscription.payment_source_id) void choose(source); }} />}
      <Button variant="secondary" size="small" disabled={busy} onClick={() => setAdding(true)}>{t("CpOiEO")}</Button></div>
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
    {canceled ? <Button submitting={busy} onClick={() => void restart()}>{t("y3mAE4")}</Button> : <div>
      {!trial && leave && <ControlItem role="link" title={t("FRbWR8")} onClick={leave} />}
      <ControlItem title={t("Dx0lF7")} onClick={() => openModal((close) => <CancelMembership session={session} membership={membership} reload={reload} close={close} />)} />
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
      {!canceled && !external && <PaymentMethod session={session} membership={membership} reload={reload} />}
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
  return <>
    <Button className="roleMembershipBack" size="small" variant="secondary" icon={ArrowSmallUpIcon} onClick={back}>{t("hqyhKQ")}</Button>
    <Category title={t("KzCF/6")} subtitle={t("Y+ucR7")}>
      {rows ? rows.map((row) => <MembershipCard key={row.subscription.id} session={session} membership={row} reload={reload} />) : <Spinner />}
    </Category>
  </>;
}
