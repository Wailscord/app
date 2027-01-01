import { useEffect, useRef, useState, type ReactNode } from "react";
import { Anchor, Button, Clickable, Text, cx } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { ChevronSmallRightIcon, CircleInformationIcon, NitroWheelIcon, OrbsIcon, QuestsIcon, ShopIcon, TrophyIcon, WarningIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigate, useRoute } from "@/router";
import { isNitroRewardBeforeCutoff, openNitroPurchase, openOrbMultiplierInfo, useNitroOrbs } from "@/views/nitroOrbs";
import { useCurrentUser } from "@/stores/user";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useLurkingStore } from "@/stores/lurking";
import { acknowledgeOrbAchievements, claimOrbAchievement, fetchOrbAchievements, fetchOrbWalletMetadata, useOrbBalance, useOrbStore, useOrbWalletEnabled, type OrbAchievement } from "@/stores/orbs";
import { settingError } from "@/views/settings/prefs";
import "./quests.css";

const art = (name: string) => proxied(`https://cdn.discordapp.com/assets/content/${name}`);
const glyph = art("fb761d9c206f93cd8c4e7301798abe3f623039a4054f2e7accd019e1bb059fc8.webm");
const coin = art("39957396a3a99aa230ad8b925b03ccdf974e156a75357df8491e577903c1b782.png");
const nitroGoal = "1531422538125676709", shopGoals = ["1531422538125676707", "1531422538125676708"];

export interface OrbWalletProps {
  acknowledgeOnOpen?: boolean;
  onClose: () => void;
  onNavigateToQuests: () => void;
  onNavigateToNitro: (target: { section?: string; perk?: string }) => void;
}
function WalletNotice({ warning, children }: { warning: boolean; children: ReactNode }) {
  const Icon = warning ? WarningIcon : CircleInformationIcon;
  return <div className="orb-wallet-notice" data-warning={warning || undefined} role="status"><Icon size="xs" aria-hidden />
    <Text tag="span" variant="body-sm/medium" color="text-strong">{children}</Text></div>;
}

function Promotion({ nitro, multiplier, onAction, onClose }: { nitro: boolean; multiplier: number; onAction: () => void; onClose: () => void }) {
  return <section className="orb-wallet-promotion" data-nitro={nitro || undefined}>
    <Button variant="icon-only" size="small" icon={XSmallIcon} className="orb-promotion-close" aria-label={t("cpT0Cq")} onClick={onClose} />
    <div><img alt={t(nitro ? "FkfrRH" : "qa1xyr")} src={proxied(nitro ? "/assets/f8551ca1f5a2a64d.svg" : "/assets/9154dc667efebbee.svg")} />
      <div><Text variant="body-md/semibold">{t(nitro ? "ZqCAos" : "v8QrJf")}</Text>
        <Text variant="body-xs/medium">{nitro ? t("BzzCNE", { multiplier }) : t("HACucK")}</Text></div></div>
    <Button variant={nitro ? "expressive" : "brand"} size="small" fullWidth icon={nitro ? NitroWheelIcon : ShopIcon} onClick={onAction}>{t(nitro ? "U9UQJE" : "7raRgL")}</Button>
  </section>;
}

function RewardTag() {
  const { showReward, rewards, deprecated } = useNitroOrbs();
  const date = rewards.programReward?.next_reward_date ?? null;
  if (!showReward || rewards.daysUntilReward == null || deprecated && !isNitroRewardBeforeCutoff(date)) return null;
  const Icon = deprecated ? CircleInformationIcon : NitroWheelIcon;
  return <div className="orb-wallet-tag"><Icon size="xs" color="var(--icon-subtle)" aria-hidden />
    <Text variant="body-xs/medium" color="text-subtle">{t(deprecated ? "bkU5si" : "04j3XV", { orbAmount: rewards.programReward?.reward_amount ?? 0, days: Math.max(1, rewards.daysUntilReward) })}</Text></div>;
}

function Challenge({ achievement, pending, busy, disabled, onClaim, onDiscover }: {
  achievement: OrbAchievement; pending: boolean; busy: boolean; disabled: boolean; onClaim: () => void; onDiscover?: () => void;
}) {
  const claimable = achievement.status === 2, [hovered, setHovered] = useState(false), open = claimable || pending ? undefined : onDiscover;
  const body = <>
    <span className={cx("orb-challenge-marker", claimable && "orb-challenge-completed")}>{claimable && <span className="hiddenVisually">{t("k6h2J3")}</span>}
      <span><video key={hovered ? "on" : "off"} src={glyph} autoPlay={hovered} muted loop playsInline aria-hidden /></span></span>
    <span className="orb-challenge-description"><Text tag="span" variant="body-sm/medium">{achievement.title}</Text>
      <Text tag="span" variant="body-sm/normal" color="text-muted">{tx(claimable ? "h2qWpS" : "B8Fxns", { orbAmount: achievement.reward_amount,
        orbIconHook: (_, key) => <OrbsIcon key={key} size="xxs" color="var(--icon-subtle)" /> })}</Text></span>
    {pending ? <Text tag="span" role="status" variant="body-sm/normal" color="text-muted">{t("BDSBvE")}</Text>
      : claimable ? <Button size="small" variant="expressive" disabled={disabled} submitting={busy} onClick={onClaim}>{t("WmfVjs")}</Button>
      : open && <ChevronSmallRightIcon size="sm" aria-hidden />}
  </>;
  const hover = { onMouseEnter: () => setHovered(true), onMouseLeave: () => setHovered(false) };
  return <li>{open ? <Clickable className="orb-challenge wc-focus-ring" onClick={open} {...hover}>{body}</Clickable> : <div className="orb-challenge" {...hover}>{body}</div>}</li>;
}

function ChallengeSkeleton() {
  return <div className="orb-wallet-skeleton" aria-hidden>{[0, 1, 2].map((row) => <div key={row}><span /><div><span /><span /></div></div>)}</div>;
}

function Challenges({ error, signedIn, onRetry, onError, nitro, shop, onBadge }: {
  error: boolean | string; signedIn: boolean; onRetry: () => void; onError: (message: string | null) => void; nitro: () => void; shop: () => void; onBadge: () => void;
}) {
  const state = useOrbStore(), session = useLurkingStore(), user = useCurrentUser(), premium = user?.premium_type === 2;
  const achievements = state.achievements.filter((entry) => entry.status == null || [0, 1, 2, 5].includes(entry.status)), multiplier = state.nitroMultiplier;
  function claim(id: string) {
    const generation = session.generation;
    onError(null);
    void claimOrbAchievement(id).catch(() => { if (generation === useLurkingStore.getState().generation) onError(t("FYb5rH")); });
  }
  const notice = error ? <WalletNotice warning>{typeof error === "string" ? error : tx("ggLzeg", {
    underlineHook: (text, key) => <button key={key} className="orb-wallet-retry wc-focus-ring" onClick={onRetry}>{text}</button> })}</WalletNotice>
    : !signedIn && <WalletNotice warning={false}>{t("qxk9zo")}</WalletNotice>;
  return <section className="orb-wallet-challenges" aria-busy={!state.achievementsLoaded && !error}>
    {notice}
    {!state.achievementsLoaded && !notice ? <ChallengeSkeleton /> : achievements.length ? <>
      <header><Text variant="body-xs/medium" color="text-subtle">{t("H6Ny8N")}</Text>
        {multiplier != null && <Clickable className="orb-wallet-pill wc-focus-ring" aria-label={t(premium ? "p9PPYD" : "1JZfaU", { multiplier })} onClick={onBadge}>
          <NitroWheelIcon size="xxs" color="white" aria-hidden /><Text tag="span" variant="body-xs/semibold" color="text-overlay-light">{t(premium ? "OHLdjq" : "WOMrJf", { multiplier })}</Text></Clickable>}
      </header>
      <ul>{achievements.map((achievement) => { const id = achievement.achievement_identifier, goal = String(achievement.achievement_definition_id); return <Challenge key={id} achievement={achievement} pending={state.pendingClaims.has(id)}
        busy={state.claiming.has(id)} disabled={!signedIn || !session.connected || !session.sessionId} onClaim={() => claim(id)} onDiscover={goal === nitroGoal ? nitro : shopGoals.includes(goal) ? shop : undefined} />; })}</ul>
    </> : !notice && <div className="orb-wallet-empty"><Text variant="body-sm/medium">{t("xOP5OP")}</Text><Text variant="body-xs/normal" color="text-subtle">{t("XW2CuY")}</Text></div>}
  </section>;
}

export function OrbWallet({ onClose, onNavigateToQuests, onNavigateToNitro, acknowledgeOnOpen = true }: OrbWalletProps) {
  const { balance, refresh } = useOrbBalance(), state = useOrbStore(), enabled = useOrbWalletEnabled();
  const user = useCurrentUser(), session = useLurkingStore(), route = useRoute();
  const [error, setError] = useState<string | boolean | null>(null);
  const premium = user?.premium_type === 2, claimedAccount = !!(user?.email || user?.phone);
  const promoContent = premium ? DiscoveryContent.ORB_WALLET_SHOP_CTA_CARD : DiscoveryContent.ORB_WALLET_NITRO_UPSELL_CTA_CARD;
  const hidePromotion = useDiscoveryContentDismissed(promoContent);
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
      .catch(() => { if (!canceled) setError(true); });
    return () => { canceled = true; };
  }, [enabled, user?.id, session.generation, session.connected, acknowledgeOnOpen]);
  async function retry() {
    const generation = session.generation;
    setError(null);
    try { await Promise.all([refresh(), ...(enabled ? [fetchOrbAchievements(), fetchOrbWalletMetadata()] : [])]); }
    catch { if (generation === useLurkingStore.getState().generation) setError(true); }
  }
  function shop() { onClose(); navigate("/shop?tab=orbs"); }
  function nitro() { onClose(); openNitroPurchase(); }
  function multiplier() { onClose(); if (state.nitroMultiplier != null) openOrbMultiplierInfo(state.nitroMultiplier, premium ? "NITRO" : "UPSELL"); else onNavigateToNitro({ section: "orbs" }); }
  const failed = error ?? (state.error != null || state.achievementError != null), promotion = !premium ? state.nitroMultiplier != null : balance != null && balance >= 2800;
  return <section className="orb-wallet" aria-label={t("XKj5L9")}>
    <div className="orb-wallet-top">
      <header className="orb-wallet-balance"><img alt="" src={coin} />
        <div><span className="hiddenVisually">{balance == null ? t("cKwv4k") : t("zPaLL9", { balance })}</span>
          <Text variant="display-md" color="text-strong" aria-hidden>{balance == null ? "—" : balance.toLocaleString(getLocale())}</Text>
          {premium && <RewardTag />}</div></header>
      {enabled && !hidePromotion && promotion && <Promotion nitro={!premium} multiplier={state.nitroMultiplier ?? 1} onAction={premium ? shop : nitro} onClose={() => void dismissDiscoveryContent(promoContent).catch(settingError)} />}
    </div>
    {enabled ? <Challenges error={failed} signedIn={claimedAccount} onRetry={() => void retry()} onError={setError} nitro={nitro} shop={shop} onBadge={multiplier} />
      : failed && <WalletNotice warning>{t("xSCvBf")}</WalletNotice>}
    <footer><div>
      {route.name !== "quest-home" && <Button variant="secondary" fullWidth icon={QuestsIcon} onClick={() => { onClose(); onNavigateToQuests(); }}>{t("JALI2K")}</Button>}
      {route.name !== "shop" && <Button variant="secondary" fullWidth icon={ShopIcon} onClick={shop}>{t("pWG4ze")}</Button>}
    </div><div className="orb-wallet-redeemed">
      {state.totalRedeemed != null && <><TrophyIcon size="xs" color="var(--icon-muted)" aria-hidden />
        <Text tag="span" variant="body-xs/normal" color="text-muted">{t("B5tZXw", { orbAmount: state.totalRedeemed })}</Text><Text tag="span" variant="body-xs/normal" color="text-muted" aria-hidden>•</Text></>}
      <Text tag="span" variant="body-xs/normal"><Anchor href="https://support.discord.com/hc/en-us/articles/30593690165783-Discord-Orbs-FAQ#h_01M3WB2TWDD7WVN8ETJCW2PKDM" target="_blank" rel="noreferrer">{t("5qZv9E")}</Anchor></Text>
    </div></footer>
  </section>;
}
