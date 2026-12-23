import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, CopyButton, Modal, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { OrbsIcon } from "@/icons";
import { Browser } from "@wailsio/runtime";
import { MarkdownNodes, parseMessage } from "@/markdown";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { applyShopProduct } from "@/stores/actions/shop";
import { refreshOrbBalance, useOrbBalance } from "@/stores/orbs";
import { claimQuest, claimQuestSeries, fetchQuestRewardCode, useQuestStore, type QuestSeries } from "@/stores/quests";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { showActionError } from "@/views/menus/alert";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { openSettings } from "@/views/settings/store";
import { questCollectibleNotice, questLink, questRewardName, questRewards, type Quest } from "./data";
import { openQuestModal, openVerifyDialog, useQuest } from "./dialogs";
import { QuestRewardTile, orbCount, useQuestTheme } from "./QuestParts";
import { SplitModal } from "./SplitModal";
import { QuestContent, Reward, hasNitro, hasReward, orbReward, type QuestSurface } from "./state";

const CROSS_PLATFORM = 0;
const orbVideos = {
  dark: "https://cdn.discordapp.com/assets/content/e6b9db9480bfd82c547ee83086a8efc485af6ee22bcc4b418e0ee366785d5b91.webm",
  light: "https://cdn.discordapp.com/assets/content/88a67852778d47306c14ce2403d7b072aba847a61640b029915adc6448d386ba.webm",
};

type Phase = "loading" | "ready" | "failed" | "pending";
function useClaim(quest: Quest, surface: QuestSurface, series?: QuestSeries): Phase {
  const code = useQuestStore((state) => state.codes.has(quest.id)), waiting = useQuestStore((state) => state.pendingClaims.has(quest.id));
  const claimed = !!quest.user_status?.claimed_at, needsCode = hasReward(quest, Reward.Code) && !code;
  const [phase, setPhase] = useState<Phase>(claimed && !needsCode ? "ready" : "loading");
  useEffect(() => {
    if (phase !== "loading") return;
    let live = true;
    (async () => {
      if (!claimed) await (series ? claimQuestSeries(series.hero.id, quest.id) : claimQuest(quest.id, CROSS_PLATFORM, surface));
      const { codes, pendingClaims } = useQuestStore.getState();
      if (hasReward(quest, Reward.Code) && !codes.has(quest.id) && !pendingClaims.has(quest.id)) await fetchQuestRewardCode(quest.id);
      if (hasReward(quest, Reward.Orbs)) await refreshOrbBalance();
    })().then(() => { if (live) setPhase("ready"); }, () => { if (live) setPhase("failed"); });
    return () => { live = false; };
  }, [quest.id]);
  return waiting && phase !== "failed" ? "pending" : phase;
}

function RewardCopy({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return <div className="quest-reward-copy"><Text tag="h2" variant="heading-xl/semibold" color="text-strong">{title}</Text>
    {children && <Text variant="body-sm/medium" color="text-subtle">{children}</Text>}</div>;
}

function OrbsReward({ quest }: { quest: Quest }) {
  const { balance } = useOrbBalance(), theme = useQuestTheme(), reduced = useReducedMotion(), user = useCurrentUser();
  const count = quest.user_status?.orb_quantity_claimed ?? orbReward(quest, hasNitro(user));
  return <>
    <div className="quest-reward-preview">{reduced ? <OrbsIcon size="custom" width={120} height={120} aria-hidden /> : <video className="quest-orb-video" src={proxied(orbVideos[theme])} autoPlay muted playsInline aria-hidden />}</div>
    <RewardCopy title={<span aria-label={t("WPNjGe", { count })}><OrbsIcon aria-hidden /> {t("YMor7k", { count: orbCount(count) })}</span>}>
      {balance != null && tx("g4t9aw", { orbsBalance: balance, orbsBalanceHook: (text, key) => <Text key={key} tag="span" variant="body-sm/medium" color="text-strong">{text}</Text> })}
    </RewardCopy>
    <Button size="small" variant="secondary" fullWidth onClick={() => navigate("/shop?tab=orbs")}>{t("WYchde")}</Button>
  </>;
}

function CollectibleReward({ quest }: { quest: Quest }) {
  const user = useCurrentUser(), sku = questRewards(quest).find((reward) => reward.type === Reward.Collectible)?.sku_id ?? "";
  const applied = user?.avatar_decoration_data?.sku_id === sku, [busy, setBusy] = useState(false);
  async function apply() {
    setBusy(true);
    try { await applyShopProduct(sku); } catch (error) { showActionError(error); } finally { setBusy(false); }
  }
  return <>
    <div className="quest-reward-preview"><QuestRewardTile quest={quest} size={148} /></div>
    <RewardCopy title={t("0/Yz+Y")}>{questCollectibleNotice(quest, hasNitro(user))}</RewardCopy>
    <Button size="small" variant="secondary" fullWidth submitting={busy} disabled={applied || !sku} onClick={() => void apply()}>{t(applied ? "hjaYYn" : "MAS7uK")}</Button>
  </>;
}

function InGameReward({ quest }: { quest: Quest }) {
  return <>
    <div className="quest-reward-preview"><QuestRewardTile quest={quest} size={148} /></div>
    <RewardCopy title={t("0/Yz+Y")}>{t("v1u/zq", { rewardName: questRewardName(quest, false) })}</RewardCopy>
    <Button size="small" variant="secondary" fullWidth disabled>{t("OD6Tvf")}</Button>
  </>;
}

function NitroReward({ quest }: { quest: Quest }) {
  return <>
    <div className="quest-reward-preview"><QuestRewardTile quest={quest} size={148} /></div>
    <RewardCopy title={t("0/Yz+Y")}>{questRewardName(quest, false)}</RewardCopy>
    <Button size="small" variant="secondary" fullWidth onClick={() => openSettings("gift-inventory")}>{t("oLN4kx")}</Button>
  </>;
}

function RewardCode({ quest }: { quest: Quest }) {
  const code = useQuestStore((state) => state.codes.get(quest.id)?.code), hidden = useStreamerMode(hidePersonalInformation);
  if (!code) return null;
  return <div className="quest-code-field"><output aria-label={t("srzsU2")}>{hidden ? t("0n2u0k") : code}</output><CopyButton text={code} /></div>;
}
export function redemptionLink(quest: Quest, code: string | undefined): string | undefined {
  const link = questRewards(quest)[quest.user_status?.claimed_tier ?? 0]?.redemption_link;
  return questLink(code ? link?.replaceAll("{reward_code}", encodeURIComponent(code)) : link);
}
function openCodeInstructions(quest: Quest) {
  const code = useQuestStore.getState().codes.get(quest.id), link = redemptionLink(quest, code?.code);
  const text = questRewards(quest)[quest.user_status?.claimed_tier ?? 0]?.messages.redemption_instructions_by_platform?.[String(code?.platform ?? CROSS_PLATFORM)] ?? "";
  openQuestModal((close) => <Modal title={t("NkZ7OU")} onClose={close}
    footer={link ? <Button onClick={() => void Browser.OpenURL(link)}>{t("+zx47d")}</Button> : <Button onClick={close}>{t("/g10LC")}</Button>}>
    <Text variant="body-sm/medium">{t("srzsU2")}</Text>
    <RewardCode quest={quest} />
    <Text tag="div" variant="body-sm/medium"><MarkdownNodes nodes={parseMessage(text)} /></Text>
  </Modal>);
}
function CodeReward({ quest, onClose }: { quest: Quest; onClose: () => void }) {
  const instructions = useCallback(() => { onClose(); openCodeInstructions(quest); }, [quest, onClose]);
  return <>
    <div className="quest-reward-preview"><QuestRewardTile quest={quest} size={148} /></div>
    <RewardCopy title={t("5j/Zym")}>{tx("ESmp2+", { onClaimInstructions: "", $link: (text, key) => <button key={key} className="anchor anchorUnderlineOnHover" onClick={instructions}>{text}</button> })}</RewardCopy>
    <RewardCode quest={quest} />
  </>;
}

function RewardDialog({ quest: initial, surface, series, onClose }: { quest: Quest; surface: QuestSurface; series?: QuestSeries; onClose: () => void }) {
  const live = useQuest(initial), heroStatus = useQuestStore((state) => series && state.hero?.id === series.hero.id ? state.hero.quest_series?.reward_config_user_status : undefined);
  const quest = heroStatus ? { ...initial, user_status: heroStatus } : live;
  const phase = useClaim(quest, surface, series), nitro = hasNitro(useCurrentUser());
  if (phase === "failed") return <Modal title={t("Hd3D8W")} onClose={onClose} footer={<Button onClick={onClose}>{t("cpT0Cq")}</Button>}>
    <Text variant="body-md/medium" color="text-subtle">{t("Ij97SL")}</Text>
  </Modal>;
  const orbs = hasReward(quest, Reward.Orbs), name = orbs ? t("Lmysvd") : questRewardName(quest, nitro);
  const Body = orbs ? OrbsReward : hasReward(quest, Reward.Collectible) ? CollectibleReward : hasReward(quest, Reward.InGame) ? InGameReward : hasReward(quest, Reward.Nitro) ? NitroReward : undefined;
  return <SplitModal quest={quest} label={name} loading={phase !== "ready"} share={!series} onClose={onClose}>
    <Text tag="div" variant="body-xs/medium" className="quest-reward-pill">{tx("loyTil", {
      verticalDivider: (_, key) => <span key={key} className="quest-reward-divider" />, rewardName: (_, key) => <span key={key}>{name}</span>,
    })}</Text>
    {Body ? <Body quest={quest} /> : <CodeReward quest={quest} onClose={onClose} />}
  </SplitModal>;
}

export function needsVerification(quest: Quest, user: { verified?: boolean; phone?: string | null } | null | undefined): boolean {
  return !user?.verified && (hasReward(quest, Reward.Orbs) || !user?.phone);
}
export function openReward(quest: Quest, surface: QuestSurface = QuestContent.Home, series?: QuestSeries) {
  if (needsVerification(quest, getCurrentUser())) return openVerifyDialog();
  openQuestModal((close) => <RewardDialog quest={quest} surface={surface} series={series} onClose={close} />);
}
