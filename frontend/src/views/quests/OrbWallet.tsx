import { useEffect, useRef, useState } from "react";
import { Anchor, Button, Tooltip } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { CheckmarkSmallBoldIcon, ChevronSmallRightIcon, NitroWheelIcon, OrbsIcon, XSmallIcon } from "@/icons";
import { navigate } from "@/router";
import { openNitroPurchase, openOrbMultiplierInfo } from "@/views/nitroOrbs";
import { useCurrentUser } from "@/stores/user";
import { useLurkingStore } from "@/stores/lurking";
import { acknowledgeOrbAchievements, claimOrbAchievement, fetchOrbAchievements, fetchOrbWalletMetadata, useOrbBalance, useOrbStore, useOrbWalletEnabled } from "@/stores/orbs";
import "./quests.css";

export interface OrbWalletProps {
  acknowledgeOnOpen?: boolean;
  onClose: () => void;
  onNavigateToQuests: () => void;
  onNavigateToNitro: (target: { section?: string; perk?: string }) => void;
}
export function OrbWallet({ onClose, onNavigateToQuests, onNavigateToNitro, acknowledgeOnOpen = true }: OrbWalletProps) {
  const { balance, refresh } = useOrbBalance(), state = useOrbStore(), enabled = useOrbWalletEnabled();
  const user = useCurrentUser(), session = useLurkingStore();
  const [error, setError] = useState<string | null>(null);
  const [hidePromotion, setHidePromotion] = useState(false);
  const premium = user?.premium_type === 2, claimedAccount = !!(user?.email || user?.phone);
  const loaded = useRef<{ generation: number; account: string; read: Promise<unknown> }>(undefined);
  useEffect(() => {
    if (!enabled || !user || !session.connected || !session.sessionId) return;
    let canceled = false;
    if (loaded.current?.generation !== session.generation || loaded.current.account !== user.id) {
      const list = useOrbStore.getState().achievementsLoaded ? undefined : fetchOrbAchievements();
      loaded.current = { generation: session.generation, account: user.id, read: Promise.all([list, fetchOrbWalletMetadata()]) };
    }
    void loaded.current.read.then(() => {
      if (!canceled && acknowledgeOnOpen && session.generation === useLurkingStore.getState().generation) return acknowledgeOrbAchievements();
    })
      .catch((failure: unknown) => { if (!canceled) setError(failure instanceof Error ? failure.message : t("xSCvBf")); });
    return () => { canceled = true; };
  }, [enabled, user?.id, session.generation, session.connected, acknowledgeOnOpen]);
  const achievements = state.achievements.filter((entry) => entry.status == null || [0, 1, 2, 5].includes(entry.status));
  async function retry() {
    const generation = session.generation;
    setError(null);
    try { await Promise.all([refresh(), ...(enabled ? [fetchOrbAchievements(), fetchOrbWalletMetadata()] : [])]); }
    catch (failure) { if (generation === useLurkingStore.getState().generation) setError(failure instanceof Error ? failure.message : t("xSCvBf")); }
  }
  function shop() { onClose(); navigate("/shop?tab=orbs"); }
  function nitro() { onClose(); openNitroPurchase(); }
  function multiplier() { onClose(); if (state.nitroMultiplier != null) openOrbMultiplierInfo(state.nitroMultiplier, premium ? "NITRO" : "UPSELL"); else onNavigateToNitro({ section: "orbs" }); }
  return <section className="orb-wallet" aria-label={t("XKj5L9")}>
    <header className="orb-wallet-balance"><OrbsIcon size="lg" /><div><span className="hiddenVisually">{balance == null ? t("cKwv4k") : t("zPaLL9", { balance })}</span><strong aria-hidden="true">{balance == null ? t("pfChQr") : new Intl.NumberFormat(getLocale()).format(balance)}</strong></div></header>
    {enabled && !hidePromotion && (!premium || balance != null && balance >= 2800) && <section className="orb-wallet-promotion">
      <Button variant="icon-only" icon={XSmallIcon} className="orb-promotion-close" aria-label={t("cpT0Cq")} onClick={() => setHidePromotion(true)} />
      <h3>{t(!premium ? "JZycSO" : "v8QrJf")}</h3>
      <p>{!premium ? t("Ba/7wO", { multiplier: state.nitroMultiplier ?? 1 }) : t("HACucK")}</p>
      <Button variant="secondary" size="small" onClick={premium ? shop : nitro}>{t(premium ? "7raRgL" : "U9UQJE")}</Button>
    </section>}
    {(error != null || state.error != null || state.achievementError != null) && <div role="alert"><p>{error ?? (state.achievementError instanceof Error ? state.achievementError.message : t("xSCvBf"))}</p><Button variant="link" size="small" onClick={() => void retry()}>{t("wzzjk9")}</Button></div>}
    {enabled && <section className="orb-wallet-challenges" aria-busy={state.achievementsLoading}>
      <header><h3>{t("H6Ny8N")}{state.unread?.has_unclaimed_achievements && <span className="orb-unread" aria-label={t("k6h2J3")} />}</h3>
        {state.nitroMultiplier != null && <Tooltip text={t(premium ? "p9PPYD" : "1JZfaU", { multiplier: state.nitroMultiplier })}><Button size="tiny" variant="secondary" icon={NitroWheelIcon} onClick={multiplier}>{t(premium ? "OHLdjq" : "WOMrJf", { multiplier: state.nitroMultiplier })}</Button></Tooltip>}
      </header>
      {!claimedAccount && <p role="status">{t("qxk9zo")}</p>}
      {!state.achievementsLoaded && state.achievementsLoading ? <p role="status">{t("rTJgQ3")}</p> : achievements.length ? <ul>{achievements.map((achievement) => {
        const claimable = achievement.status === 2, pending = state.pendingClaims.has(achievement.achievement_identifier), busy = state.claiming.has(achievement.achievement_identifier);
        const discover = String(achievement.achievement_definition_id) === "1531422538125676709" ? nitro : ["1531422538125676707", "1531422538125676708"].includes(String(achievement.achievement_definition_id)) ? shop : null;
        return <li key={achievement.achievement_identifier} className={claimable ? "orb-challenge-completed" : undefined}>
          <span className="orb-challenge-marker">{claimable ? <CheckmarkSmallBoldIcon /> : <OrbsIcon />}</span>
          <div className="orb-challenge-description"><strong>{achievement.title}</strong><span>{tx(claimable ? "h2qWpS" : "B8Fxns", { orbAmount: achievement.reward_amount, orbIconHook: () => <OrbsIcon size="xs" /> })}</span></div>
          {pending ? <span role="status">{t("BDSBvE")}</span> : claimable ? <Button size="small" disabled={!claimedAccount || !session.connected || !session.sessionId || busy} submitting={busy} onClick={() => {
            const generation = session.generation;
            setError(null);
            void claimOrbAchievement(achievement.achievement_identifier).catch((failure: unknown) => { if (generation === useLurkingStore.getState().generation) setError(failure instanceof Error ? failure.message : t("FYb5rH")); });
          }}>{t("WmfVjs")}</Button> : discover && <Button variant="icon-only" icon={ChevronSmallRightIcon} aria-label={achievement.title} onClick={discover} />}
        </li>;
      })}</ul> : !state.achievementError && <div className="orb-wallet-empty"><strong>{t("xOP5OP")}</strong><p>{t("XW2CuY")}</p></div>}
    </section>}
    <footer><div><Button variant="secondary" onClick={() => { onClose(); onNavigateToQuests(); }}>{t("JALI2K")}</Button><Button variant="secondary" onClick={shop}>{t("pWG4ze")}</Button></div>
      {state.totalRedeemed != null && <span>{t("B5tZXw", { orbAmount: state.totalRedeemed })}</span>}
      <Anchor href="https://support.discord.com/hc/en-us/articles/30593690165783-Discord-Orbs-FAQ#h_01M3WB2TWDD7WVN8ETJCW2PKDM" target="_blank" rel="noreferrer">{t("5qZv9E")}</Anchor>
      <Button variant="link" size="small" disabled={state.loading || state.achievementsLoading} onClick={() => void retry()}>{t("wzzjk9")}</Button>
    </footer>
  </section>;
}
