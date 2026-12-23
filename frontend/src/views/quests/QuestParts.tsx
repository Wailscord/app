import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Text, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { getLocale, t } from "@/i18n";
import { FlashIcon, GameControllerIcon, HourglassIcon, NitroWheelIcon, OrbsIcon, PlayIcon, QuestsArenaIcon, QuestsMissionsIcon, XSmallBoldIcon } from "@/icons";
import type { User } from "@/discord/types";
import { orbPerkSources } from "@/stores/programRewards";
import { useQuestStore } from "@/stores/quests";
import { useCurrentUser } from "@/stores/user";
import { openOrbMultiplierInfo } from "@/views/nitroOrbs";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { isVideoAsset, questAsset, questRewardName, questRewards, questThemedAsset, type Quest, type QuestTheme } from "./data";
import { Reward, countdown, hasNitro, hasReward, orbMultiplier, questState, statusBadge, taskBadge, taskKind } from "./state";

const ORB_VIDEO = "https://cdn.discordapp.com/assets/content/fb761d9c206f93cd8c4e7301798abe3f623039a4054f2e7accd019e1bb059fc8.webm";

export function useQuestTheme(): QuestTheme {
  return useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light" ? "light" : "dark";
}
export function useNow(interval: number, active = true): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval, active]);
  return now;
}

function Clip({ src, playing }: { src: string; playing: boolean }) {
  const video = useRef<HTMLVideoElement>(null), reduced = useReducedMotion();
  const play = playing && !reduced;
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (play) void element.play().catch(() => undefined);
    else { element.pause(); element.currentTime = 0; }
  }, [play]);
  return <video ref={video} src={src} muted loop playsInline preload="metadata" aria-hidden />;
}

export function QuestHeroArt({ quest, playing, bar = false }: { quest: Quest; playing: boolean; bar?: boolean }) {
  const reduced = useReducedMotion(), { assets } = quest.config;
  const image = questAsset(quest.id, bar ? assets.quest_bar_hero ?? assets.hero : assets.hero);
  const video = questAsset(quest.id, bar ? assets.quest_bar_hero_video : assets.hero_video);
  return <>
    {image && <img className="quest-hero-art" src={image} loading="lazy" alt={t("d/+YKd", { questName: quest.config.messages.quest_name })} />}
    {video && playing && !reduced && <video className="quest-hero-art" src={video} autoPlay muted loop playsInline aria-hidden />}
  </>;
}

export function QuestBranding({ quest, theme = "dark", tile }: { quest: Quest; theme?: QuestTheme; tile?: number }) {
  const { assets, cosponsor_metadata: cosponsor, messages } = quest.config;
  const logo = questThemedAsset(quest.id, assets, "logotype", theme), partner = questThemedAsset(quest.id, cosponsor, "logotype", theme);
  const game = tile && questThemedAsset(quest.id, assets, "game_tile", theme);
  return <div className={cx("quest-branding", partner && "quest-branding-shared")}>
    {game && <img className="quest-branding-tile" src={game} alt="" width={tile} height={tile} style={{ borderRadius: tile === 32 ? 4 : 3 }} />}
    {logo && <img className="quest-branding-logo" src={logo} alt={messages.game_title} />}
    {partner && <><XSmallBoldIcon aria-hidden /><img className="quest-branding-logo" src={partner} alt={cosponsor?.name ?? ""} /></>}
  </div>;
}

export function QuestRewardTile({ quest, size, playing = true, gameIcon = false }: { quest: Quest; size: number; playing?: boolean; gameIcon?: boolean }) {
  const theme = useQuestTheme(), nitro = hasNitro(useCurrentUser());
  const reward = questRewards(quest)[quest.user_status?.claimed_tier ?? 0];
  const style = { width: size, height: size };
  if (gameIcon) return <div className="quest-reward-tile" style={style}><img src={questThemedAsset(quest.id, quest.config.assets, "game_tile", theme)} alt={quest.config.messages.game_title} /></div>;
  if (hasReward(quest, Reward.Nitro)) return <div className="quest-reward-tile quest-reward-nitro" style={style}><NitroWheelIcon aria-hidden /></div>;
  if (reward?.type === Reward.Orbs) return <div className="quest-reward-tile quest-reward-orbs" style={style} role="img" aria-label={questRewardName(quest, nitro)}>
    <OrbsIcon aria-hidden /><Clip src={questAsset(quest.id, ORB_VIDEO) ?? ""} playing={playing} />
  </div>;
  const video = questAsset(quest.id, reward?.asset_video ?? (isVideoAsset(reward?.asset) ? reward?.asset : undefined));
  const image = isVideoAsset(reward?.asset) ? undefined : questAsset(quest.id, reward?.asset);
  return <div className="quest-reward-tile" style={style}>
    {image && <img src={image} loading="lazy" alt={video ? t("UMclVN") : questRewardName(quest, nitro)} />}
    {video && <Clip src={video} playing={playing} />}
  </div>;
}

export function ProgressRing({ ratio, size, text, children }: { ratio: number; size: number; text?: string; children: ReactNode }) {
  const radius = size / 2 - 2, length = 2 * Math.PI * radius, percent = Math.round(ratio * 100);
  const circle = { cx: size / 2, cy: size / 2, r: radius, strokeWidth: 4 };
  return <div className="quest-ring" style={{ width: size, height: size, padding: 6 }} role="progressbar" aria-valuemin={0} aria-valuemax={100}
    aria-valuenow={percent} aria-label={t("Gj8Jqn", { percent })}>
    <div className="quest-ring-inner">{children}</div>
    {text != null && ratio < 1 && <Text variant="body-lg/medium" color="none" className="quest-ring-text">{text}</Text>}
    <svg viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle {...circle} stroke="var(--background-mod-strong)" />
      <circle {...circle} stroke="var(--status-positive)" strokeDasharray={length} strokeDashoffset={length * (1 - ratio)} />
    </svg>
  </div>;
}

function orbEligibility(user: User | null | undefined): "NITRO" | "UPSELL" | "XBOX_GAME_PASS" | null {
  if (!user) return null;
  const sources = orbPerkSources(user, 25), state = user.premium_state as { premium_source?: number; premium_subscription_type?: number } | undefined;
  if (sources.length) return sources.includes(1) || !sources.includes(2) ? "NITRO" : "XBOX_GAME_PASS";
  if (user.premium_type !== 2) return "UPSELL";
  return state?.premium_source === 2 && state.premium_subscription_type !== 4 ? null : "NITRO";
}
export function OrbMultiplier({ quest, underlined = false }: { quest: Quest; underlined?: boolean }) {
  const multiplier = orbMultiplier(quest), eligibility = orbEligibility(useCurrentUser());
  if (multiplier == null || !eligibility) return null;
  const xbox = eligibility === "XBOX_GAME_PASS";
  return <button className={cx("wc-focus-ring", underlined ? "quest-multiplier-underlined" : "quest-multiplier", !underlined && xbox && "quest-multiplier-xbox")}
    onClick={(event) => { event.stopPropagation(); openOrbMultiplierInfo(multiplier, eligibility); }}>
    {(underlined || !xbox) && <NitroWheelIcon size="xs" aria-hidden />}
    <Text variant={underlined ? "body-sm/normal" : "body-xs/semibold"} color="none">{t(eligibility === "UPSELL" ? "G+mKoo" : "l2UfLG", { bonusOrbMultiplier: multiplier })}</Text>
  </button>;
}

const taskIcons = { play: GameControllerIcon, watch: PlayIcon, activity: QuestsMissionsIcon, instant: FlashIcon, arena: QuestsArenaIcon };
export function QuestBadge({ quest, content }: { quest: Quest; content?: { leading: string | null; task: boolean } }) {
  const blocked = useQuestStore((state) => state.enrollmentBlockedUntil != null), state = questState(quest);
  const now = useNow(1000, countdown(quest, state, Date.now()) != null), capped = blocked && state === "unenrolled";
  const leading = content ? content.leading : countdown(quest, state, now) ?? statusBadge(quest, state, capped);
  const task = !content || content.task ? taskBadge(quest, state, capped) : null;
  if (leading == null && task == null) return null;
  const Icon = capped ? HourglassIcon : taskIcons[taskKind(quest)];
  return <Text tag="div" variant="body-xs/semibold" color="none" className="quest-badge">
    {leading && <span>{leading}</span>}
    {task && <span><Icon size="xxs" aria-hidden />{task}</span>}
  </Text>;
}
export const orbCount = (value: number) => new Intl.NumberFormat(getLocale()).format(value);
