import { useEffect, useState } from "react";
import { Button, Spinner, EmptyState, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { CircleInformationIcon, SubscriptionIcon } from "@/icons";
import { getLocale, t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { channelPath, navigate } from "@/router";
import { useChannel, useCurrentUser, useGuild } from "@/stores";
import { canViewGuildContent, historyBarrier, useAccess } from "@/stores/channelAccess";
import { showsRoleIcon } from "@/discord/roleIcons";
import { getRolePreview, useRolePreview } from "@/stores/rolePreview";
import { assetURL, emojiURL, guildIconURL } from "@/utils";
import { roleIconSource } from "@/utils/roleIcon";
import { SubscriptionCheckout } from "../billing/SubscriptionCheckout";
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

function RoleBenefit({ benefit, guildId, group }: { benefit: SubscriptionBenefit; guildId: string; group: ListingGroup }) {
  const channel = useChannel(benefit.ref_id);
  const accessible = useAccess(() => channel != null && !historyBarrier(channel, guildId));
  const name = benefit.ref_type === 1 ? channel?.name ?? group.benefit_channels?.find((channel) => channel.id === benefit.ref_id)?.name ?? `[${t("bz1PZX")}]` : benefit.name;
  return <div className="roleBenefit"><div>
    {accessible && channel ? <a href={channelPath(guildId, channel.id)} onClick={(event) => { event.preventDefault(); navigate(channelPath(guildId, channel.id)); }}>{name}</a> : <strong>{name}</strong>}
    <p>{benefit.description}</p></div>
    {benefit.emoji_id && <img src={emojiURL(benefit.emoji_id, false, 24)} alt={benefit.emoji_name ?? ""} width={24} height={24} />}
  </div>;
}

function RoleBenefits({ benefits, label, guildId, group }: { benefits: SubscriptionBenefit[]; label: string; guildId: string; group: ListingGroup }) {
  const [expanded, setExpanded] = useState(false);
  if (!benefits.length) return null;
  return <section className="roleBenefits"><h4>{label}</h4>
    {(expanded ? benefits : benefits.slice(0, 5)).map((benefit, index) => <RoleBenefit key={`${benefit.ref_id ?? benefit.name}:${index}`} benefit={benefit} guildId={guildId} group={group} />)}
    {benefits.length > 5 && <Button variant="secondary" size="small" onClick={() => setExpanded(!expanded)}>{expanded ? t("r/xxPU") : t("XSdy72", { numTruncated: benefits.length - 5 })}</Button>}
  </section>;
}

function RoleTier({ listing, guild, group, active, catalog, onSubscribe }: { listing: RoleListing; guild: Guild; group: ListingGroup; active: RoleSubscription | null; catalog: RoleCatalog; onSubscribe: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const plan = listing.subscription_plans[0];
  const subscribed = active?.items.some((item) => item.plan_id === plan.id);
  const restriction = rolePurchaseRestriction(guild.id, active, plan.id);
  const preview = useRolePreview(guild.id)?.shop;
  const role = guild.roles?.find((role) => role.id === listing.role_id);
  const emojis = guild.emojis?.filter((emoji) => emoji.roles?.includes(listing.role_id)) ?? [];
  const trial = catalog.trials.find((trial) => trial.id === listing.id);
  const availableTrial = trial?.active_trial && !active && (trial.max_num_active_trial_users == null || trial.max_num_active_trial_users > (trial.num_active_trial_users ?? 0)) ? trial.active_trial : null;
  const description = listing.description;
  const truncateDescription = description.length > 260;
  return <article className="roleTier" aria-label={listing.name}>
    {availableTrial && <div className="roleTrial">{t("L2ouip", { trialPeriodDuration: roleTrialPeriod(availableTrial) })}
      <Tooltip text={t("FYyR4o", { activeTrialUserLimit: trial?.max_num_active_trial_users ?? 0 })}>
        <button type="button" className="roleTrialInfo wc-focus-ring"><CircleInformationIcon size="xs" /></button>
      </Tooltip>
    </div>}
    <div className="roleTierIntro"><h3>{listing.name}</h3>
      {(listing.preview_image || listing.image_asset) && <img className="roleTierImage" alt=""
        src={listing.preview_image ? proxied(listing.preview_image) : listing.image_asset ? storeAssetURL(listing.application_id, listing.image_asset, 160) : undefined} />}
      <div className="roleTierPrice">{billingMoney(plan.price, plan.currency)}</div><p>{t("isLGyX", { period: rolePeriod(plan) })}</p>
      {restriction && !subscribed && <p role="status">{restriction}</p>}
      <Button fullWidth icon={subscribed ? undefined : SubscribeSparkleIcon} disabled={!!preview || !!subscribed || !!restriction} onClick={() => onSubscribe(listing.id)}>{subscribed ? t(active?.status === 3 ? "iKHmu0" : "XvAuMo") : t("fM5ZsX")}</Button>
      <p className="roleTierDescription">{expanded || !truncateDescription ? description : `${description.slice(0, 260)}…`}</p>
      {truncateDescription && <Button variant="secondary" size="small" onClick={() => setExpanded(!expanded)}>{t(expanded ? "r/xxPU" : "KzmEA9")}</Button>}
    </div>
    <div className="roleTierBenefits">
      {role && <section className="roleBenefits"><h4>{t("FJZmYx")}</h4><div className="roleSubscriberBadge" style={{ color: role.color ? `#${role.color.toString(16).padStart(6, "0")}` : undefined }}>
        {showsRoleIcon(guild, role) && <img src={roleIconSource(role, 24)} alt="" width={24} height={24} />}{role.name}
      </div></section>}
      <RoleBenefits benefits={listing.role_benefits.benefits.filter((benefit) => benefit.ref_type === 1)} label={t("LtfhAj")} guildId={guild.id} group={group} />
      <RoleBenefits benefits={listing.role_benefits.benefits.filter((benefit) => benefit.ref_type === 2)} label={t("8oxWpO")} guildId={guild.id} group={group} />
      {!!emojis.length && <section className="roleBenefits"><h4>{t("NAnXEo", { count: emojis.length })}</h4><div className="roleTierEmojis">{emojis.map((emoji) => <img key={emoji.id} src={emojiURL(emoji.id ?? "", emoji.animated ?? false, 24)} alt={emoji.name ?? ""} title={emoji.name ?? undefined} width={24} height={24} />)}</div></section>}
    </div>
  </article>;
}

export function PendingRoleChange({ active, group, account, guildId, reload }: { active: RoleSubscription; group: ListingGroup; account: string; guildId: string; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = group.subscription_listings.find((listing) => active.items.some((item) => item.plan_id === listing.subscription_plans[0].id));
  const next = group.subscription_listings.find((listing) => active.renewal_mutations?.items.some((item) => item.plan_id === listing.subscription_plans[0].id));
  if (!current || !next) return null;
  return <div className="roleSubscriptionNotice"><p>{tx("chw89X", { currentListing: current.name, nextListing: next.name, changeDate: new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(new Date(active.current_period_end)) })}</p>
    <Button size="small" variant="secondary" submitting={busy} onClick={async () => { setBusy(true); setError(""); try { await undoRoleTierChange(guildId, account, active); reload(); } catch (error) { setError(roleCheckoutError(error)); } finally { setBusy(false); } }}>{t("De4wI8")}</Button>
    {error && <div role="alert">{error}</div>}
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
  const icon = guildIconURL(guild, 80);
  return <>
    {error && <div className="roleStoreError" role="alert">{errorContent}<Button variant="secondary" onClick={reload}>{t("w3ND8L")}</Button></div>}
    {!enabled ? <EmptyState title={t("t18lFj")}>{t(catalog?.restrictions.includes("NEW_PURCHASES_DISABLED") ? "xK7oic" : "TvGJgk")}</EmptyState> : !catalog ? !error && <Spinner aria-label={t("pfChQr")} /> : <>
      {!embedded && <div className="roleStoreHero">
        {cover?.application_id && <img className="roleStoreCover" src={storeAssetURL(cover.application_id, cover, 1024)} alt="" />}
        {icon && <img className="roleStoreGuildIcon" src={icon} width={80} height={80} alt="" />}
        <h2>{tx("rm+ojA", { serverName: guild.name })}</h2><p>{catalog.settings.description}</p>
      </div>}
      {catalog.groups.map((group) => {
        const active = activeRoleSubscription(group, catalog.subscriptions);
        return <section key={group.id}>
          {active && <PendingRoleChange active={active} group={group} account={account} guildId={guild.id} reload={reload} />}
          {active?.status === 2 && <div className="roleSubscriptionNotice"><p>{t("eSuJE2")}</p><Button variant="secondary" size="small" onClick={() => navigate("/settings/subscriptions")}>{t("RXsxqb")}</Button></div>}
          <div className="roleTierGrid" aria-busy={opening}>{group.subscription_listings.filter((listing) => (listing.published || preview) && !listing.soft_deleted && !listing.archived && listing.subscription_plans[0] && (!roles?.size || roles.has(listing.role_id))).map((listing) => <RoleTier key={listing.id} guild={guild} listing={listing} group={group} active={active} catalog={catalog} onSubscribe={(id) => void subscribe(id)} />)}</div>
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
    <div className="roleStoreScroller">{guild && account && accessible ? <RoleStorefront key={`${guildId}:${account}`} guild={guild} account={account} /> : <EmptyState image={assetURL("6b450d698584e501.svg")} title={t("gAdWBl")}>{t("X/yMrK")}</EmptyState>}</div>
  </main>;
}
