import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Anchor, Button, Heading, Modal, Select, Spinner, Text, Tooltip } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { InlineNotice } from "@/components/common/InlineNotice";
import { getLocale, t, tx } from "@/i18n";
import { ArrowLargeLeftIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, NitroWheelIcon, ServerIcon, UserIcon } from "@/icons";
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
import { assetURL, storeAssetURL } from "@/utils/cdn";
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
import { GiftedSubscriptions } from "./GiftedSubscriptions";
import { MembershipSummary, RoleMemberships, RoleMembershipSummary } from "./RoleMemberships";
import { useSettingsModal } from "./store";
import { SubscriptionTerms } from "./SubscriptionTerms";
import { planItem } from "../nitroSubscription/model";
import { currencyOptions } from "../billing/currencies";
import { PaymentMethodSelect } from "../billing/PaymentMethodSelect";
import { PriceChange } from "../billing/PriceChange";
import { Category, Panel } from "./ui";

const date = (timestamp: number) => new Intl.DateTimeFormat(getLocale(), { dateStyle: "long" }).format(timestamp);
type Page = { session: PrivatePanelSession; reload(): void };

function Back({ title, back }: { title: string; back(): void }) {
  return <div className="appBillingBack"><Button variant="icon-only" icon={ArrowLargeLeftIcon} aria-label={t("13/7kX")} onClick={back} />
    <Heading variant="heading-lg/semibold">{title}</Heading></div>;
}

function Benefits({ appId, benefits, cards }: Pick<ManagedApp, "benefits"> & { appId: string; cards?: boolean }) {
  return <ul className="appBillingBenefits" data-cards={cards || undefined}>{benefits.map(({ id, icon, name, description }) => {
    const image = icon?.type === 1 && storeAssetURL(appId, icon.store_asset_id, 24);
    return <li key={id}>
      <span aria-hidden>{image ? <img src={image} alt="" loading="lazy" /> : icon?.type === 2 ? icon.emoji : null}</span>
      <div><Text variant={cards ? "body-md/medium" : "body-md/semibold"} color="text-strong">{name}</Text>
        {description && <Text variant="body-sm/normal">{description}</Text>}</div>
    </li>;
  })}</ul>;
}

interface CancelProps {
  row: ManagedApp; guildName?: string; busy: boolean; pending: boolean; ready: boolean; error: ReactNode; confirm(): void; close(): void;
}

function CancelPlan({ row, guildName, busy, pending, ready, error, confirm, close }: CancelProps) {
  const { app, target } = row;
  return <IllustratedModal className="appBillingConfirm" graphic={<AppIcon app={app} size={128} />} title={t("CeCHk1")} onClose={close} dismissable={!busy}
    subtitle={tx(!target.guildId ? "fZP9QD" : guildName ? "3LeWBF" : "8vum6M", { applicationName: app.name, guild: guildName, timestamp: new Date(target.end) })}
    footer={<Button fullWidth variant={pending ? "brand" : "danger"} submitting={busy} disabled={!ready} onClick={confirm}>{t(pending ? "w3ND8L" : "KSqyfW")}</Button>}>
    <div className="appBillingCancel">
      {error && <div role="alert" className="subscriptionCheckoutError">{error}</div>}
      <Benefits cards appId={app.id} benefits={row.benefits} />
    </div>
  </IllustratedModal>;
}

function Resumed({ row, close }: { row: ManagedApp; close(): void }) {
  return <IllustratedModal graphic={assetURL("b176564747bf3d59.svg")} title={t("wLFT6z", { tier: row.name })} onClose={close}
    subtitle={<Text tag="span" variant="body-md/medium">{tx("OsAK9h", { timestamp: new Date(row.target.end) })}</Text>}
    footer={<Button fullWidth variant="secondary" onClick={close}>{t("JtWl+a")}</Button>} />;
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
  if (resumed) return <Resumed row={row} close={done} />;
  if (cancel) return <CancelPlan row={row} guildName={guildName} busy={busy} pending={pending} ready={!!review} error={error && errorContent}
    confirm={() => void confirm()} close={done} />;
  const title = resume ? t("QtMnkW") : change.kind === "source" ? t("SgX7Ra") : t("eZFTbu");
  const price = review?.price;
  const amount = price && billingMoney(price.total, price.currency);
  const source = change.kind === "source" && row.methods.find((item) => item.id === change.sourceId);
  if (!resume && price && (price.total !== row.total || price.currency !== row.priceCurrency)) {
    return <PriceChange price={price} busy={busy} pending={pending} error={error && errorContent} onConfirm={() => void confirm()} onClose={done} />;
  }
  return <Modal title={title} onClose={done} dismissable={!busy} className="appBillingConfirm" footer={<>
      <Button variant="secondary" disabled={busy} onClick={done}>{t("cpT0Cq")}</Button>
      <Button submitting={busy} disabled={!review} onClick={() => void confirm()}>
        {pending ? t("w3ND8L") : resume ? t("QtMnkW") : t("cY+Oob")}
      </Button>
    </>}>
    <div className="appBillingHeading"><AppIcon app={app} size={48} /><div><Heading variant="heading-md/semibold">{app.name}</Heading>
      <Text variant="body-sm/medium">{row.name}{guildName && <> · {guildName}</>}</Text></div></div>
    {price && <>
      {source && <Text>{source.last_4 ? `${source.brand ?? ""} ${t("QvBAQk", { last4: source.last_4 })}` : source.email ?? source.username ?? source.bank}</Text>}
      <Text>{t("Ms+6Zq")}: {date(target.end)}</Text>
      <Text>{t("KI7ERx")}: <strong>{amount}</strong></Text>
    </>}
    {!review && !error && <Spinner />}
    {error && <div role="alert" className="subscriptionCheckoutError">{errorContent}</div>}
  </Modal>;
}

function Disclosure({ open, text, toggle }: { open: boolean; text: string; toggle(): void }) {
  const Chevron = open ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  return <button type="button" className="appBillingToggle wc-focus-ring" aria-expanded={open} onClick={toggle}>
    <Text tag="span" variant="heading-xs/semibold" color="currentColor">{text}</Text><Chevron size="sm" color="currentColor" />
  </button>;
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
      <Text tag="span" variant="body-sm/medium" color="text-brand">{t(open ? "JQX/Pb" : "Fbrd8J")}</Text>
      {open ? <ChevronSmallUpIcon size="xs" color="var(--text-brand)" /> : <ChevronSmallDownIcon size="xs" color="var(--text-brand)" />}</button>}</div>;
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
    <Disclosure open={info} text={t(info ? "1Rkq/E" : "WsTHkY")} toggle={() => setInfo(!info)} />
    {!access || tiers === null ? <Text role="alert">{t("teWe5G")}</Text> : !tiers ? <Spinner /> : tiers.map((tier) => {
      const current = tier.sku.id === row.tierId, upcoming = tier.sku.id === row.renewal?.sku_id;
      return <section className="appBillingCard" key={tier.sku.id}>
        <div className="appBillingHeader"><div className="appBillingHeading">
          {tier.image && <img className="appBillingThumbnail" src={storeAssetURL(row.app.id, tier.image.id, 256)} alt="" />}
          <div><Heading variant="heading-sm/semibold">{tier.title}</Heading>
            <Text variant="body-md/medium">{tier.plan && planRate(tier.plan)}</Text></div></div>
          {current ? <div className="appBillingCurrent"><Text variant="body-sm/medium" color="text-brand">{t("fHIpOY")}</Text>
            {row.renewal && <Text variant="body-sm/semibold" color="text-subtle">{t("OQk+jr", { endDate: date(target.end) })}</Text>}</div> :
            upcoming ? <Text variant="body-sm/semibold" color="text-subtle">{t("nn88hB", { startDate: date(target.end) })}</Text> :
            <Button size="small" disabled={tier.state !== "available"} onClick={() => setOrder(appSelection(tier, session.account, { ...target, assertCurrent: session.assertCurrent }))}>{t("+KwmBt")}</Button>}
        </div>
        <div className="appBillingBody"><Clamped>{tier.description}</Clamped><Benefits appId={row.app.id} benefits={tier.benefits ?? []} /></div>
      </section>;
    })}
    {access && order && <AppSubscribe order={order} close={(complete) => { setOrder(undefined); if (complete) reload(); }} />}
  </Category>;
}

function MembershipPayment({ row, currency, change, add }: { row: ManagedApp; currency: string; change(next: AppChange): void; add(): void }) {
  return <div className="appBillingPayment"><div className="appBillingMethods">
    <PaymentMethodSelect label={t("azZaZa")} sources={row.methods} value={row.sourceId} unavailable={(source) => !!row.methods.find((item) => item.id === source.id)?.disabled}
      onChange={(sourceId) => { if (sourceId !== row.sourceId) change({ kind: "source", sourceId }); }} onAdd={add} />
    {row.currencies.length > 1 && <label><Text tag="span" variant="body-md/medium" color="text-strong">{t("0YjaXf")}</Text><Select value={currency} aria-label={t("0YjaXf")}
      options={currencyOptions(row.currencies)}
      onChange={(next) => { if (next !== currency) change({ kind: "currency", currency: next }); }} /></label>}
  </div></div>;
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
      {canceled && <InlineNotice type="warning" role="status">{t(row.retired ? "QOnM1y" : "HOaZu8", { subscriptionPeriodEnd: end })}</InlineNotice>}
      {orphan && !canceled && <InlineNotice type="warning" role="status">{t("SmSP8Q")}</InlineNotice>}
      {target.status === 2 && <InlineNotice type="critical" role="status">{t("fvOqBo")}</InlineNotice>}
      {target.external && <Text>{t("cEMaCt")}</Text>}
      <dl>
        <div><dt>{t("5D/KEH")}</dt><dd><Scope guildId={target.guildId} name={guild?.name} /></dd></div>
        {displayPrice && <div><dt>{t("KI7ERx")}</dt><dd><Text tag="span" variant="body-sm/semibold">{displayPrice}</Text>{row.price != null && row.priceCurrency === plan.currency && row.price !== plan.price &&
          <Tooltip text={t("6DoE57", { listPrice: billingMoney(plan.price, plan.currency) })} position="bottom"><s>{billingMoney(plan.price, plan.currency)}</s></Tooltip>}</dd></div>}
        <div><dt>{t("dnUzb6")}</dt><dd>{date(target.start)}</dd></div>
        <div><dt>{t(canceled ? "enxcAl" : row.renewal ? "hIhAM3" : "Ms+6Zq")}</dt><dd>{end}
          {row.renewal && <Text variant="body-sm/normal">{t("MCLbvj", { planName: row.renewal.name, price: planRate(row.renewal) })}</Text>}</dd></div>
      </dl>
      {canPay && !canceled && <MembershipPayment row={row} currency={target.currency} change={setChange} add={() => setAdding(true)} />}
      {!!row.benefits.length && <div className="appBillingBenefitSection"><div>
        {expanded && <Text variant="body-sm/semibold">{t("mORL67")}</Text>}
        <Disclosure open={expanded} text={t(expanded ? "gsbFAw" : "IwjfxV")} toggle={() => setExpanded(!expanded)} /></div>
        {expanded && <Benefits appId={row.app.id} benefits={row.benefits} />}</div>}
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

type Inventory = Omit<Awaited<ReturnType<typeof fetchSubscriptions>>, "rows">;

export function Subscriptions() {
  const role = squadRole(useCurrentUser());
  const active = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [session] = useState(() => privatePanelSession(() => active.current && !hidePersonalInformation(useStreamerMode.getState())));
  const [inventory, setInventory] = useState<Inventory | null>();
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
  const { gifted, nitro, roles, apps, squad, hosting } = inventory;
  if (switching) return <Panel key="switch"><SwitchPlan session={session} row={switching} reload={reload} back={() => setSwitching(undefined)} /></Panel>;
  if (managing === "roles" && roles.length) return <Panel key="roles"><RoleMemberships session={session} subscriptions={roles} back={() => setManaging(undefined)} reload={reload} /></Panel>;
  if (managing === "apps" && apps.length) return <Panel key="manage"><Category><Back title={t("DB/m9a")} back={() => setManaging(undefined)} />
    {apps.map((target) => <Membership key={target.id} target={target} session={session} reload={reload} choose={setSwitching} />)}
  </Category></Panel>;
  const plan = nitro.find((subscription) => planItem(subscription));
  const { currentStart, currentEnd } = partialNitro(credits ?? [], plan);
  const trial = currentStart && currentEnd ? { start: currentStart, end: currentEnd } : undefined;
  const member = role === "member" || role === "owner" && !!squad;
  return <Panel key="summary"><Category><div className="subscriptionsPage">
    <div>{refresh ? <RefreshedMembershipSection session={session} subscriptions={nitro} credit={trial} reload={reload} /> :
      <NitroMembershipSection session={session} subscriptions={nitro} reload={reload} />}
      {member && <SquadMembership key={role} session={session} plan={role === "owner" ? squad : undefined} refresh={reload} />}
      {!refresh && !nitro.length && !member && <section>
        <Heading variant="heading-lg/semibold">{t("/gs+Pz")}</Heading>
        <Text>{t("D8UpUo")}</Text>
        <div className="subscriptionsEmpty"><NitroWheelIcon size="md" /><Text color="text-strong">{t("xCRgr1")}</Text></div>
      </section>}
    </div>
    <NitroCredit entitlements={credits} subscription={plan} />
    <SubscriptionCredit entitlements={credits} subscription={plan} />
    {!!roles.length && <><hr /><RoleMembershipSummary count={roles.length} manage={() => setManaging("roles")} /></>}
    {!!apps.length && <><hr /><MembershipSummary kind="app" title={t("48ywCu")} description={t("VWxmSo")} image="d6bcd13fb6c85425.svg"
      text={tx("/esXLj", { numSubscriptions: apps.length })} label={t("z5YcJ+")} manage={() => setManaging("apps")} /></>}
    {!!hosting.length && <><hr /><HostingMemberships session={session} targets={hosting} reload={reload} /></>}
    {!!gifted.length && <><hr /><GiftedSubscriptions session={session} subscriptions={gifted} reload={reload} /></>}
    <hr />
    {plan && <SubscriptionTerms session={session} subscription={plan} />}
  </div></Category></Panel>;
}
