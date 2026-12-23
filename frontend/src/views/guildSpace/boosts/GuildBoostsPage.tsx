import { useEffect, useMemo, useRef, useState } from "react";
import { Anchor, Button, Modal, Scroller, Spinner } from "@/components/common";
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
import { BoostDialog, PowerupImage, PowerupToggleLabel, useServerCatalog } from "./index";
import { boostActivation, boostBalance, boostSKUs, configurablePowerup } from "./model";
import { BoostNotices } from "./BoostNotices";
import { RecentBoosts } from "./RecentBoosts";
import "./overview.css";

type Destination = Extract<Route, { name: "boosts" }>;
const help = "https://support.discord.com/hc/articles/360028038352";

function PowerupStatus({ expiry, label }: { expiry?: string | null; label?: string }) {
  if (expiry) return <span className="guildBoostEnding"><CircleErrorIcon size="xs" aria-hidden />{t("ol/ao/", {
    dateString: new Date(expiry).toLocaleDateString(getLocale(), { month: "2-digit", day: "2-digit" }),
  })}</span>;
  return label ? <span className="guildBoostActive"><CircleCheckIcon size="xs" aria-hidden />{label}</span> : null;
}

function PowerupCard({ guild, item, admin, onSelect }: { guild: Guild; item: GuildSpacePowerup; admin: boolean; onSelect: () => void }) {
  const [hovering, setHovering] = useState(false);
  const { powerupEntitlements: entitlements, powerups } = guildSpaceEntry(guild.id);
  const active = boostActivation(guild, item.skuId, entitlements);
  const expiry = entitlements.find((entry) => entry.sku_id === item.skuId)?.ends_at;
  const included = active === "level";
  const label = included ? t("WRRYUT", { perkName: powerups.get(boostSKUs.levels[2])?.title ?? t("BfF6ED") }) : t("FFLkmx");
  return <button type="button" className="guildBoostCard" data-active={active !== "inactive"} onClick={onSelect}
    onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}>
    <span className="guildBoostArt"><PowerupImage powerup={item} animate={hovering} /></span>
    <strong>{item.title}</strong>
    {item.description && <span className="guildBoostDescription">{item.description}</span>}
    <span className="guildBoostStatus">
      {!included && <span className="boostCost"><BoostGemIcon size="sm" aria-hidden />{item.cost}</span>}
      <PowerupStatus expiry={expiry} label={active === "inactive" ? undefined : label} />
    </span>
    <span className="guildBoostViewPacks">{admin && active !== "inactive" && configurablePowerup(item.skuId) ? t("g5Ds69") :
      admin && active === "inactive" ? <PowerupToggleLabel active={false} cost={item.cost} /> : t(admin || item.type === "level" ? "0Q61kF" : "Xa11Ep")}</span>
  </button>;
}

function BadgeCard({ guild, packs, onSelect }: { guild: Guild; packs: GuildSpacePowerup[]; onSelect: () => void }) {
  const { powerupEntitlements } = guildSpaceEntry(guild.id);
  const { active, cost, more, expiry } = badgeSummary(guild, packs, powerupEntitlements);
  return <button type="button" className="guildBoostCard" data-active={active} onClick={onSelect}>
    <span className="guildBoostArt"><BadgeIcon width={56} height={56} aria-hidden /></span>
    <strong>{t("KC9HRW")}</strong><span className="guildBoostDescription">{t("GJiSmP")}</span>
    <span className="guildBoostStatus">
      <span className="boostCost"><BoostGemIcon size="sm" aria-hidden />{cost}{more && "+"}</span>
      <PowerupStatus expiry={expiry} label={active ? t("FFLkmx") : undefined} />
    </span>
    <span className="guildBoostViewPacks">{t("/egwJA")}</span>
  </button>;
}

function BoostSummary({ guild, account, admin, purchase }: { guild: Guild; account: string; admin: boolean; purchase: () => void }) {
  const member = useMember(guild.id, account);
  const boosting = member?.premium_since != null;
  const balance = admin && boostBalance(guild, guildSpaceEntry(guild.id).powerupEntitlements);
  return <section className="guildBoostSummary">
    {balance ? <>
      <header><h2>{t("hjvcLO")}</h2><Anchor href={help}>{t("Af7ye6")}</Anchor></header>
      <dl>{([["BdRXZA", balance.available], ["xvgIVG", balance.spent], ["/F7Z2y", balance.total]] as const).map(([label, count]) =>
        <div key={label}><dt>{t(label)}</dt><dd><BoostGemIcon size="sm" aria-hidden />{count}</dd></div>)}</dl>
    </> : <>
      <h2>{t(boosting ? "KSWK1U" : "XXXX5l")}</h2>
      <p>{tx(boosting ? "7fWTg4" : "7PXeeQ", { $link: (children, key) => <button type="button" className="guildBoostLearn" key={key} onClick={() => openBoostPerks(guild.id)}>{children}</button> })}</p>
    </>}
    <Button size="large" icon={BoostGemIcon} onClick={purchase}>{t("pkK7iZ")}</Button>
  </section>;
}

function BoostOverview({ guild, account, route }: { guild: Guild; account: string; route: Destination }) {
  const guildId = guild.id;
  const admin = useAccess(() => can(Permissions.ADMINISTRATOR, guild));
  const privateMode = useStreamerMode(hidePersonalInformation);
  const { entry, ready, pending, retry } = useServerCatalog(guildId);
  const { powerups, powerupError } = entry;
  const { levels, perks, packs } = useMemo(() => boostCatalog(powerups), [powerups]);
  const [selection, select] = useState<string>();
  const [purchase, setPurchase] = useState(false);
  const handled = useRef<Destination | null>(null);
  useEffect(() => {
    if (!ready || route === handled.current || purchase) return;
    handled.current = route;
    select(selectedListing(powerups, packs, route.powerupId));
  }, [ready, route, purchase, powerups, packs]);
  const close = () => select(undefined);
  const tags = guild.features.includes("GUILD_TAGS");
  const card = (item: GuildSpacePowerup) => <PowerupCard key={item.skuId} guild={guild} item={item} admin={admin} onSelect={() => select(item.skuId)} />;
  return <section className="guildBoostPage">
    <header className="roleStoreHeader"><BoostGemIcon size="md" aria-hidden /><h1>{t("yv3DJJ")}</h1></header>
    {pending && !powerups.size ? <Spinner aria-label={t("pfChQr")} /> : !pending && (!ready || !powerups.size) ?
      <div role="alert" className="boostError">{powerupError || t("ZF3EfP")}<Button variant="secondary" onClick={retry}>{t("w3ND8L")}</Button></div> :
      <div className="guildBoostLayout">
        <Scroller fade className="guildBoostListings">
          {!!levels.length && <section><h2>{t("TXY/b0")}</h2><p>{t("aJv4PB")}</p>
            <div className="guildBoostLevelRow" role="region" tabIndex={0} aria-label={t("TXY/b0")}>{levels.map(card)}</div>
          </section>}
          {!!perks.length && <section><h2>{t("TV3Vm8")}</h2><p>{t("STx9hp")}</p>
            <div className="guildBoostPerks">{perks.map((item) => item === badgeGroup ?
              <BadgeCard key={item} guild={guild} packs={packs} onSelect={() => select(badgeGroup)} /> : card(item))}</div>
          </section>}
        </Scroller>
        <aside>
          <BoostSummary guild={guild} account={account} admin={admin} purchase={() => setPurchase(true)} />
          <BoostNotices guild={guild} admin={admin} />
          {!privateMode && <RecentBoosts guildId={guildId} count={guild.premium_subscription_count ?? 0} />}
        </aside>
      </div>}
    {selection === badgeGroup ? <Modal title={t("KC9HRW")} size="large" className="guildBoostPacks" onClose={close}
      footer={admin && (tags || powerups.has(boostSKUs.tag)) ? <Button variant={tags ? "secondary" : "brand"} icon={tags ? undefined : BoostGemIcon}
        onClick={() => {
          if (tags) { close(); openGuildSettings(guildId, "tag"); }
          else select(boostSKUs.tag);
        }}>{t(tags ? "9CfkLO" : "+7XY31")}</Button> : undefined}>
      <p>{t("BBRFRd")}</p>
      {!tags && <p>{t("lvk1Gc")}</p>}
      <div className="guildBoostPerks">{packs.map(card)}</div>
    </Modal> : selection && <BoostDialog key={selection} guildId={guildId} account={account} initialSkuId={selection} onClose={close} fromCatalog />}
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
