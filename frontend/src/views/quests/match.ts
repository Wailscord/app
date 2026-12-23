import type { Activity } from "@/discord/types";
import type { Quest } from "./data";
import { Feature, hasFeature, isActivityQuest, isMultiGameQuest, isExpiredState, questState } from "./state";
import { questEnded, questTasks } from "./data";

export function questForActivities(quests: Iterable<Quest>, activities: readonly Pick<Activity, "application_id">[]): Quest | null {
  const playing = new Set(activities.map((activity) => activity.application_id).filter((id) => id != null));
  if (!playing.size) return null;
  for (const quest of quests) {
    if (quest.user_status?.claimed_at || questEnded(quest) || hasFeature(quest, Feature.NonGaming)) continue;
    if (questTasks(quest).some((task) => task.applications?.some(({ id }) => playing.has(id)))) return quest;
  }
  return null;
}
export function memberQuest(quests: Iterable<Quest>, eligible: ReadonlySet<string>, activities: readonly Pick<Activity, "application_id">[]): Quest | null {
  if (!activities.some((activity) => activity.application_id)) return null;
  for (const quest of quests) {
    if (eligible.has(quest.id) && !isMultiGameQuest(quest) && !hasFeature(quest, Feature.NonGaming) && !questEnded(quest) &&
      questTasks(quest).some((task) => task.applications?.some(({ id }) => activities.some((activity) => activity.application_id === id)))) return quest;
  }
  return null;
}
export function questForApplication(quests: Iterable<Quest>, applicationId: string): Quest | undefined {
  return [...quests].filter((quest) => isActivityQuest(quest) && !isExpiredState(questState(quest)) && questTasks(quest).some((task) => task.applications?.[0]?.id === applicationId))
    .sort((a, b) => (a.user_status?.enrolled_at ?? "9").localeCompare(b.user_status?.enrolled_at ?? "9"))[0];
}
