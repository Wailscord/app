import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading, Spinner, Text, TextBadge, TextButton, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { Guild } from "@/discord/types";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, CircleErrorIcon, CircleInformationIcon, SubscriptionIcon } from "@/icons";
import { getLocale, t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { channelPath, navigate } from "@/router";
import { useChannel, useCurrentUser, useGuild } from "@/stores";
import { canViewGuildContent, historyBarrier, useAccess } from "@/stores/channelAccess";
import { showsRoleIcon } from "@/discord/roleIcons";
import { getRolePreview, useRolePreview } from "@/stores/rolePreview";
import { assetURL, emojiURL } from "@/utils";
import { roleIconSource } from "@/utils/roleIcon";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { BoostGuildIcon } from "@/views/guildSpace/boosts/ServerPicker";
import { SubscriptionCheckout } from "../billing/SubscriptionCheckout";
import { benefitChannelName } from "./benefits";
import { RoleMessagePreview } from "./RoleMessagePreview";
import { SubscribeSparkleIcon } from "./SubscribeSparkleIcon";
import { billingMoney } from "../billing/data";
import { useBillingError } from "../billing/BillingNotice";
import { activeRoleSubscription, loadRoleSubscriptions, prepareRoleCheckout, roleCheckoutError, rolePeriod, rolePurchaseRestriction, roleTrialPeriod,
  undoRoleTierChange, type ListingGroup, type RoleCatalog, type RoleCheckout, type RoleListing, type RoleSubscription, type StoreAsset, type SubscriptionBenefit } from "./data";
import { monetizationEnabled } from "../../utils/monetizationEnabled";
import "./roleSubscriptions.css";

export function storeAssetURL(applicationId: string, asset: StoreAsset, size: number): string {
  return proxied(`https://cdn.discordapp.com/app-assets/${applicationId}/store/${asset.id}.webp?size=${size}`) ?? "";
}

function BenefitMark({ benefit }: { benefit: SubscriptionBenefit }) {
  return benefit.emoji_id || benefit.emoji_name ? <AccessoryEmoji emoji={{ id: benefit.emoji_id ?? null, name: benefit.emoji_name ?? null }} size={20} /> :
    <SubscribeSparkleIcon size="custom" width={20} height={20} color="var(--creator-revenue-locked-channel-icon)" />;
}

function RoleBenefit({ benefit, guildId, group }: { benefit: SubscriptionBenefit; guildId: string; group: ListingGroup }) {
  const channel = useChannel(benefit.ref_id);
  const accessible = useAccess(() => channel != null && !historyBarrier(channel, guildId));
  const name = benefit.ref_type === 1 ? benefitChannelName(channel ?? group.benefit_channels?.find((channel) => channel.id === benefit.ref_id)) : benefit.name;
  return <li className="roleBenefit"><BenefitMark benefit={benefit} /><div>
    {accessible && channel ? <a href={channelPath(guildId, channel.id)} onClick={(event) => { event.preventDefault(); navigate(channelPath(guildId, channel.id)); }}>
      <Text variant="body-md/medium" color="text-strong">{name}</Text></a> : <Text variant="body-md/medium" color="text-strong">{name}</Text>}
    <Text variant="body-sm/normal" color="interactive-text-default">{benefit.description}</Text></div></li>;
}

function RoleBenefits({ benefits, label, guildId, group }: { benefits: SubscriptionBenefit[]; label: string; guildId: string; group: ListingGroup }) {
  const [expanded, setExpanded] = useState(false);
  if (!benefits.length) return null;
  return <section className="roleBenefits"><Text tag="h4" variant="body-sm/medium" color="text-default">{label}</Text>
    <ul>{(expanded ? benefits : benefits.slice(0, 5)).map((benefit, index) => <RoleBenefit key={`${benefit.ref_id ?? benefit.name}:${index}`} benefit={benefit} guildId={guildId} group={group} />)}</ul>
    {benefits.length > 5 && <TextButton variant="secondary" textVariant="body-xs/medium" onClick={() => setExpanded(!expanded)}>{expanded ? t("r/xxPU") : t("XSdy72", { numTruncated: benefits.length - 5 })}</TextButton>}
  </section>;
}

function TierDescription({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false), [overflows, setOverflows] = useState(false);
  return <div className="roleTierDescription">
    <Text variant="body-sm/normal" data-clamped={!expanded}><span ref={(element) => { if (element && !expanded) setOverflows(element.parentElement != null && element.offsetHeight - element.parentElement.clientHeight > 1); }}>{text}</span></Text>
    {overflows && <TextButton variant="secondary" textVariant="body-xs/medium" onClick={() => setExpanded(!expanded)}>{t(expanded ? "r/xxPU" : "KzmEA9")}</TextButton>}
  </div>;
}

function TierPerks({ listing, guild, group }: { listing: RoleListing; guild: Guild; group: ListingGroup }) {
  const role = guild.roles?.find((role) => role.id === listing.role_id);
  const emojis = guild.emojis?.filter((emoji) => emoji.roles?.includes(listing.role_id)) ?? [];
  const { benefits } = listing.role_benefits;
  if (!role && !benefits.length && !emojis.length) return null;
  return <div className="roleTierBenefits">
    {role && <section className="roleTierFlair"><Text tag="h4" variant="body-sm/medium" color="text-default">{t("FJZmYx")}</Text>
      <RoleMessagePreview guildId={guild.id} color={role.color} icon={showsRoleIcon(guild, role) ? roleIconSource(role, 24) : undefined} /></section>}
    <RoleBenefits benefits={benefits.filter((benefit) => benefit.ref_type === 1)} label={t("LtfhAj")} guildId={guild.id} group={group} />
    <RoleBenefits benefits={benefits.filter((benefit) => benefit.ref_type === 2)} label={t("8oxWpO")} guildId={guild.id} group={group} />
    {!!emojis.length && <section className="roleBenefits"><Text tag="h4" variant="body-sm/medium" color="text-default">{t("NAnXEo", { count: emojis.length })}</Text><div className="roleTierEmojis">{emojis.map((emoji) => <Tooltip key={emoji.id} text={emoji.name ?? ""}>
      <img src={emojiURL(emoji.id ?? "", emoji.animated ?? false, 24)} alt={emoji.name ?? ""} width={24} height={24} /></Tooltip>)}</div></section>}
  </div>;
}

function RoleTier({ listing, guild, group, active, catalog, onSubscribe }: { listing: RoleListing; guild: Guild; group: ListingGroup; active: RoleSubscription | null; catalog: RoleCatalog; onSubscribe: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const plan = listing.subscription_plans[0];
  const subscribed = active?.items.some((item) => item.plan_id === plan.id);
  const restriction = rolePurchaseRestriction(guild.id, active, plan.id);
  const preview = useRolePreview(guild.id)?.shop;
  const trial = catalog.trials.find((trial) => trial.id === listing.id);
  const availableTrial = trial?.active_trial && !active && (trial.max_num_active_trial_users == null || trial.max_num_active_trial_users > (trial.num_active_trial_users ?? 0)) ? trial.active_trial : null;
  const Arrow = open ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  const draft = !listing.published && <span className="roleTierDraft"><TextBadge>{t("vosPk5")}</TextBadge></span>;
  return <article className="roleTier" aria-label={listing.name} data-open={open} data-trial={!!availableTrial}>
    {availableTrial && <div className="roleTrial">{t("L2ouip", { trialPeriodDuration: roleTrialPeriod(availableTrial) })}
      <Tooltip text={t("FYyR4o", { activeTrialUserLimit: trial?.max_num_active_trial_users ?? 0 })}>
        <button type="button" className="roleTrialInfo wc-focus-ring"><CircleInformationIcon size="xs" /></button>
      </Tooltip>
    </div>}
    <div className="roleTierCard"><div className="roleTierIntro">
      <Text tag="h3" variant="body-md/normal" color="interactive-text-active">{listing.name}</Text>
      {(listing.preview_image || listing.image_asset) && <img className="roleTierImage" alt=""
        src={listing.preview_image ? proxied(listing.preview_image) : listing.image_asset ? storeAssetURL(listing.application_id, listing.image_asset, 160) : undefined} />}
      {draft}
      <Text variant="heading-xl/semibold" className="roleTierPrice">{billingMoney(plan.price, plan.currency)}</Text>
      <Text variant="body-xs/normal" color="interactive-text-default" className="roleTierPeriod">{t("isLGyX", { period: rolePeriod(plan) })}</Text>
      <button type="button" className="roleTierToggle wc-focus-ring" aria-expanded={open} aria-label={listing.name} onClick={() => setOpen(!open)}><Arrow size="md" /></button>
      <div className="roleTierActions">
        {restriction && !subscribed && <InlineNotice role="status">{restriction}</InlineNotice>}
        {subscribed ? <Button fullWidth disabled variant={active?.status === 3 ? "secondary" : "brand"}>{t(active?.status === 3 ? "iKHmu0" : "XvAuMo")}</Button> :
          <Button fullWidth icon={SubscribeSparkleIcon} disabled={!!preview || !!restriction} onClick={() => onSubscribe(listing.id)}>{t("fM5ZsX")}</Button>}
        <TierDescription text={listing.description} />
      </div>
    </div>
    <TierPerks listing={listing} guild={guild} group={group} /></div>
  </article>;
}

function StoreNotice({ message, error, action, submitting, onClick }: { message: ReactNode; error?: string; action: string; submitting?: boolean; onClick(): void }) {
  return <div className="roleSubscriptionNotice"><CircleErrorIcon size="custom" width={20} height={20} color="var(--interactive-text-default)" />
    <div><Text variant="body-sm/normal" color="interactive-text-default">{message}</Text>{error && <Text role="alert" variant="body-sm/medium" color="text-feedback-critical">{error}</Text>}</div>
    <Button size="small" variant="critical-secondary" submitting={submitting} onClick={onClick}>{action}</Button></div>;
}

export function PendingRoleChange({ active, group, account, guildId, reload }: { active: RoleSubscription; group: ListingGroup; account: string; guildId: string; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = group.subscription_listings.find((listing) => active.items.some((item) => item.plan_id === listing.subscription_plans[0].id));
  const next = group.subscription_listings.find((listing) => active.renewal_mutations?.items.some((item) => item.plan_id === listing.subscription_plans[0].id));
  if (!current || !next) return null;
  async function undo() {
    setBusy(true);
    setError("");
    try { await undoRoleTierChange(guildId, account, active); reload(); }
    catch (error) { setError(roleCheckoutError(error)); }
    finally { setBusy(false); }
  }
  return <StoreNotice message={tx("chw89X", { currentListing: current.name, nextListing: next.name, changeDate: new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(new Date(active.current_period_end)) })}
    error={error} action={t("De4wI8")} submitting={busy} onClick={() => void undo()} />;
}

function TierRow({ busy, children }: { busy: boolean; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false), [scrolled, setScrolled] = useState(false);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setOverflows(element.scrollWidth > element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <div className="roleTierRow" aria-busy={busy}>
    {overflows && <div className="roleTierHint" data-hidden={scrolled}><Text variant="body-md/medium" color="text-strong">{t("RfAAH9")}</Text></div>}
    <div ref={scroller} className="roleTierScroller" onScroll={() => setScrolled(true)}><div className="roleTierGrid">{children}</div></div>
  </div>;
}

export function RoleStorefront({ guild, account, embedded = false, roles }: { guild: Guild; account: string; embedded?: boolean; roles?: ReadonlySet<string> }) {
  const preview = useRolePreview(guild.id)?.shop;
  const [loaded, setCatalog] = useState<RoleCatalog>();
  const catalog = preview?.roles ?? loaded;
  const [error, setError, errorContent] = useBillingError();
  const [revision, setRevision] = useState(0);
  const [checkout, setCheckout] = useState<RoleCheckout>();
  const [opening, setOpening] = useState(false);
  const [clock, tick] = useState(0);
  useEffect(() => {
    if (preview) return;
    let active = true;
    setError("");
    loadRoleSubscriptions(guild.id, account).then((catalog) => { if (active) setCatalog(catalog); }, (error) => { if (active && !(error instanceof DOMException && error.name === "AbortError")) setError(error); });
    return () => { active = false; };
  }, [guild.id, account, revision, preview]);
  useEffect(() => {
    const expirations = catalog?.subscriptions.filter((subscription) => subscription.status === 3).map((subscription) => Date.parse(subscription.current_period_end)).filter((end) => end > Date.now()) ?? [];
    if (!expirations.length) return;
    const timeout = window.setTimeout(() => tick((value) => value + 1), Math.min(Math.max(Math.min(...expirations) - Date.now(), 0), 0x7fffffff));
    return () => window.clearTimeout(timeout);
  }, [catalog, clock]);
  const reload = () => setRevision((value) => value + 1);
  const subscribe = async (id: string) => {
    if (opening || getRolePreview(guild.id)?.shop) return;
    setOpening(true); setError("");
    try { setCheckout(await prepareRoleCheckout(guild.id, account, id)); }
    catch (error) { setError(error); }
    finally { setOpening(false); }
  };
  const enabled = monetizationEnabled(guild) && !catalog?.restrictions.includes("NEW_PURCHASES_DISABLED");
  const cover = catalog?.settings.cover_image_asset;
  return <>
    {error && <InlineNotice type="critical" role="alert" action={{ text: t("w3ND8L"), onClick: reload }}>{errorContent}</InlineNotice>}
    {!enabled ? <div className="roleStoreClosed"><img src={assetURL("c4cc60770e7dcef2.svg")} alt={t("MvLOqp")} /><Heading variant="heading-lg/semibold">{t("t18lFj")}</Heading>
      <Text variant="body-sm/normal">{t(catalog?.restrictions.includes("NEW_PURCHASES_DISABLED") ? "xK7oic" : "TvGJgk")}</Text></div> : !catalog ? !error && <Spinner aria-label={t("pfChQr")} /> : <>
      {!embedded && <div className="roleStoreHero">
        <div className="roleStoreCover">{cover?.application_id && <img src={storeAssetURL(cover.application_id, cover, 1024)} alt="" />}</div>
        <div className="roleStoreGuildIcon"><BoostGuildIcon guild={guild} size={100} /></div>
        <Heading variant="heading-xl/semibold" color="text-default">{tx("rm+ojA", { serverName: guild.name })}</Heading><Text variant="body-md/normal">{catalog.settings.description}</Text>
      </div>}
      {catalog.groups.map((group) => {
        const active = activeRoleSubscription(group, catalog.subscriptions);
        return <section key={group.id}>
          {active && <PendingRoleChange active={active} group={group} account={account} guildId={guild.id} reload={reload} />}
          {active?.status === 2 && <StoreNotice message={t("eSuJE2")} action={t("RXsxqb")} onClick={() => navigate("/settings/subscriptions")} />}
          <TierRow busy={opening}>{group.subscription_listings.filter((listing) => (listing.published || preview) && !listing.soft_deleted && !listing.archived && listing.subscription_plans[0] && (!roles?.size || roles.has(listing.role_id))).map((listing) => <RoleTier key={listing.id} guild={guild} listing={listing} group={group} active={active} catalog={catalog} onSubscribe={(id) => void subscribe(id)} />)}</TierRow>
        </section>;
      })}
    </>}
    {checkout && <SubscriptionCheckout initial={checkout} guildName={guild.name} onClose={() => setCheckout(undefined)} onChanged={reload} />}
  </>;
}

export function RoleSubscriptionsPage({ guildId }: { guildId: string }) {
  const guild = useGuild(guildId);
  const account = useCurrentUser()?.id;
  const accessible = useAccess(() => canViewGuildContent(guildId));
  return <main className="roleSubscriptionsPage"><header className="roleStoreHeader"><SubscriptionIcon size="md" /><h1>{t("KzCF/6")}</h1></header>
    <div className="roleStoreScroller">{guild && account && accessible ? <RoleStorefront key={`${guildId}:${account}`} guild={guild} account={account} /> : <div className="roleStoreClosed">
      <img src={assetURL("6b450d698584e501.svg")} alt="" /><Heading variant="heading-xl/semibold">{t("gAdWBl")}</Heading><Text variant="body-md/normal">{t("X/yMrK")}</Text></div>}</div>
  </main>;
}
