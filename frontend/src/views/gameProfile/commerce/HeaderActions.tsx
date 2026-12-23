import { useState } from "react";
import { Anchor, Button, Popout, Spinner } from "@/components/common";
import { OrbsIcon, WrenchIcon } from "@/icons";
import { toggleSDKTools, useSDKAccess, useSDKTools } from "@/stores/sdkTools";
import { getLocale, t, tx } from "@/i18n";
import { navigate } from "@/router";
import { useExperimentBucket } from "@/stores/experiments";
import { useOrbBalance } from "@/stores/orbs";
import { useCurrentUser } from "@/stores/user";
import { useProgramRewards } from "@/stores/programRewards";
import type { GameRecord } from "@/discord/games";
import { OrbWallet } from "@/views/quests/OrbWallet";
import { isNitroRewardBeforeCutoff, NitroRewardProgress, useNitroOrbsExperience } from "@/views/nitroOrbs";
import { useGameStorefront } from "./store";

export function ShopOrbBalance({ onClose }: { onClose?: () => void }) {
  function onNavigateToQuests() { onClose?.(); navigate("/quest-home"); }
  function onNavigateToNitro({ section, perk }: { section?: string; perk?: string }) {
    const query = new URLSearchParams();
    if (section) query.set("section", section);
    if (perk) query.set("perk", perk);
    onClose?.();
    navigate(`/store${query.size ? `?${query}` : ""}`);
  }
  const { balance, refresh } = useOrbBalance();
  const { programReward, daysUntilReward, passesGeneralUIInvariant } = useProgramRewards();
  const user = useCurrentUser();
  const premium = user?.premium_type === 2;
  const experience = useNitroOrbsExperience();
  const showReward = premium && passesGeneralUIInvariant && programReward && daysUntilReward != null &&
    (experience === "default" || experience === "deprecated" && isNitroRewardBeforeCutoff(programReward.next_reward_date ?? null));
  const [error, setError] = useState("");
  const wallet = useExperimentBucket("2026-07-orbchievements") === 1;
  if (!user) return null;
  return <Popout position="bottom" align="right" renderPopout={({ closePopout }) => wallet ?
    <OrbWallet onClose={closePopout} onNavigateToQuests={() => { closePopout(); onNavigateToQuests(); }} onNavigateToNitro={(target) => { closePopout(); onNavigateToNitro(target); }} /> :
    <div className="gameCommerceBalanceMenu">
      {balance == null ? <Spinner /> : <><strong>{balance.toLocaleString(getLocale())}</strong><span>{t("KclK9z")}</span></>}
      {error && <div role="alert">{error}</div>}
      {balance == null && <Button variant="link" onClick={() => { setError(""); void refresh().catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load Orbs balance.")); }}>{t("w3ND8L")}</Button>}
      <Button onClick={() => { closePopout(); onNavigateToQuests(); }}>{t("VC4Mq0")}</Button>
      {showReward && <><p>{experience === "default" ? tx("AvL/At", {
        days: Math.max(1, daysUntilReward),
        deepLinkToNitroOrbs: (children, key) => <Button key={key} variant="link" onClick={() => { closePopout(); onNavigateToNitro({ perk: "nitroOrbsRewards" }); }}>{children}</Button>,
      }) : tx("bkU5si", { orbAmount: programReward.reward_amount, days: Math.max(1, daysUntilReward) })}</p><NitroRewardProgress /></>}
      <p>{!user?.premium_type ? tx("juvXqj", {
        deepLinkToNitroOrbs: (children, key) => <Button key={key} variant="link" onClick={() => { closePopout(); onNavigateToNitro({ section: "orbs" }); }}>{children}</Button>,
      }) : tx("fhAVek", {
        helpdeskArticle: "https://support.discord.com/hc/en-us/articles/30593690165783",
        $link: (children, key, url) => <Anchor key={key} href={url} target="_blank" rel="noreferrer">{children}</Anchor>,
      })}</p>
    </div>}>
    <Button variant="overlay-secondary" size="small" icon={OrbsIcon} aria-label={balance == null ? t("cKwv4k") : t("zPaLL9", { balance })}>{balance?.toLocaleString(getLocale()) ?? t("pfChQr")}</Button>
  </Popout>;
}

export function GameCommerceHeaderActions({ game, onClose }: { game: GameRecord | string; onClose?: () => void }) {
  const { applicationId, account, config } = useGameStorefront(game);
  const guildId = config?.value?.storefronts.find((entry) => entry.application_id === applicationId)?.guild_id;
  const access = useSDKAccess(applicationId, guildId);
  const open = useSDKTools((s) => s.panel?.applicationId === applicationId);
  if (!applicationId || !account) return null;
  return <>
    <ShopOrbBalance onClose={onClose} />
    {access.visible && <Button variant="overlay-secondary" size="small" className="gameShopDevtools" aria-pressed={open} icon={WrenchIcon}
      aria-label={t("QexSCe")} onClick={() => toggleSDKTools(applicationId, guildId)}>{t("QexSCe")}</Button>}
  </>;
}
