import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Anchor, Button, Modal, Scroller, Spinner, Heading, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { BadgeIcon, BoostGemIcon, CircleCheckIcon, CircleErrorIcon } from "@/icons";
import { getLocale, t, tx } from "@/i18n";
import { channelPath, navigate, type Route } from "@/router";
import { useCurrentUser, useGuild, useMember } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { canUseMemberPages } from "@/stores/guildPages";
import { guildSpaceEntry, type GuildSpacePowerup } from "@/stores/guildSpace";
import { can } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { useServerSession } from "@/views/guilds/ServerIconInput";
import { openGuildSettings } from "@/views/guilds/settings";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { refreshBoostContext } from "./actions";
import { badgeGroup, badgeSummary, boostCatalog, selectedListing } from "./catalog";
import { openBoostPerks } from "./BoostPerks";
import { BoostPurchase } from "./Checkout";
import { BoostDialog, PowerupImage, useServerCatalog, type BoostStage } from "./index";
import { boostActivation, boostBalance, boostSKUs } from "./model";
import { PowerupAction } from "./PowerupAction";
import { BoostNotices } from "./BoostNotices";
import { RecentBoosts } from "./RecentBoosts";
import { tierPerks } from "./tierPerks";
import "./overview.css";

type Destination = Extract<Route, { name: "boosts" }>;
const help = "https://support.discord.com/hc/articles/360028038352";

function PowerupStatus({ cost, more, expiry, label }: { cost?: number; more?: boolean; expiry?: string | null; label?: string }) {
  return <div className="guildBoostStatus">
    {cost != null && <span><BoostGemIcon size="sm" color="var(--guild-boosting-pink)" aria-hidden /><Text tag="span" variant="body-sm/semibold" color="text-subtle">{t("t2Wbo1", { required: cost, decorator: more ? "+" : "" })}</Text></span>}
    {expiry ? <span><CircleErrorIcon size="xs" color="var(--status-warning)" aria-hidden /><Text tag="span" variant="body-sm/semibold" color="text-feedback-warning">{t("ol/ao/", {
      dateString: new Date(expiry).toLocaleDateString(getLocale(), { month: "2-digit", day: "2-digit" }),
    })}</Text></span> : label && <span><CircleCheckIcon size="xs" color="var(--status-positive)" aria-hidden /><Text tag="span" variant="body-sm/semibold" color="text-feedback-positive">{label}</Text></span>}
  </div>;
}

interface CardProps { title: string; active: boolean; warning?: boolean; art?: (hovering: boolean) => ReactNode; status?: ReactNode; action: ReactNode; children?: ReactNode; onSelect: () => void }
function BoostCard({ title, active, warning, art, status, action, children, onSelect }: CardProps) {
  const [hovering, setHovering] = useState(false);
  return <article className="guildBoostCard" data-active={active} data-warning={warning || undefined} onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}>
    <div>
      <button type="button" className="guildBoostSelect wc-focus-ring" aria-label={title} onClick={onSelect} />
      {art && <div className="guildBoostArt">{art(hovering)}</div>}
      <div className="guildBoostBody">
        <Heading level={3} variant="heading-sm/semibold" color={active ? "text-strong" : "text-muted"}>{title}</Heading>
        {children}
        {status}
      </div>
      {action && <div className="guildBoostAction">{action}</div>}
    </div>
  </article>;
}

interface Selected { skuId: string; stage?: BoostStage; missing?: number }

function PowerupCard({ guild, account, item, admin, select }: {
  guild: Guild; account: string; item: GuildSpacePowerup; admin: boolean; select(next?: Selected): void;
}) {
  const { powerupEntitlements: entitlements, powerups } = guildSpaceEntry(guild.id);
  const state = boostActivation(guild, item.skuId, entitlements), active = state !== "inactive", included = state === "level";
  const expiry = entitlements.find((entry) => entry.sku_id === item.skuId)?.ends_at, level = boostSKUs.levels.findIndex((id) => id === item.skuId);
  const label = included ? t("WRRYUT", { perkName: powerups.get(boostSKUs.levels[2])?.title ?? t("BfF6ED") }) : t("FFLkmx");
  const next = level >= 0 && level < 2 && boostActivation(guild, boostSKUs.levels[level + 1], entitlements) !== "inactive";
  const action = admin && level >= 0 && state === "override" ? undefined : <PowerupAction guild={guild} account={account} item={item} admin={admin}
    close={() => select()} open={(stage, missing) => select({ skuId: item.skuId, stage, missing })} />;
  const card = <BoostCard title={item.title} active={active} warning={!!expiry} action={action} onSelect={() => select({ skuId: item.skuId })}
    art={level < 0 ? (hovering) => <PowerupImage powerup={item} animate={hovering} /> : undefined}
    status={<PowerupStatus cost={included ? undefined : item.cost} expiry={expiry} label={active ? label : undefined} />}>
    {level < 0 ? item.description && <Text variant="body-sm/normal" color={active ? "text-default" : "text-muted"}>{item.description}</Text> : <ul className="guildBoostFeatures">
      {tierPerks(level === 0 ? 1 : level === 1 ? 2 : 3).map(({ icon: Icon, text }) => <li key={text}><Icon size="sm" color={active ? "var(--icon-strong)" : "var(--icon-muted)"} aria-hidden />
        <Text tag="span" variant="body-sm/normal" color={active ? "text-default" : "text-muted"}>{text}</Text></li>)}
      <li><Text tag="span" variant="body-sm/normal" color={active ? "text-default" : "text-muted"}>{t("nIj3LZ")}</Text></li>
    </ul>}
  </BoostCard>;
  return level < 0 ? card : <div className="guildBoostLevel" data-active={active} data-fill={!active ? "none" : level < 2 && !next ? "half" : "full"}>{card}
    <span className="guildBoostTrack" aria-hidden><i /><span><BoostGemIcon size="xs" /></span></span></div>;
}

function BadgeCard({ guild, packs, onSelect }: { guild: Guild; packs: GuildSpacePowerup[]; onSelect: () => void }) {
  const { powerupEntitlements } = guildSpaceEntry(guild.id);
  const { active, cost, more, expiry } = badgeSummary(guild, packs, powerupEntitlements);
  return <BoostCard title={t("KC9HRW")} active={active} warning={!!expiry} art={() => <BadgeIcon width={56} height={56} aria-hidden />} onSelect={onSelect}
    status={<PowerupStatus cost={cost} more={more} expiry={expiry} label={active ? t("FFLkmx") : undefined} />} action={<Button fullWidth onClick={onSelect}>{t("/egwJA")}</Button>}>
    <Text variant="body-sm/normal" color={active ? "text-default" : "text-muted"}>{t("GJiSmP")}</Text>
  </BoostCard>;
}

function BoostSummary({ guild, account, admin, purchase }: { guild: Guild; account: string; admin: boolean; purchase: () => void }) {
  const member = useMember(guild.id, account);
  const boosting = member?.premium_since != null;
  const balance = admin && boostBalance(guild, guildSpaceEntry(guild.id).powerupEntitlements);
  return <section className="guildBoostSummary" data-compact={!balance || undefined}>
    {balance ? <>
      <header><Heading level={2} variant="heading-sm/semibold">{t("hjvcLO")}</Heading><Text variant="body-sm/medium"><Anchor href={help}>{t("Af7ye6")}</Anchor></Text></header>
      <dl>{([["BdRXZA", balance.available], ["xvgIVG", balance.spent], ["/F7Z2y", balance.total]] as const).map(([label, count]) =>
        <div key={label} data-available={label === "BdRXZA" || undefined}><dd><BoostGemIcon size="sm" aria-hidden /><Text tag="span" variant="body-lg/semibold" color="currentColor">{count}</Text></dd>
          <Text tag="dt" variant="body-sm/normal" color="text-muted">{t(label)}</Text></div>)}</dl>
    </> : <>
      <Text tag="h2" variant="body-md/semibold" color="text-strong">{t(boosting ? "KSWK1U" : "XXXX5l")}</Text>
      <Text variant="body-sm/normal">{tx(boosting ? "7fWTg4" : "7PXeeQ", { $link: (children, key) => <button type="button" className="guildBoostLearn" key={key} onClick={() => openBoostPerks(guild.id)}>{children}</button> })}</Text>
    </>}
    <Button fullWidth variant={balance ? "secondary" : "brand"} icon={BoostGemIcon} onClick={purchase}>{t("pkK7iZ")}</Button>
  </section>;
}

function BoostOverview({ guild, account, route }: { guild: Guild; account: string; route: Destination }) {
  const guildId = guild.id;
  const admin = useAccess(() => can(Permissions.ADMINISTRATOR, guild));
  const privateMode = useStreamerMode(hidePersonalInformation);
  const { entry, ready, pending, retry } = useServerCatalog(guildId);
  const { powerups, powerupError } = entry;
  const { levels, perks, packs } = useMemo(() => boostCatalog(powerups), [powerups]);
  const [selection, select] = useState<Selected>();
  const [purchase, setPurchase] = useState(false);
  const handled = useRef<Destination | null>(null);
  useEffect(() => {
    if (!ready || route === handled.current || purchase) return;
    handled.current = route;
    const skuId = selectedListing(powerups, packs, route.powerupId);
    select(skuId ? { skuId } : undefined);
  }, [ready, route, purchase, powerups, packs]);
  const close = () => select(undefined);
  const tags = guild.features.includes("GUILD_TAGS");
  const card = (item: GuildSpacePowerup) => <PowerupCard key={item.skuId} guild={guild} account={account} item={item} admin={admin} select={select} />;
  return <section className="guildBoostPage">
    <header className="roleStoreHeader"><BoostGemIcon size="md" aria-hidden /><h1>{t("yv3DJJ")}</h1></header>
    {pending && !powerups.size ? <Spinner aria-label={t("pfChQr")} /> : !pending && (!ready || !powerups.size) ?
      <div role="alert" className="boostError">{powerupError || t("ZF3EfP")}<Button variant="secondary" onClick={retry}>{t("w3ND8L")}</Button></div> :
      <div className="guildBoostLayout">
        <Scroller fade className="guildBoostListings">
          {!!levels.length && <section><Heading level={2} variant="heading-lg/semibold">{t("TXY/b0")}</Heading><Text variant="body-sm/normal">{t("aJv4PB")}</Text>
            <div className="guildBoostLevelRow" role="region" tabIndex={0} aria-label={t("TXY/b0")}>{levels.map(card)}</div>
          </section>}
          {!!perks.length && <section><Heading level={2} variant="heading-lg/semibold">{t("TV3Vm8")}</Heading><Text variant="body-sm/normal">{t("STx9hp")}</Text>
            <div className="guildBoostPerks">{perks.map((item) => item === badgeGroup ?
              <BadgeCard key={item} guild={guild} packs={packs} onSelect={() => select({ skuId: badgeGroup })} /> : card(item))}</div>
          </section>}
        </Scroller>
        <aside>
          <BoostSummary guild={guild} account={account} admin={admin} purchase={() => setPurchase(true)} />
          <BoostNotices guild={guild} admin={admin} />
          {!privateMode && <RecentBoosts guildId={guildId} count={guild.premium_subscription_count ?? 0} />}
        </aside>
      </div>}
    {selection?.skuId === badgeGroup ? <Modal title={t("KC9HRW")} size="large" className="guildBoostPacks" onClose={close}
      footer={admin && (tags || powerups.has(boostSKUs.tag)) ? <Button variant={tags ? "secondary" : "expressive"} icon={tags ? undefined : BoostGemIcon}
        onClick={() => {
          if (tags) { close(); openGuildSettings(guildId, "tag"); }
          else select({ skuId: boostSKUs.tag });
        }}>{t(tags ? "9CfkLO" : "+7XY31")}</Button> : undefined}>
      <p>{t("BBRFRd")}</p>
      {!tags && <p>{t("lvk1Gc")}</p>}
      <div className="guildBoostPerks">{packs.map(card)}</div>
    </Modal> : selection && <BoostDialog key={`${selection.skuId}:${selection.stage ?? "detail"}`} guildId={guildId} account={account}
      initialSkuId={selection.skuId} initialStage={selection.stage} missingBoosts={selection.missing} onClose={close} fromCatalog />}
    {purchase && <BoostPurchase guildId={guildId} account={account} required={1} onClose={() => setPurchase(false)}
      onComplete={async () => { await refreshBoostContext(guildId, account); setPurchase(false); }} />}
  </section>;
}

export function GuildBoostsPage({ route }: { route: Destination }) {
  const guild = useGuild(route.guildId);
  const account = useCurrentUser()?.id;
  const visible = useAccess(() => canUseMemberPages(route.guildId));
  const { active } = useServerSession(() => navigate(channelPath(null), { replace: true }));
  return guild && account && visible && active ? <BoostOverview guild={guild} account={account} route={route} /> : null;
}
