import { useEffect, useRef } from "react";
import { Anchor, Button, Modal, Text } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { CalendarIcon, NitroWheelIcon, OrbsIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { useCurrentUser } from "@/stores/user";
import { useExperimentBucket } from "@/stores/experiments";
import { orbPerkSources, programRewardView, useProgramRewards, useProgramRewardsStore } from "@/stores/programRewards";
import { useLurkingStore } from "@/stores/lurking";
import { openModal } from "@/views/menus/shared";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { NitroReceiptGuild } from "./NitroReceipt";
import { classicSKU, type NitroSKU } from "./checkout";
import { NitroPurchase } from "./Purchase";
import "./nitroOrbs.css";

const cutoff = new Date(2026, 11, 21);
export function isNitroRewardBeforeCutoff(date: string | null): boolean {
  const timestamp = Date.parse(date ?? "");
  return Number.isFinite(timestamp) && timestamp < cutoff.getTime();
}
export function useNitroOrbsExperience(): "default" | "deprecated" | "deprecated_xbox" | "removed" | "removed_xbox" {
  const removed = useExperimentBucket("2026-11-norbs-2") === 1;
  const deprecated = useExperimentBucket("2026-11-norbs") === 1;
  const xbox = orbPerkSources(useCurrentUser(), 23).includes(2);
  return removed ? xbox ? "removed_xbox" : "removed" : deprecated ? xbox ? "deprecated_xbox" : "deprecated" : "default";
}
export function NitroRewardProgress() {
  const rewards = useProgramRewards();
  const hidden = useStreamerMode(hidePersonalInformation);
  if (hidden || !rewards.passesProgressBarInvariant || rewards.totalDays == null || rewards.daysUntilReward == null) return null;
  const churning = rewards.programReward?.program_current_state === "premium_churning";
  return <div className="nitroOrbsProgress" data-churning={churning || undefined}>
    <progress aria-label={t("H2M13c")} max={rewards.totalDays} value={rewards.totalDays - rewards.daysUntilReward} />
    {churning ? <NitroWheelIcon size="sm" /> : <OrbsIcon size="sm" />}
  </div>;
}
export function nitroRewardCopy(rewards: ReturnType<typeof useProgramRewards>, deprecated: boolean) {
  const reward = rewards.programReward;
  const total = reward?.total_rewarded_from_program ?? 0;
  return {
    title: t(deprecated ? "LG4Fft" : "hx5AFp"),
    description: deprecated ? t("69NJ0X", { date: cutoff }) : t("wq3CF2", { orbsCount: reward?.reward_amount ?? 0 }),
    pill: deprecated ? t("7D8r4F", { expiryDate: cutoff.toLocaleDateString(getLocale(), { month: "short", day: "numeric" }) }) : undefined,
    summary: !deprecated && rewards.passesGeneralUIInvariant && <div className="nitroOrbsRewardSummary">
      {rewards.daysUntilReward != null && <div><span><CalendarIcon size="sm" />{t("H2M13c")}</span><span>{t("xedPIb", { days: Math.max(1, rewards.daysUntilReward) })}</span></div>}
      {Number.isSafeInteger(total) && total > 0 && <div><span><OrbsIcon size="sm" />{t("F7Bhsg")}</span><span>{t("UDwsvL", { orbsCount: total })}</span></div>}
    </div>,
  };
}
function NitroRewardCard({ highlighted }: { highlighted: boolean }) {
  const { showReward, rewards, deprecated } = useNitroOrbs();
  if (!showReward) return null;
  const { title, description, pill, summary } = nitroRewardCopy(rewards, deprecated);
  return <article id="nitroOrbsRewards" tabIndex={-1} className="nitroOrbsCard wc-focus-ring" data-highlighted={highlighted || undefined} aria-labelledby="nitroOrbsRewardTitle">
    {pill && <Text className="nitroOrbsPill" variant="body-xs/semibold">{pill}</Text>}
    <div className="nitroOrbsArt"><img alt="" draggable={false} src={proxied("/assets/8f530451dce1ccc0.svg")} /></div>
    <div className="nitroOrbsCardContent">
      <Text id="nitroOrbsRewardTitle" tag="h3" variant="heading-lg/semibold" color="text-strong">{title}</Text>
      <Text tag="p" variant="body-sm/normal">{description}</Text>
      {summary}
      <Button variant="secondary" onClick={() => navigate("/shop?tab=orbs")}>{t("BxjHiu")}</Button>
    </div>
  </article>;
}
export function useNitroOrbs() {
  const user = useCurrentUser();
  const hidden = useStreamerMode(hidePersonalInformation);
  const rewards = useProgramRewards();
  const experience = useNitroOrbsExperience();
  const marketing = useExperimentBucket("2026-04-quests-premium-orb-multiplier-marketing") === 1;
  const sources = orbPerkSources(user, 25);
  const xbox = sources.includes(2) && !sources.includes(1) && user?.premium_type !== 2;
  const premiumState = user?.premium_state as { premium_source?: number; premium_subscription_type?: number } | undefined;
  const fractional = user?.premium_type === 2 && premiumState?.premium_source === 2 && premiumState.premium_subscription_type !== 4;
  const showMarketing = !!user && marketing && !xbox && !(fractional && sources.length === 0);
  const showReward = !hidden && !!rewards.programReward && Number.isSafeInteger(rewards.programReward.reward_amount) && (rewards.programReward.reward_amount ?? 0) > 0 && ["default", "deprecated"].includes(experience);
  return { showMarketing, showReward, rewards, deprecated: experience === "deprecated" };
}
export function NitroOrbsSection({ search }: { search: string }) {
  const { showMarketing, showReward } = useNitroOrbs();
  const params = new URLSearchParams(search);
  const perk = params.get("perk") === "nitroOrbsRewards";
  const section = params.get("section") === "orbs";
  const container = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!perk && !section) return;
    const target = perk && showReward ? container.current?.querySelector<HTMLElement>("#nitroOrbsRewards") : container.current;
    if (!target) return;
    target.scrollIntoView({ block: perk && showReward ? "center" : "start" });
    target.focus({ preventScroll: true });
  }, [search, perk, section, showReward, showMarketing]);
  if (!showReward && !showMarketing) return null;
  return <section ref={container} id="orbs" tabIndex={-1} className="nitroOrbsSection wc-focus-ring" aria-label={t("Csf5Ol")}>
    {showReward && <NitroRewardCard highlighted={perk} />}
    {showMarketing && <article id="orbMultiplier" className="nitroOrbsMarketing" data-highlighted={section || undefined}>
      <div><Text tag="h2" variant="nitro-md" color="text-strong">{t("Csf5Ol")}</Text>
        <Text tag="p">{t("G5k+lZ", { bonusOrbMultiplier: 1.2 })}</Text>
        <Button variant="secondary" onClick={() => navigate("/quest-home")}>{t("jVcuVY")}</Button>
      </div>
      <img alt="" loading="lazy" src={proxied("https://cdn.discordapp.com/assets/content/de126b095fb3d2353650e750d46c54b7156297482f9205ca1645a45fb0082169.png")} />
    </article>}
  </section>;
}
export function openNitroPurchase(): void { openModal((close) => <NitroPurchase onClose={close} />); }
export function openNitroPlan(sku: NitroSKU, planId: string): void { openModal((close) => <NitroPurchase sku={sku} planId={planId} onClose={close} />); }
export function openClassicPurchase(): void { openModal((close) => <NitroPurchase sku={classicSKU} onClose={close} />); }
export function openNitroPlanSwitch(): void { openModal((close) => <NitroPurchase chooseTier onClose={close} />); }
export function openNitroPurchaseForServer(guild: NitroReceiptGuild): void { openModal((close) => <NitroPurchase onClose={close} guild={guild} />); }
export function openOrbMultiplierInfo(multiplier: number, eligibility: "NITRO" | "UPSELL" | "XBOX_GAME_PASS"): void {
  if (!Number.isFinite(multiplier) || multiplier <= 0) return;
  openModal((close) => <OrbMultiplierInfo multiplier={multiplier} eligibility={eligibility} onClose={close} />);
}
function useOrbsModalPrivacy(onClose: () => void): boolean {
  const user = useCurrentUser();
  const connection = useLurkingStore();
  const session = useRef({ account: user?.id, generation: connection.generation });
  const hidden = useStreamerMode(hidePersonalInformation);
  const closed = hidden || !user || user.id !== session.current.account || connection.generation !== session.current.generation || !connection.connected;
  useEffect(() => { if (closed) onClose(); }, [closed, onClose]);
  return closed;
}
function XboxOrbBenefits({ onClose }: { onClose(): void }) {
  useProgramRewards();
  const closed = useOrbsModalPrivacy(onClose);
  const reward = useProgramRewardsStore((state) => state.rewards.find((reward) => reward.reward_program === 1));
  const view = programRewardView(reward);
  const link = (children: React.ReactNode, key: string, href?: string) => <Anchor key={key} href={href}>{children}</Anchor>;
  if (closed) return null;
  return <Modal title={t("cRLw2a")} onClose={onClose} className="nitroOrbsXbox" footer={<Button onClick={() => { onClose(); openNitroPurchase(); }}>{t("4CdlUW")}</Button>}>
    <img alt="Xbox Game Pass" src={proxied("https://cdn.discordapp.com/assets/content/be9c8221486fa97b56c4cb1c1392cb39d07ebd5836fe23f068f39cccef49c16f.png")} />
    <Text variant="body-sm/medium" color="text-subtle">{tx("70kyQr", { learnMoreLink: "https://support.discord.com/hc/en-us/articles/40387273783831", $link: link })}</Text>
    <div><h3>{t("+tdDeK")}</h3>
      {reward && view.passesGeneralUIInvariant && view.daysUntilReward != null && reward.reward_amount != null && <p>{t("ZYc6Hv", { orbAmount: reward.reward_amount, days: Math.max(0, view.daysUntilReward) })}</p>}
      {view.passesProgressBarInvariant && view.totalDays != null && view.daysUntilReward != null && <progress aria-label={t("+tdDeK")} max={view.totalDays} value={view.totalDays - view.daysUntilReward} />}
    </div>
    <div><h3>{t("++kzl5")}</h3><p>{t("kc3Kvs", { multiplier: "1.2" })}</p></div>
    <div><h3>{t("a+PtZt")}</h3><p>{tx("WgkpKK", { onClick: (children, key) => <Anchor key={key} onClick={() => { onClose(); navigate("/shop"); }}>{children}</Anchor> })}</p></div>
  </Modal>;
}
function OrbMultiplierInfo({ multiplier, eligibility, onClose }: { multiplier: number; eligibility: "NITRO" | "UPSELL" | "XBOX_GAME_PASS"; onClose(): void }) {
  const closed = useOrbsModalPrivacy(onClose);
  const subscribed = eligibility !== "UPSELL";
  const xbox = eligibility === "XBOX_GAME_PASS";
  if (closed) return null;
  return <Modal title={t(xbox ? "c5usUr" : "Csf5Ol")} onClose={onClose} className="nitroOrbsMultiplier" footer={subscribed ? <>
    <Button variant="secondary" onClick={onClose}>{t("cpT0Cq")}</Button>
    {xbox ? <Button onClick={() => { onClose(); openModal((close) => <XboxOrbBenefits onClose={close} />); }}>{t("hvVgAZ")}</Button> :
      <Anchor className="wc-focus-ring" href="https://support.discord.com/hc/en-us/articles/30593690165783#h_01KKYTZQ8C3VZN6SPPHS7ZPGHQ">{t("hvVgAZ")}</Anchor>}
  </> : <>
    <Button variant="secondary" onClick={() => { onClose(); navigate("/store"); }}>{t("PcTCB7")}</Button>
    <Button variant="expressive" icon={NitroWheelIcon} onClick={() => { onClose(); openNitroPurchase(); }}>{t("pj0XBN")}</Button>
  </>}>
    <img alt="" src={proxied("https://cdn.discordapp.com/assets/content/6a45cf480a4894d29a155fbc23df4dca701a69e7f09227ef964a61bdb6e5833a.png")} />
    <p>{t(xbox ? "UkrcSH" : subscribed ? "NpUfej" : "G5k+lZ", { bonusOrbMultiplier: multiplier })}</p>
  </Modal>;
}
