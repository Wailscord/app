import { useEffect, useMemo, useState } from "react";
import { Anchor, Button, Modal, Spinner, Text, TextButton, Heading } from "@/components/common";
import type { Channel, Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { BoostGemIcon, GiftIcon, CircleCheckIcon } from "@/icons";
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
  return <article className="boostPerkCard" onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}>
    <div className="guildBoostArt"><PowerupImage powerup={item} animate={hovering} /></div>
    <div className="boostPerkText">
      <Heading level={3} variant="heading-lg/semibold">{item.title}</Heading>
      <Text variant="body-md/medium" color="text-muted">{item.description}</Text>
      <div className="boostPerkBadges">
        <span><BoostGemIcon size="xs" color="var(--guild-boosting-pink)" aria-hidden /><Text tag="span" variant="body-sm/semibold" color="text-muted">{t("r9pa9K", { boostCount: item.cost })}</Text></span>
        {active && <span data-active><CircleCheckIcon size="xs" aria-hidden /><Text tag="span" variant="body-sm/semibold" color="currentColor">{t("pCMkDb")}</Text></span>}
      </div>
    </div>
    <div className="boostPerkButtons"><Button fullWidth onClick={onBoost}>{t("oPAx73")}</Button>
      {onDetails && <Button fullWidth variant="secondary" onClick={onDetails}>{t("GoCQxU")}</Button>}</div>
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
  return <Modal aria-label={guild.name} size="xxl" className="boostPerks" onClose={close}>
    <div className="boostPerksHero">
      {guild.icon && <img width={70} height={70} src={guildIconURL(guild, 64)} alt="" />}
      <div><Heading level={2} variant="heading-lg/semibold">{guild.name}</Heading>
        <span className="boostPerksCount"><BoostGemIcon size="custom" width={18} height={18} color="var(--guild-boosting-pink)" aria-hidden /><Text tag="span" variant="body-md/semibold">{t("pob/cL", { subscriptions: guild.premium_subscription_count ?? 0 })}</Text></span>
      {own > 0 && <Text variant="body-sm/normal" color="text-muted">{t("Jeto2u", { numSubscriptions: own })}</Text>}</div>
      <h1>{t("N4sqzL")}</h1>
      <div className="boostPerksActions">
        <Button variant="expressive" icon={BoostGemIcon} onClick={purchase}>{t("gKmQ1G")}</Button>
        {!hidden && user && (user.premium_type === 2 ? channel?.guild_id === guild.id && <GiftAction channel={channel} /> :
          <Button variant="secondary" onClick={openNitroPurchase}>{t("Q43TvC")}</Button>)}
      </div>
    </div>
    {pending ? <Spinner aria-label={t("pfChQr")} /> : !ready || !powerups.size ?
      <div className="boostError" role="alert">{powerupError || t("ZF3EfP")}<TextButton onClick={retry}>{t("w3ND8L")}</TextButton></div> : <>
      <div className="boostLevelCards">{boostSKUs.levels.map((id, i) => {
        const level = powerups.get(id);
        if (!level) return null;
        const active = (guild.premium_tier ?? 0) > i, color = active ? "text-default" : "text-muted";
        return <article key={id} className="boostLevelCard" data-active={active}>
          <span className="guildBoostTrack" aria-hidden><i /><span><BoostGemIcon size="sm" /></span></span>
          <header><Heading level={3} variant="heading-xl/semibold" color={active ? "text-strong" : "text-muted"}>{level.title}</Heading>
            <span><BoostGemIcon size="xs" aria-hidden /><Text tag="span" variant="body-md/medium" color="currentColor">{t("pob/cL", { subscriptions: [2, 7, 14][i] })}</Text></span></header>
          <ul>{tierPerks(i === 0 ? 1 : i === 1 ? 2 : 3).map(({ icon: Icon, text }) => <li key={text}><Icon size="sm" color={`var(--${color})`} aria-hidden /><Text tag="span" variant="body-md/medium" color={color}>{text}</Text></li>)}
            <li><Text tag="span" variant="body-md/medium" color="text-muted">{t("nIj3LZ")}</Text></li></ul>
        </article>;
      })}</div>
      {!!perks.length && <section><Heading level={2} variant="heading-xxl/semibold">{t("wjI18Q")}</Heading>
        <Text variant="body-md/medium" color="text-muted">{tx("S562fn", { $link: (children, key) => <Anchor key={key} href="https://support.discord.com/hc/articles/360028038352">{children}</Anchor> })}</Text>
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
