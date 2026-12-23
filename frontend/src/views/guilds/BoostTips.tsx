import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { Button, DiscoveryCoachmark } from "@/components/common";
import { showToast } from "@/extensions/registry";
import type { Guild } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { proxied } from "@/platform/native";
import { channelPath, navigate } from "@/router";
import { useCurrentUser } from "@/stores";
import { squadRole } from "@/stores/actions/billing";
import { almostReached, almostTipDue, boostNews, dismissAlmostTip, dismissGuildTip, dismissNewsTip, guildTipDismissed, newPerkVersion, newsTipDue } from "@/stores/boostTips";
import { DiscoveryContent, dismissDiscoveryContent, dismissVersion, NEW_BOOST_PERK, useDiscoveryContent, useVersionDismissed } from "@/stores/discovery";
import { guildSpaceEntry, loadGuildSpacePowerups, useGuildSpaceStore, type GuildSpacePowerup } from "@/stores/guildSpace";
import { useUserSettingsStore } from "@/stores/userSettings";
import { BoostPurchase } from "@/views/guildSpace/boosts/Checkout";
import { refreshBoostContext, togglePowerup } from "@/views/guildSpace/boosts/actions";
import { PowerupImage } from "@/views/guildSpace/boosts/index";
import { boostSKUs } from "@/views/guildSpace/boosts/model";
import { billingError } from "@/views/billing/data";
import { EnlargeArt } from "./EnlargeArt";
import { openModal } from "@/views/menus/shared";

const content = "https://cdn.discordapp.com/assets/content/";
const perksArt = `${content}ec10ea6e7609350fe848bf7497aba0ab1748521370f7e1f5fd257df714ff9c4c.gif`;
const packArt = ["477c3ad9764f37e0991cbcd8a222b8270988e9dd81e5bb3a88f47944fd5e1c4d.gif", "196e929b196180fe33dc1fca35f40478270ff03434e24f72ca3cc64ee94222b4.png"];
const uploadArt = "838731e8db0e1b209bb8b20d5acefb9effe09952f60a13067ab7ad92887b39ad.png";
const failed = (error: unknown) => showToast(billingError(error), { kind: "error" });

interface Tip { title: string; body: string; art: ReactNode; label: MessageKey; act(): void | Promise<void>; dismiss(): Promise<unknown> }
const image = (src: string) => <img src={proxied(src)} alt="" />;

function newPerkTip(version: number, open: (id?: string) => void): Tip {
  const uploads = version === 5;
  return { title: t(uploads ? "rp0Ff1" : "kA2c+n"), body: t(uploads ? "3L/DZq" : "TUilLj"), art: image(content + (uploads ? uploadArt : packArt[version === 4 ? 1 : 0])), label: "RzWDqY",
    act: () => open(uploads ? boostSKUs.uploads : boostSKUs.badgePacks[version === 4 ? 2 : 0]), dismiss: () => dismissVersion(NEW_BOOST_PERK, version) };
}
function purchasableText(powerups: GuildSpacePowerup[]) {
  const [perk, perk2, perk3] = powerups.map((powerup) => powerup.title);
  return perk3 ? t("6Sv+3M", { perk, perk2, perk3 }) : perk2 ? t("wcQOqC", { perks: `${perk} & ${perk2}` }) : t("ZF8NT6", { perk });
}
function openPurchase(guildId: string, account: string, required: number) {
  openModal((close) => <BoostPurchase guildId={guildId} account={account} required={required} onClose={close}
    onComplete={async () => { await refreshBoostContext(guildId, account); close(); }} />);
}

function useBoostTip(guild: Guild): Tip | undefined {
  const guildId = guild.id, user = useCurrentUser();
  useGuildSpaceStore((state) => state.v);
  useUserSettingsStore((state) => state.v);
  const [pick] = useState(() => Math.random());
  const { powerups, powerupEntitlements: entitlements, powerupStatus } = guildSpaceEntry(guildId);
  const loaded = powerupStatus === "success", perks = { guild, powerups, entitlements };
  const intro = useDiscoveryContent(DiscoveryContent.GUILD_POWERUP_PERKS_COACHMARK, loaded);
  const version = loaded ? newPerkVersion(perks) : 0, versionSeen = useVersionDismissed(NEW_BOOST_PERK, version);
  if (!loaded || !user) return;
  const open = (id?: string) => navigate(`${channelPath(guildId, "boosts")}${id ? `?powerupId=${id}` : ""}`);
  if (intro) return { title: t("QpQBPQ"), body: t("6hn0xF"), art: <EnlargeArt src={perksArt} name={t("QpQBPQ")} />, label: "RzWDqY", act: () => open(), dismiss: () => dismissDiscoveryContent(DiscoveryContent.GUILD_POWERUP_PERKS_COACHMARK) };
  if (version && !versionSeen) return newPerkTip(version, open);
  const almost = squadRole(user) !== "member" && almostTipDue(guildId) ? almostReached(perks) : [];
  const near = almost[Math.floor(pick * almost.length)];
  if (near) return { title: t("n37JhA"), body: t("Yr1ogl", { boostCount: near.missing, perkName: near.powerup.title }), art: <PowerupImage powerup={near.powerup} />, label: "oPAx73",
    act: () => openPurchase(guildId, user.id, near.missing), dismiss: () => dismissAlmostTip(guildId) };
  const news = newsTipDue() ? boostNews(perks, (id) => guildTipDismissed(guildId, id)) : undefined;
  if (!news) return;
  const dismiss = async () => { await dismissGuildTip(guildId, news.content); await dismissNewsTip(); };
  if (news.kind === "reached") return { title: t("Zg/m9K", { perkName: news.powerup.title }), body: t("1EGXSK", { perkName: news.powerup.title }), art: <PowerupImage powerup={news.powerup} />,
    label: "RzWDqY", act: () => open(news.powerup.skuId), dismiss };
  const [first, ...more] = news.powerups;
  return { title: t("LmpChE", { guildName: guild.name }), body: purchasableText(news.powerups), art: <PowerupImage powerup={first} />, dismiss, label: more.length ? "RzWDqY" : "gSxlHf",
    act: more.length ? () => open() : async () => { await togglePowerup(guildId, user.id, first.skuId, true); } };
}

export function BoostTip({ guild, target }: { guild: Guild; target: RefObject<HTMLElement | null> }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => { void loadGuildSpacePowerups(guild.id).catch(() => { }); }, [guild.id]);
  const tip = useBoostTip(guild);
  if (!tip) return null;
  const dismiss = () => { void tip.dismiss().catch(() => { }); };
  async function act() {
    if (!tip) return;
    setBusy(true);
    try { await tip.act(); dismiss(); }
    catch (error) { failed(error); }
    finally { setBusy(false); }
  }
  return <DiscoveryCoachmark shown target={target} gradient="pink" graphicSize="lg" dismissOnScroll title={tip.title} body={tip.body} graphic={tip.art} onClose={dismiss}
    actions={<Button fullWidth submitting={busy} onClick={() => void act()}>{t(tip.label)}</Button>} />;
}
