import { useEffect, useMemo, useState } from "react";
import { Anchor, Button, Modal, Spinner, Text } from "@/components/common";
import type { Channel, Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { BoostGemIcon, GiftIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { useChannel, useCurrentUser, useGuild, useSelectedChannelId } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { canUseMemberPages } from "@/stores/guildPages";
import { guildSpaceEntry, type GuildSpacePowerup } from "@/stores/guildSpace";
import { can } from "@/stores/permission";
import { getCurrentUserId } from "@/stores/user";
import { guildIconURL, Permissions } from "@/utils";
import { useGiftEnabled } from "@/views/billing/gifting/target";
import { openGift } from "@/views/composer/Creation";
import { useServerSession } from "@/views/guilds/ServerIconInput";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { refreshBoostContext } from "./actions";
import { BoostPurchase } from "./Checkout";
import { PowerupImage, useServerCatalog } from "./index";
import { boostActivation, boostSKUs } from "./model";
import { featuredPerks } from "./catalog";
import { useBoostSlots } from "./slots";
import { tierPerks } from "./tierPerks";
import "./overview.css";

function GiftAction({ channel }: { channel: Channel }) {
  const allowed = useGiftEnabled(channel);
  return allowed ? <Button variant="secondary" icon={GiftIcon} onClick={() => openGift(channel)}>{t("8MYSQw")}</Button> : null;
}

function PerkPreview({ guild, item, onBoost, onDetails }: {
  guild: Guild; item: GuildSpacePowerup; onBoost: () => void; onDetails?: () => void;
}) {
  const active = boostActivation(guild, item.skuId, guildSpaceEntry(guild.id).powerupEntitlements) !== "inactive";
  const [hovering, setHovering] = useState(false);
  return <article onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}>
    <div className="guildBoostArt"><PowerupImage powerup={item} animate={hovering} /></div>
    <h3>{item.title}</h3><p>{item.description}</p>
    <div className="boostCost"><BoostGemIcon size="sm" aria-hidden />{t("r9pa9K", { boostCount: item.cost })}
      {active && <span className="guildBoostActive">{t("pCMkDb")}</span>}</div>
    <Button onClick={onBoost}>{t("oPAx73")}</Button>
    {onDetails && <Button variant="secondary" onClick={onDetails}>{t("GoCQxU")}</Button>}
  </article>;
}

function PerksContent({ guild, purchase, close }: { guild: Guild; purchase: () => void; close: () => void }) {
  const user = useCurrentUser();
  const channel = useChannel(useSelectedChannelId());
  const admin = useAccess(() => can(Permissions.ADMINISTRATOR, guild));
  const hidden = useStreamerMode(hidePersonalInformation);
  const { entry: { powerups, powerupError }, pending, ready, retry } = useServerCatalog(guild.id);
  const { slots } = useBoostSlots(), own = slots.filter((slot) => slot.premium_guild_subscription?.guild_id === guild.id).length;
  const perks = useMemo(() => featuredPerks(powerups), [powerups]);
  function details(id: string) {
    if (!canUseMemberPages(guild.id)) return;
    close();
    navigate(`${channelPath(guild.id, "boosts")}?powerupId=${id}`);
  }
  return <Modal title={guild.name} size="xxl" className="boostPerks" onClose={close}>
    <div className="boostPerksHero">
      {guild.icon && <img width={64} height={64} src={guildIconURL(guild, 64)} alt="" />}
      <span className="boostCost"><BoostGemIcon size="sm" aria-hidden />{t("pob/cL", { subscriptions: guild.premium_subscription_count ?? 0 })}</span>
      {own > 0 && <Text variant="body-sm/normal" color="text-muted">{t("Jeto2u", { numSubscriptions: own })}</Text>}
      <h2>{t("N4sqzL")}</h2>
      <div className="boostPerksActions">
        <Button size="large" icon={BoostGemIcon} onClick={purchase}>{t("gKmQ1G")}</Button>
        {!hidden && user && (user.premium_type === 2 ? channel?.guild_id === guild.id && <GiftAction channel={channel} /> :
          <Button size="large" variant="secondary" onClick={openNitroPurchase}>{t("Q43TvC")}</Button>)}
      </div>
    </div>
    {pending ? <Spinner aria-label={t("pfChQr")} /> : !ready || !powerups.size ?
      <div className="boostError" role="alert">{powerupError || t("ZF3EfP")}<Button variant="link" onClick={retry}>{t("w3ND8L")}</Button></div> : <>
      <div className="boostPerksGrid">{boostSKUs.levels.map((id, i) => {
        const level = powerups.get(id);
        if (!level) return null;
        return <article key={id} data-active={(guild.premium_tier ?? 0) > i}>
          <PowerupImage powerup={level} /><h3>{level.title}</h3>
          <div className="boostCost"><BoostGemIcon size="sm" aria-hidden />{t("pob/cL", { subscriptions: [2, 7, 14][i] })}</div>
          <ul>{tierPerks(i === 0 ? 1 : i === 1 ? 2 : 3).map((perk) => <li key={perk}>{perk}</li>)}<li>{t("nIj3LZ")}</li></ul>
        </article>;
      })}</div>
      {!!perks.length && <section><h2>{t("wjI18Q")}</h2>
        <p>{tx("S562fn", { $link: (children, key) => <Anchor key={key} href="https://support.discord.com/hc/articles/360028038352">{children}</Anchor> })}</p>
        <div className="boostPerksGrid">{perks.map((item) => <PerkPreview key={item.skuId} guild={guild} item={item} onBoost={purchase}
          onDetails={admin ? () => details(item.skuId) : undefined} />)}</div>
      </section>}
    </>}
  </Modal>;
}

function BoostPerks({ guildId, account, close }: { guildId: string; account: string; close: () => void }) {
  const { active } = useServerSession(close, account);
  const guild = useGuild(guildId);
  const allowed = useAccess(() => canUseMemberPages(guildId));
  const [purchase, setPurchase] = useState(false);
  useEffect(() => { if (!allowed) close(); }, [allowed, close]);
  if (!allowed || !guild || !active) return null;
  return purchase ? <BoostPurchase guildId={guildId} account={account} required={1} onClose={() => setPurchase(false)}
    onComplete={async () => { await refreshBoostContext(guildId, account); close(); }} /> :
    <PerksContent guild={guild} close={close} purchase={() => setPurchase(true)} />;
}

export function openBoostPerks(guildId: string) {
  const account = getCurrentUserId();
  if (account && canUseMemberPages(guildId)) openModal((close) => <BoostPerks guildId={guildId} account={account} close={close} />);
}
