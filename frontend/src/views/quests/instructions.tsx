import { useEffect, type ReactNode } from "react";
import { canonicalGameId } from "@/discord/games";
import { getLocale, t, tx, type FormatValues, type MessageKey } from "@/i18n";
import { getPublicActivity, loadApplication, useApplications } from "@/stores/applications";
import { ANY_ACTIVITY_ID } from "@/stores/quests";
import { useCurrentUser } from "@/stores/user";
import { dateFormatter } from "@/i18n/format";
import { snowflake } from "@/utils/snowflake";
import { openGameProfile } from "@/views/gameProfile/open";
import { EligibleGames } from "./EligibleGames";
import { questDefaultTask, questProgress, questRewardDuration, questRewardName, questRewards, type Quest } from "./data";
import { Feature, Reward, achievementTask, hasFeature, hasNitro, hasTask, isConsoleQuest, isInGameQuest, isMultiGameQuest, isServerQuest, isVideoQuest,
  questGameId, questPlatform, type QuestPlatform } from "./state";

export const helpArticle = (id: string) => `https://support.discord.com/hc/${getLocale().toLowerCase()}/articles/${id}`;
export const shortDate = (value: string) => dateFormatter(getLocale(), "quest-short", { dateStyle: "short" }).format(new Date(value));
export const monthDay = (value: string) => dateFormatter(getLocale(), "quest-day", { month: "numeric", day: "numeric" }).format(new Date(value));

export function useQuestGame(quest: Quest): (() => void) | undefined {
  const id = questGameId(quest);
  const app = useApplications(() => id ? getPublicActivity(id) : undefined);
  useEffect(() => {
    if (!app && snowflake(id)) void loadApplication(id, true).catch(() => undefined);
  }, [id, app]);
  const gameId = app && canonicalGameId(app);
  return snowflake(gameId) ? () => openGameProfile(gameId) : undefined;
}

type RewardTerm = "plain" | "timed" | "extended" | "keepTimed" | "keep";
function rewardTerm(quest: Quest, nitro: boolean): RewardTerm {
  const mode = questRewards(quest).find((reward) => reward.type === Reward.Collectible)?.expiration_mode;
  const timed = questRewardDuration(quest) != null, better = mode === 2 || mode === 3;
  if (nitro && better) return mode === 2 ? "extended" : timed ? "keepTimed" : "keep";
  return better || timed ? "timed" : "plain";
}

type Copy = Record<RewardTerm, [MessageKey, MessageKey]>;
const play: Omit<Copy, "plain"> = {
  timed: ["AwuMRS", "4JS2QJ"], extended: ["ziB0HF", "klYWbT"], keepTimed: ["0hwcvM", "/4XT0b"], keep: ["eb/Sna", "tQoqXX"],
};
const desktopCopy: Copy = { ...play, plain: ["FZL5Q5", "NrD2h8"] };
const consoleCopy: Copy = { ...play, plain: ["NIimTt", "GFdaUK"] };
const streamCopy: Copy = {
  plain: ["hkJ+Gs", "ER9rII"], timed: ["BLyDvO", "Cko4a4"], extended: ["smG9ql", "eEuma3"], keepTimed: ["TmKqHw", "3RwRv8"], keep: ["X8Yt/1", "l9yxDa"],
};
const inGameCopy: Copy = {
  plain: ["thO6iA", "bxN0nx"], timed: ["IACEB/", "ojhBxZ"], extended: ["6FOKAX", "yMEn77"], keepTimed: ["NdXW5c", "uLVYG5"], keep: ["8066TK", "2Ctf1d"],
};
const videoCopy: Record<RewardTerm, MessageKey> = { plain: "g+InPC", timed: "W/HkLO", extended: "vs/xBu", keepTimed: "tXwfJT", keep: "xqX+r5" };
const useCopy: Record<RewardTerm, MessageKey> = { plain: "03VJqu", timed: "enQ3jU", extended: "1AcTqm", keepTimed: "u5QXpw", keep: "ztXW8V" };

const packageCopy: Record<number, { title: MessageKey; body: MessageKey }> = {
  28: { title: "PYFVdf", body: "H485IA" }, 29: { title: "rFQo2F", body: "3XS8Ni" }, 30: { title: "zDRa6g", body: "X+UCju" },
  31: { title: "vz9U2Q", body: "6o4n1Q" }, 32: { title: "IOiAE0", body: "DUsNmf" }, 33: { title: "cJPqvD", body: "cWP8/Z" },
  34: { title: "S0w2mv", body: "8+sIJz" },
};
function questPackage(quest: Quest) {
  const id = quest.config.features.find((feature): feature is number => typeof feature === "number" && Object.hasOwn(packageCopy, feature));
  return id === undefined ? undefined : packageCopy[id];
}
export const packageTitle = (quest: Quest) => t(questPackage(quest)?.title ?? "D+DkEH");
export const multiGameKey = (quest: Quest) => questPackage(quest)?.body ?? "CDeHul";

interface Instruction { key: MessageKey; values: FormatValues }
interface Reader { nitro: boolean; linked: boolean; disconnected?: boolean }

export function questInstruction(quest: Quest, { nitro, linked, disconnected }: Reader): Instruction | string {
  const task = questDefaultTask(quest), { game_title: gameTitle } = quest.config.messages;
  const reward = questRewardName(quest, nitro, true), minutes = Math.ceil((task?.target ?? 0) / 60);
  const term = rewardTerm(quest, nitro), side = linked ? 1 : 0;
  const values = { gameTitle, activityName: gameTitle, serverName: gameTitle, rewardNameWithArticle: reward, questReward: reward,
    duration: questRewardDuration(quest), streamingDurationRequirement: minutes, targetMinutes: minutes };
  const say = (key: MessageKey, extra?: FormatValues): Instruction => ({ key, values: { ...values, ...extra } });
  if (isServerQuest(quest)) return say("QamCXx");
  if (isMultiGameQuest(quest)) return say("1votF6");
  if (isConsoleQuest(quest) || hasTask(quest, "PLAY_ON_DESKTOP")) {
    if (!hasFeature(quest, Feature.NonGaming)) return say((isConsoleQuest(quest) ? consoleCopy : desktopCopy)[term][side]);
    return say(term === "plain" && isConsoleQuest(quest) ? "e+K3xJ" : useCopy[term]);
  }
  const rewards = questRewards(quest);
  if (quest.config.rewards_config?.assignment_method === 2 && rewards.length > 0 && rewards.every(({ type }) => type === Reward.Code)) {
    return say(linked ? "HHVg4i" : "a/ia7F");
  }
  if (isVideoQuest(quest)) return say(videoCopy[term]);
  if (hasTask(quest, "PLAY_ACTIVITY")) {
    if (task?.applications?.[0]?.id === ANY_ACTIVITY_ID) return say("VYwSSu");
    if (!hasFeature(quest, Feature.CloudGaming) || !hasFeature(quest, Feature.NvidiaCloud)) return say("UuzHh8");
    return say("0NNM3l", { providerName: "NVIDIA GeForce NOW", providerLink: helpArticle("35372187686295") });
  }
  const objective = achievementTask(quest)?.messages?.task_description ?? "";
  if (isInGameQuest(quest)) return say(disconnected ? linked ? "0SLl/G" : "BlfaHK" : inGameCopy[term][side], { objective });
  return objective || say(streamCopy[term][side]);
}
export function plainInstruction(quest: Quest, nitro: boolean): string {
  const text = questInstruction(quest, { nitro, linked: false });
  return typeof text === "string" ? text : t(text.key, text.values);
}

export const gameLink = (open: () => void) => (children: ReactNode, key: string) =>
  <a key={key} role="button" tabIndex={0} className="anchor anchorUnderlineOnHover" onClick={(event) => { event.stopPropagation(); open(); }}
    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); open(); } }}>{children}</a>;

export function QuestInstruction({ quest, disconnected, claimDate = false }: { quest: Quest; disconnected?: boolean; claimDate?: boolean }) {
  const nitro = hasNitro(useCurrentUser()), openGame = useQuestGame(quest);
  const claimed = quest.user_status?.claimed_at;
  if (claimDate && claimed) return t("lOVr0O", { claimDate: shortDate(claimed) });
  if (isMultiGameQuest(quest)) return <EligibleGames quest={quest} render={(gameSheetHook) => tx(multiGameKey(quest), {
    targetMinutes: Math.ceil((questDefaultTask(quest)?.target ?? 0) / 60), rewardNameWithArticle: questRewardName(quest, nitro, true), gameSheetHook,
  })} />;
  const text = questInstruction(quest, { nitro, linked: !!openGame, disconnected });
  if (typeof text === "string") return text;
  return tx(text.key, openGame ? { ...text.values, onGameTitleClick: gameLink(openGame) } : text.values);
}

export const questTitle = (quest: Quest) => t("EAYZAr", { questName: quest.config.messages.quest_name });
export const percent = (ratio: number) => new Intl.NumberFormat(getLocale(), { style: "percent", roundingMode: "floor" } as Intl.NumberFormatOptions).format(ratio);

export function barHeading(quest: Quest, linked: boolean | undefined, chosen: QuestPlatform | undefined): string {
  if (quest.user_status?.completed_at) return t("ij5E/5");
  const task = questDefaultTask(quest), ratio = task ? questProgress(quest, task) : 0;
  if (isInGameQuest(quest) && linked === false) return t("s9r2a1");
  if (isInGameQuest(quest) && linked && ratio === 0) return t("2+opCy");
  if (quest.user_status?.enrolled_at && ratio > 0) return t("lVZaXD", { percent: percent(ratio) });
  return t(questPlatform(quest, chosen) === "SELECT" ? "EMrUHQ" : isConsoleQuest(quest) ? "mOrpXG" : "7e5k7L");
}
export function progressCheer(quest: Quest): string {
  if (quest.user_status?.completed_at) return t("BzFeTF");
  if (!quest.user_status?.enrolled_at) return t("EQa7os", { questName: quest.config.messages.quest_name });
  const task = questDefaultTask(quest), ratio = task ? questProgress(quest, task) : 0;
  return t(ratio >= 0.75 ? "gvCR4H" : ratio >= 0.45 && ratio <= 0.55 ? "JNx8sG" : ratio > 0 ? "JMbfnc" : "7e5k7L");
}
export function barProgress(quest: Quest, linked: boolean | undefined, running: boolean): string {
  if (quest.user_status?.completed_at) return t("APddvF", { expirationDate: shortDate(quest.config.rewards_config?.rewards_expire_at ?? quest.config.expires_at) });
  if (isInGameQuest(quest) && linked === false) return t("mAdqf7");
  if (isVideoQuest(quest)) return t("o+e9yh");
  const task = questDefaultTask(quest);
  if (!task || questProgress(quest, task) === 0) return t("S6UUc5");
  if (isInGameQuest(quest) && linked) return t("JkyCIO");
  return running ? progressCheer(quest) : t("mOrpXG");
}
export function sponsorSubtitle(quest: Quest): string {
  return quest.config.cta_config?.subtitle ??
    t(isVideoQuest(quest) || hasFeature(quest, Feature.NonGaming) || isMultiGameQuest(quest) ? "y8Xf3k" : "wirwN+");
}
