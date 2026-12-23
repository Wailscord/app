import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Anchor, Button, EmptyState, Heading, Modal, Select, Spinner, Text } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { ArrowSmallLeftIcon, ServerIcon, SubscriptionIcon, UserIcon } from "@/icons";
import { fetchSubscriptions, squadRole, type AppMembership } from "@/stores/actions/billing";
import { useCurrentUser } from "@/stores/user";
import { NitroMembershipSection } from "../nitroSubscription/NitroMembershipSection";
import { SquadMembership } from "./SquadMembership";
import { HostingMemberships } from "./HostingMemberships";
import { DiscordAPIError } from "@/stores/actions/messages";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { isJoinedGuild, useGuild } from "@/stores/guild";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { assetURL } from "@/utils/cdn";
import { formatDate } from "@/utils/dates";
import { AddPaymentSource } from "../billing/AddPaymentSource";
import { appChangeApplied, applyAppChange, managedApp, reviewAppChange, switchOptions, type AppChange, type ManagedApp } from "../billing/appManagement";
import { useBillingError } from "../billing/BillingNotice";
import { billingMoney, planRate } from "../billing/data";
import { AppIcon } from "../discoverApps/AppCard";
import AppSubscribe from "../discoverApps/AppSubscribe";
import { appSelection, type AppSelection } from "../discoverApps/subscription";
import type { DirectoryProduct } from "../discoverApps/storeData";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { NitroCredit, SubscriptionCredit, useNitroCredits } from "./NitroCredits";
import { partialNitro } from "./nitroCreditData";
import { useExperimentBucket } from "@/stores/experiments";
import { RefreshedMembershipSection } from "../nitroSubscription/RefreshedMembership";
import { RoleMemberships, RoleMembershipSummary } from "./RoleMemberships";
import { useSettingsModal } from "./store";
import { SubscriptionTerms } from "./SubscriptionTerms";
import { planItem } from "../nitroSubscription/model";
import { currencyOptions } from "../billing/currencies";
import { Category, ControlItem, Panel } from "./ui";

const date = (timestamp: number) => new Intl.DateTimeFormat(getLocale(), { dateStyle: "long" }).format(timestamp);
type Page = { session: PrivatePanelSession; reload(): void };

function Back({ title, back }: { title: string; back(): void }) {
  return <div className="appBillingHeading"><Button variant="icon-only" size="small" icon={ArrowSmallLeftIcon} aria-label={t("13/7kX")} onClick={back} />
    <Heading variant="heading-lg/semibold">{title}</Heading></div>;
}

function Benefits({ benefits }: Pick<ManagedApp, "benefits">) {
  return <ul className="appBillingBenefits">{benefits.map((benefit) => <li key={benefit.id}>
    <Text variant="body-sm/semibold" color="text-strong">{benefit.name}</Text>
    {benefit.description && <Text variant="body-sm/normal" color="text-muted">{benefit.description}</Text>}
  </li>)}</ul>;
}

function PlanChange({ session, row, change, guildName, close, reload }: Page & {
  row: ManagedApp; change: AppChange; guildName?: string; close(): void;
}) {
  const [review, setReview] = useState<Awaited<ReturnType<typeof reviewAppChange>>>();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [error, setError, errorContent] = useBillingError(undefined, reload);
  const active = useRef<AbortController | null>(null);
  const { target, app } = row;
  useLayoutEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    return () => controller.abort();
  }, []);
  useEffect(() => {
    let mounted = true;
    void reviewAppChange(session, row, change).then((result) => { if (mounted) setReview(result); }, (err) => { if (mounted) setError(err); });
    return () => { mounted = false; };
  }, [session, row, change]);
  const cancel = change.kind === "cancel", resume = change.kind === "resume";
  const done = () => { if (!busy) { if (resumed || pending) reload(); else close(); } };
  const confirm = async () => {
    if (!active.current || !review || busy) return;
    const { signal } = active.current;
    setBusy(true); setError("");
    try {
      const verified = pending ? await appChangeApplied(session, review) : await applyAppChange(session, review, setPending, signal);
      if (signal.aborted) return;
      if (!verified) { setError(t("TfxqUO")); return; }
      if (resume) setResumed(true); else reload();
    } catch (reason) {
      if (!pending && reason instanceof DiscordAPIError && reason.status >= 400 && reason.status < 500 && reason.status !== 408) setPending(false);
      setError(reason);
    } finally { setBusy(false); }
  };
  const title = resumed ? tx("wLFT6z", { tier: row.name }) : cancel ? t("CeCHk1") : resume ? t("QtMnkW") : change.kind === "source" ? t("SgX7Ra") : t("eZFTbu");
  const price = review?.price;
  const amount = price && billingMoney(price.total, price.currency);
  const source = change.kind === "source" && row.methods.find((item) => item.id === change.sourceId);
  return <Modal title={title} onClose={done} dismissable={!busy} className="appBillingConfirm" footer={resumed ?
    <Button onClick={done}>{t("JtWl+a")}</Button> : <>
      <Button variant="secondary" disabled={busy} onClick={done}>{t("cpT0Cq")}</Button>
      <Button variant={!pending && cancel ? "danger" : "brand"} submitting={busy} disabled={!review} onClick={() => void confirm()}>
        {pending ? t("w3ND8L") : cancel ? t("KSqyfW") : resume ? t("QtMnkW") : t("cY+Oob")}
      </Button>
    </>}>
    {resumed ? <Text>{tx("OsAK9h", { timestamp: new Date(target.end) })}</Text> : <>
      <div className="appBillingHeading"><AppIcon app={app} size={48} /><div><Heading variant="heading-md/semibold">{app.name}</Heading>
        <Text variant="body-sm/medium">{row.name}{guildName && <> · {guildName}</>}</Text></div></div>
      {cancel ? <><Text>{tx(!target.guildId ? "fZP9QD" : guildName ? "3LeWBF" : "8vum6M", {
        applicationName: app.name, guild: guildName, timestamp: new Date(target.end),
      })}</Text><Benefits benefits={row.benefits} /></> : price && <>
        {source && <Text>{source.last_4 ? `${source.brand ?? ""} ${t("QvBAQk", { last4: source.last_4 })}` : source.email ?? source.username ?? source.bank}</Text>}
        <Text>{t("Ms+6Zq")}: {date(target.end)}</Text>
        <Text>{t("KI7ERx")}: <strong>{amount}</strong> ({price.currency.toUpperCase()})</Text>
        {change.kind === "source" && price.currency !== target.currency && <Text>{tx("oZBduD", { newCurrencyAndPrice: amount,
          helpCenterLink: "https://support.discord.com/hc/articles/4407269525911", $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</Text>}
      </>}
      {!review && !error && <Spinner />}
      {error && <div role="alert" className="subscriptionCheckoutError">{errorContent}</div>}
    </>}
  </Modal>;
}

function useMembershipGuild(id: string | null) {
  const guild = useGuild(id);
  const visible = useAccess(() => id && isJoinedGuild(id) && canViewGuildContent(id));
  return visible ? guild : undefined;
}

function Scope({ guildId, name, plural }: { guildId: string | null; name?: string; plural?: boolean }) {
  return <span className="appBillingScope">{guildId ? <><ServerIcon size="xs" />{t(plural ? "46YF2D" : "QjL3vn")}{name && <> · {t("7ZD8p1", { guildName: name })}</>}</> :
    <><UserIcon size="xs" />{t(plural ? "fFyGiA" : "6anEVv")}</>}</span>;
}

function Clamped({ children }: { children?: string | null }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const text = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = text.current?.firstElementChild;
    if (!open && node) setLong(node.scrollHeight > node.clientHeight);
  }, [children, open]);
  if (!children?.trim()) return null;
  return <div ref={text}><Text variant="body-sm/medium" lineClamp={open ? undefined : 2}>{children}</Text>
    {long && <button type="button" className="appBillingMore wc-focus-ring" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Text tag="span" variant="body-sm/medium" color="text-brand">{t(open ? "JQX/Pb" : "Fbrd8J")}</Text></button>}</div>;
}

function SwitchPlan({ session, row, back, reload }: Page & { row: ManagedApp; back(): void }) {
  const [tiers, setTiers] = useState<DirectoryProduct[] | null>();
  const [order, setOrder] = useState<AppSelection>();
  const [info, setInfo] = useState(false);
  const { target } = row;
  const guild = useMembershipGuild(target.guildId);
  useEffect(() => {
    let mounted = true;
    void switchOptions(session, row).then((tiers) => { if (mounted) setTiers(tiers); }, () => { if (mounted) setTiers(null); });
    return () => { mounted = false; };
  }, [session, row]);
  const access = !target.guildId || guild;
  return <Category>
    <Back title={t("VFqtkP")} back={back} />
    <div className="appBillingHeading"><AppIcon app={row.app} size={48} /><div><Heading variant="heading-xl/semibold">{row.app.name}</Heading>
      <Scope plural guildId={target.guildId} name={guild?.name} /></div></div>
    <Text>{t("goe+hk")}</Text>
    {info && <><Text>{tx("Q8qJ+5")}</Text><Text>{tx("sqowYz")}</Text></>}
    <Button variant="secondary" size="small" aria-expanded={info} onClick={() => setInfo(!info)}>{t(info ? "1Rkq/E" : "WsTHkY")}</Button>
    {!access || tiers === null ? <Text role="alert">{t("teWe5G")}</Text> : !tiers ? <Spinner /> : tiers.map((tier) => {
      const current = tier.sku.id === row.tierId, upcoming = tier.sku.id === row.renewal?.sku_id;
      return <section className="appBillingCard" key={tier.sku.id}>
        <div className="appBillingHeader"><div><Heading variant="heading-sm/semibold">{tier.title}</Heading>
          <Text variant="body-sm/medium">{tier.plan && planRate(tier.plan)}</Text></div>
          {current ? <div><Text>{t("fHIpOY")}</Text>{row.renewal && <Text>{t("OQk+jr", { endDate: date(target.end) })}</Text>}</div> :
            upcoming ? <Text>{t("nn88hB", { startDate: date(target.end) })}</Text> :
            <Button size="small" disabled={tier.state !== "available"} onClick={() => setOrder(appSelection(tier, session.account, { ...target, assertCurrent: session.assertCurrent }))}>{t("+KwmBt")}</Button>}
        </div>
        <div className="appBillingBody"><Clamped>{tier.description}</Clamped><Benefits benefits={tier.benefits ?? []} /></div>
      </section>;
    })}
    {access && order && <AppSubscribe order={order} close={(complete) => { setOrder(undefined); if (complete) reload(); }} />}
  </Category>;
}

function Membership({ target, session, reload, choose }: Page & { target: AppMembership; choose(row: ManagedApp): void }) {
  const [row, setRow] = useState<ManagedApp | null>();
  const [change, setChange] = useState<AppChange>();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const guild = useMembershipGuild(target.guildId);
  const sandbox = useApplicationTestMode(() => row && isApplicationInTestMode(row.app.id));
  useEffect(() => {
    let active = true;
    void managedApp(session, target).then((value) => { if (active) setRow(value); }, () => { if (active) setRow(null); });
    return () => { active = false; };
  }, [session, target]);
  if (!row) return row === undefined ? <Spinner /> : <div className="billingFeedback" role="alert">
    {t("IIHUUF", { subscriptionId: target.id })} {tx("fh65ES", { helpLink: "https://support.discord.com/hc/en-us",
      $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}<Button variant="secondary" size="small" onClick={reload}>{t("w3ND8L")}</Button></div>;
  const canceled = target.status === 3 || row.retired, orphan = !!target.guildId && !guild;
  const canPay = !target.external && !row.retired && !orphan && !sandbox;
  const end = date(target.end), plan = row.plan;
  const price = row.price != null && row.priceCurrency ? billingMoney(row.price, row.priceCurrency) : billingMoney(plan.price, plan.currency);
  const displayPrice = row.price == null && plan.currency !== target.currency ? null : planRate(plan, price);
  return <section className="appBillingCard">
    <div className="appBillingHeader">
      <div className="appBillingHeading"><AppIcon app={row.app} size={40} /><div><Heading variant="heading-sm/semibold">{row.app.name}</Heading>
        <Text variant="body-sm/medium">{row.name}</Text></div></div>
      <div className="appBillingActions">
        {!target.external && (!canceled ? <Button variant="secondary" size="small" onClick={() => setChange({ kind: "cancel" })}>{t("E8G/tr")}</Button> :
          canPay && <Button variant="secondary" size="small" onClick={() => setChange({ kind: "resume" })}>{t("QtMnkW")}</Button>)}
        {!canceled && canPay && row.alternatives && <Button size="small" onClick={() => choose(row)}>{t("R74ZBR")}</Button>}
      </div>
    </div>
    <div className="appBillingBody">
      {canceled && <Text role="status">{t(row.retired ? "QOnM1y" : "HOaZu8", { subscriptionPeriodEnd: end })}</Text>}
      {orphan && !canceled && <Text role="status">{t("SmSP8Q")}</Text>}
      {target.status === 2 && <Text role="status" color="text-feedback-critical">{t("fvOqBo")}</Text>}
      {target.external && <Text>{t("cEMaCt")}</Text>}
      <dl><dt>{t("5D/KEH")}</dt><dd><Scope guildId={target.guildId} name={guild?.name} /></dd>
        {displayPrice && <><dt>{t("KI7ERx")}</dt><dd>{displayPrice}{row.price != null && row.priceCurrency === plan.currency && row.price !== plan.price &&
          <> <s title={t("6DoE57", { listPrice: billingMoney(plan.price, plan.currency) })}>{billingMoney(plan.price, plan.currency)}</s></>}</dd></>}
        <dt>{t("dnUzb6")}</dt><dd>{date(target.start)}</dd>
        <dt>{t(canceled ? "enxcAl" : row.renewal ? "hIhAM3" : "Ms+6Zq")}</dt><dd>{end}
          {row.renewal && <Text variant="body-sm/normal">{t("MCLbvj", { planName: row.renewal.name, price: planRate(row.renewal) })}</Text>}</dd></dl>
      {canPay && !canceled && <><div className="appBillingMethods">
        {!!row.methods.length && <label>{t("azZaZa")}<Select aria-label={t("azZaZa")} value={row.sourceId} placeholder={t("iA5vA1")}
          options={row.methods.map((item) => ({ value: item.id, disabled: item.disabled,
            label: item.last_4 ? `${item.brand ?? ""} ${t("QvBAQk", { last4: item.last_4 })}` : item.email ?? item.username ?? item.bank ?? t("azZaZa") }))}
          onChange={(sourceId) => { if (sourceId !== row.sourceId) setChange({ kind: "source", sourceId }); }} /></label>}
        {row.currencies.length > 1 && <label>{t("0YjaXf")}<Select value={target.currency} aria-label={t("0YjaXf")}
          options={currencyOptions(row.currencies)}
          onChange={(currency) => { if (currency !== target.currency) setChange({ kind: "currency", currency }); }} /></label>}
      </div><Button size="small" variant="secondary" onClick={() => setAdding(true)}>{t("CpOiEO")}</Button></>}
      {!!row.benefits.length && <><Button size="small" variant="secondary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{t(expanded ? "gsbFAw" : "IwjfxV")}</Button>
        {expanded && <Text variant="body-sm/semibold" color="text-strong">{t("mORL67")}</Text>}{expanded && <Benefits benefits={row.benefits} />}</>}
    </div>
    {adding && canPay && <Modal title={t("CpOiEO")} onClose={() => setAdding(false)} dismissable={!busy}>
      <AddPaymentSource checkout={target} busy={busy} onBusyChange={setBusy} eligiblePaymentGateways={row.gateways} onCancel={() => setAdding(false)} onSaved={async (source) => {
        const updated = await managedApp(session, target);
        setAdding(false); setRow(updated); setChange({ kind: "source", sourceId: source.id });
      }} />
    </Modal>}
    {change && (change.kind === "cancel" || canPay) && <PlanChange session={session} row={row} change={change} guildName={guild?.name} close={() => setChange(undefined)} reload={reload} />}
  </section>;
}

export function Subscriptions() {
  const role = squadRole(useCurrentUser());
  const active = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [session] = useState(() => privatePanelSession(() => active.current && !hidePersonalInformation(useStreamerMode.getState())));
  const [inventory, setInventory] = useState<Awaited<ReturnType<typeof fetchSubscriptions>> | null>();
  const [managing, setManaging] = useState<"apps" | "roles" | undefined>(() => useSettingsModal.getState().serverMemberships ? "roles" : undefined);
  useEffect(() => useSettingsModal.setState({ serverMemberships: undefined }), []);
  const [switching, setSwitching] = useState<ManagedApp>();
  const [revision, setRevision] = useState(0);
  const credits = useNitroCredits(session);
  const refresh = useExperimentBucket("2026-11-subscription-management-settings-brand-refresh") === 1;
  function reload() { setInventory(undefined); setSwitching(undefined); setRevision((n) => n + 1); }
  useEffect(() => {
    let mounted = true;
    void fetchSubscriptions(session).then((value) => { if (mounted) setInventory(value); }, () => { if (mounted) setInventory(null); });
    return () => { mounted = false; };
  }, [session, revision]);
  if (!inventory) return <Panel>{inventory === undefined ? <div className="billingFeedback"><Spinner /></div> :
    <div role="alert" className="billingFeedback">{t("5mlOCW")}<Button size="small" variant="secondary" onClick={reload}>{t("w3ND8L")}</Button></div>}</Panel>;
  const { rows, nitro, roles, apps, squad, hosting } = inventory;
  if (switching) return <Panel key="switch"><SwitchPlan session={session} row={switching} reload={reload} back={() => setSwitching(undefined)} /></Panel>;
  if (managing === "roles" && roles.length) return <Panel key="roles"><RoleMemberships session={session} subscriptions={roles} back={() => setManaging(undefined)} reload={reload} /></Panel>;
  if (managing === "apps" && apps.length) return <Panel key="manage"><Category><Back title={t("DB/m9a")} back={() => setManaging(undefined)} />
    {apps.map((target) => <Membership key={target.id} target={target} session={session} reload={reload} choose={setSwitching} />)}
  </Category></Panel>;
  const plan = nitro.find((subscription) => planItem(subscription));
  const { currentStart, currentEnd } = partialNitro(credits ?? [], plan);
  const trial = currentStart && currentEnd ? { start: currentStart, end: currentEnd } : undefined;
  return <Panel key="summary">
    {refresh ? <RefreshedMembershipSection session={session} subscriptions={nitro} credit={trial} reload={reload} /> :
      <NitroMembershipSection session={session} subscriptions={nitro} reload={reload} />}
    {(!!rows.length || !refresh && !hosting.length && !nitro.length) && <Category title={t("hqyhKQ")}>
      {!rows.length && !apps.length && !role && <EmptyState title={t("xCRgr1")} />}
      {rows.map((sub) => <ControlItem key={sub.id} title={sub.name} leading={<SubscriptionIcon size="md" />}
        description={`${formatDate(sub.start, "LL")} to ${formatDate(sub.end, "LL")}`}
        trailing={<Text variant="body-sm/medium">{sub.status}</Text>} />)}
    </Category>}
    {(role === "member" || role === "owner" && squad) && <SquadMembership key={role} session={session} plan={role === "owner" ? squad : undefined} refresh={reload} />}
    <NitroCredit entitlements={credits} subscription={plan} />
    <SubscriptionCredit entitlements={credits} subscription={plan} />
    {!!roles.length && <RoleMembershipSummary count={roles.length} manage={() => setManaging("roles")} />}
    {!!apps.length && <Category title={t("48ywCu")} subtitle={t("VWxmSo")}>
      <div className="appBillingHeader"><div className="appBillingHeading"><img width={56} height={56} src={assetURL("d6bcd13fb6c85425.svg")} alt="" />
        <div><Heading variant="heading-xl/semibold">{t("48ywCu")}</Heading><Text variant="body-md/normal">{tx("/esXLj", { numSubscriptions: apps.length })}</Text></div></div>
        <Button size="small" variant="secondary" onClick={() => setManaging("apps")}>{t("z5YcJ+")}</Button></div>
    </Category>}
    {!!hosting.length && <HostingMemberships session={session} targets={hosting} reload={reload} />}
    {plan && <SubscriptionTerms session={session} subscription={plan} />}
  </Panel>;
}
