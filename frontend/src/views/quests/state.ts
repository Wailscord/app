import { t, type MessageKey } from "@/i18n";
import { useExperimentBucket } from "@/stores/experiments";
import type { User } from "@/discord/types";
import { questConsoleProvider, questDefaultTask, questEnded, questProgress, questRewards, questTaskRunning, questTasks, rewardEnded,
  type Quest, type QuestTask, type QuestTaskType } from "./data";

export const QuestContent = {
  MembersList: 6, LiveStream: 5, ActivityPanel: 4, Embed: 3, Bar: 10, Home: 11, VideoModal: 23, RewardModal: 25,
  UnenrolledActivity: 49, ActivityHeader: 51,
} as const;
export type QuestSurface = typeof QuestContent[keyof typeof QuestContent];

const Dismissed: Partial<Record<QuestSurface, number>> = {
  [QuestContent.Bar]: 2, [QuestContent.ActivityPanel]: 4, [QuestContent.LiveStream]: 8,
};
export const canDismissFrom = (surface: QuestSurface) => Dismissed[surface] !== undefined;
export const isDismissedFrom = (quest: Quest, surface: QuestSurface) => !!((quest.user_status?.dismissed_quest_content ?? 0) & (Dismissed[surface] ?? 0));

export const Feature = {
  ManualStart: 24, CloudGaming: 25, NonGaming: 26, NvidiaCloud: 43,
} as const;
export const hasFeature = (quest: Quest, feature: number) => quest.config.features.includes(feature);

export type QuestState = "unenrolled" | "enrolled" | "incomplete" | "completed" | "claimed" | "expired" | "expiredClaimable" | "expiredClaimed";
const CLAIM_GRACE = 2_592_000_000;

export const hasTask = (quest: Quest, ...types: QuestTaskType[]) => types.some((type) => quest.config.task_config_v2?.tasks[type] !== undefined);
export const isVideoQuest = (quest: Quest) => hasTask(quest, "WATCH_VIDEO", "WATCH_VIDEO_ON_MOBILE");
export const isMobileVideoQuest = (quest: Quest) => hasTask(quest, "WATCH_VIDEO_ON_MOBILE") && !hasTask(quest, "WATCH_VIDEO");
export const isActivityQuest = (quest: Quest) => hasTask(quest, "PLAY_ACTIVITY", "ACHIEVEMENT_IN_ACTIVITY");
export const isConsoleQuest = (quest: Quest) => hasTask(quest, "PLAY_ON_XBOX", "PLAY_ON_PLAYSTATION");
export const isServerQuest = (quest: Quest) => hasTask(quest, "ACHIEVEMENT_IN_PLATFORM");
export const isInGameQuest = (quest: Quest) => hasTask(quest, "ACHIEVEMENT_IN_GAME");
export const isPlayQuest = (quest: Quest) =>
  hasTask(quest, "PLAY_ON_DESKTOP", "STREAM_ON_DESKTOP", "PLAY_ON_PLAYSTATION", "PLAY_ON_XBOX", "ACHIEVEMENT_IN_GAME");
export const isMultiGameQuest = (quest: Quest) => (quest.config.task_config_v2?.tasks.PLAY_ON_DESKTOP?.applications?.length ?? 0) > 1;

export function questState(quest: Quest, now = Date.now()): QuestState {
  const { enrolled_at, completed_at, claimed_at } = quest.user_status ?? {};
  if (questEnded(quest, now)) {
    if (claimed_at) return "expiredClaimed";
    if (enrolled_at && !completed_at && isServerQuest(quest) && !rewardEnded(quest, now)) return "enrolled";
    return completed_at && Date.parse(quest.config.expires_at) > now - CLAIM_GRACE ? "expiredClaimable" : "expired";
  }
  if (claimed_at) return "claimed";
  if (enrolled_at && completed_at) return "completed";
  if (!enrolled_at) return "unenrolled";
  const task = questDefaultTask(quest, now);
  return task && questProgress(quest, task) > 0 ? "incomplete" : "enrolled";
}
export const isExpiredState = (state: QuestState) => state.startsWith("expired");

export function achievementTask(quest: Quest): QuestTask | undefined {
  return quest.config.task_config_v2?.tasks.ACHIEVEMENT_IN_ACTIVITY ?? quest.config.task_config_v2?.tasks.ACHIEVEMENT_IN_GAME;
}
export function achievementCount(quest: Quest): { progress: number; target: number } | undefined {
  const task = achievementTask(quest);
  return task && { progress: quest.user_status?.progress?.[task.event_name ?? task.type]?.value ?? 0, target: task.target };
}

export function questGameId(quest: Quest): string | undefined {
  const tasks = quest.config.task_config_v2?.tasks;
  return (tasks?.ACHIEVEMENT_IN_GAME ?? questTasks(quest).find((task) => task.applications?.length))?.applications?.[0]?.id;
}

export type QuestPlatform = "DESKTOP" | "CONSOLE";
export function questPlatforms(quest: Quest): QuestPlatform[] {
  const platforms: QuestPlatform[] = [];
  if (hasTask(quest, "PLAY_ON_DESKTOP", "STREAM_ON_DESKTOP", "ACHIEVEMENT_IN_GAME")) platforms.push("DESKTOP");
  if (isConsoleQuest(quest)) platforms.push("CONSOLE");
  return platforms;
}
export function questPlatform(quest: Quest, chosen: QuestPlatform | undefined, now = Date.now()): QuestPlatform | "SELECT" {
  if (questTasks(quest).some((task) => questConsoleProvider(task) && questTaskRunning(quest, task, now))) return "CONSOLE";
  const task = questDefaultTask(quest, now);
  if (task && questProgress(quest, task) > 0) return questConsoleProvider(task) ? "CONSOLE" : "DESKTOP";
  if (chosen) return chosen;
  const platforms = questPlatforms(quest);
  return platforms.length > 1 ? "SELECT" : platforms[0] ?? "DESKTOP";
}

export const rewardType = (quest: Quest) => questRewards(quest)[quest.user_status?.claimed_tier ?? 0]?.type;
export const hasReward = (quest: Quest, type: number) => questRewards(quest).some((reward) => reward.type === type);
export const Reward = { Code: 1, InGame: 2, Collectible: 3, Orbs: 4, Nitro: 5 } as const;

export function orbReward(quest: Quest, hasNitro: boolean): number {
  const reward = questRewards(quest).find((entry) => entry.type === Reward.Orbs);
  return (hasNitro && (reward?.premium_orb_quantity ?? 0) > 0 ? reward?.premium_orb_quantity : reward?.orb_quantity) ?? 0;
}
export function orbMultiplier(quest: Quest): number | null {
  const reward = questRewards(quest).find((entry) => entry.type === Reward.Orbs);
  if (!reward?.premium_orb_quantity || !reward.orb_quantity) return null;
  return Math.round(reward.premium_orb_quantity / reward.orb_quantity * 100) / 100;
}
export const hasNitro = (user: Pick<User, "premium_type"> | null | undefined) => user?.premium_type === 2;

const DAY = 86_400_000;
export function isNewQuest(quest: Quest, now = Date.now()): boolean {
  const start = Date.parse(quest.config.starts_at);
  return start <= now && now - start < 2 * DAY;
}

type TaskKind = "play" | "watch" | "activity" | "instant" | "arena";
export function taskKind(quest: Quest): TaskKind {
  if (isPlayQuest(quest)) return isMultiGameQuest(quest) ? "arena" : "play";
  if (isVideoQuest(quest)) return "watch";
  return isActivityQuest(quest) ? hasFeature(quest, Feature.CloudGaming) ? "instant" : "activity" : "play";
}
const startLabels: Record<TaskKind, MessageKey> = { play: "U7cCLU", watch: "kfks9Y", activity: "U0sDwa", instant: "V5Qt9D", arena: "P1uOM8" };
const againLabels: Partial<Record<TaskKind, MessageKey>> = { instant: "C2kQR8", watch: "PMVy7M", activity: "RPSnmI" };
export const shelfStartLabel = (quest: Quest) => t(isServerQuest(quest) ? "bnuYkB" : startLabels[taskKind(quest)]);
export const shelfAgainLabel = (quest: Quest) => t(againLabels[taskKind(quest)] ?? "cfY4PE");

export function statusBadge(quest: Quest, state: QuestState, capped: boolean): string | null {
  if (capped) return null;
  switch (state) {
    case "unenrolled": return isNewQuest(quest) ? t("X6ziWN") : null;
    case "completed": case "expiredClaimable": case "claimed": return t("uOGFB6");
    case "expired": case "expiredClaimed": return t("zX/gnV");
    default: return null;
  }
}
export function clockTime(seconds: number): string {
  const left = Math.max(0, seconds);
  return `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(Math.floor(left % 60)).padStart(2, "0")}`;
}
const truncation: Partial<Record<number, number>> = { 1: 30, 2: 60 };
export function watchLabel(quest: Quest, bucket = 0, hideDuration = false): string {
  const total = questDefaultTask(quest)?.target ?? 0, left = secondsLeft(quest), started = left < total;
  if (hideDuration) return t(started ? "pk9XKF" : "kfks9Y");
  const limit = started ? undefined : truncation[bucket], cut = limit !== undefined && left > limit, seconds = Math.floor(cut ? limit : left);
  const durationShort = seconds >= 60 ? t(cut ? "XTdnRd" : "PHhTXX", { count: Math.round(seconds / 60) }) : t(cut ? "spl/XS" : "rUfeQx", { count: seconds });
  return t(started ? "pF/deA" : "CHrvqg", { durationShort });
}
export function secondsLeft(quest: Quest): number {
  const task = questDefaultTask(quest);
  if (!task) return 0;
  const done = quest.user_status?.progress?.[task.event_name ?? task.type]?.value ?? quest.user_status?.stream_progress_seconds ?? 0;
  return task.target - Math.min(done, task.target);
}
export function taskBadge(quest: Quest, state: QuestState, capped: boolean): string | null {
  if (state !== "unenrolled" && state !== "enrolled" && state !== "incomplete") return null;
  if (state === "unenrolled" && capped) return t("G6np6x");
  const count = achievementCount(quest);
  if (count) return `${count.progress}/${count.target}`;
  return isServerQuest(quest) ? t("bnuYkB") : clockTime(secondsLeft(quest));
}

export function countdown(quest: Quest, state: QuestState, now: number): string | null {
  const left = Date.parse(quest.config.expires_at) - now;
  if (left <= 0 || left >= 2 * DAY || !["unenrolled", "enrolled", "incomplete"].includes(state)) return null;
  const seconds = Math.floor(left / 1000);
  return seconds > 0 ? `${String(Math.floor(seconds / 3600)).padStart(2, "0")}:${clockTime(seconds % 3600)}` : null;
}

export interface TileLayout {
  search: boolean; iconOnly: boolean; duration: boolean; fresh: boolean; countdown: boolean;
  logo: boolean; title: boolean; compact: boolean; shorter: boolean; gameIcon: boolean; underlined: boolean;
}
const layout: TileLayout = { search: false, iconOnly: false, duration: false, fresh: false, countdown: false,
  logo: true, title: true, compact: false, shorter: false, gameIcon: false, underlined: false };
const experiments: Partial<TileLayout>[][] = [
  [{}, { iconOnly: true }, { duration: true }, { fresh: true }, { countdown: true }],
  [{}, { logo: false }, { title: false }, { compact: true }, { shorter: true }],
  [{}, { gameIcon: true }, { duration: true, fresh: true }, { underlined: true }],
];
export function tileLayout(...buckets: number[]): TileLayout {
  for (const [index, bucket] of buckets.entries()) {
    const variant = experiments[index]?.[bucket - 1];
    if (variant) return { ...layout, search: true, ...variant };
  }
  return layout;
}
export function useTileLayout(): TileLayout {
  return tileLayout(useExperimentBucket("2026-11-quest-home-tile-single-elements"),
    useExperimentBucket("2026-11-quest-home-tile-single-elements-pt-2"),
    useExperimentBucket("2026-11-quest-home-tile-single-elements-pt-3"));
}
export const useLayoutTweak = () => useExperimentBucket("2026-06-quest-home-layout-visual-tweaks");
