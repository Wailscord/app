import type { MessageKey } from "@/i18n";
import { readJSON, writeJSON } from "@/stores/core";
import { getCurrentUserId } from "@/stores/user";
import type { Quest, QuestHero } from "./data";
import { Reward, hasFeature, hasReward, questState, isExpiredState } from "./state";

export type QuestSectionId = "featured" | "ending-soon" | "special-quests" | "orb" | "in-progress" | "discovered";
const sections: { id: QuestSectionId; title: MessageKey }[] = [
  { id: "featured", title: "ih/OtS" }, { id: "ending-soon", title: "PRg3qh" }, { id: "special-quests", title: "P0lmqC" },
  { id: "orb", title: "0Uc94A" }, { id: "in-progress", title: "CHJy6z" }, { id: "discovered", title: "u9Ug++" },
];
const FEATURED_LIMIT = 4, ENDING_SOON = 2 * 86_400_000, KEEP_DISCOVERED = 7 * 86_400_000, EXCLUDE_FROM_FEATURED = 45;

export function questSections(quests: Quest[], hero: QuestHero | null, discovered: ReadonlyMap<string, number>, now = Date.now()) {
  const found = new Map<QuestSectionId, Quest[]>(sections.map(({ id }) => [id, []]));
  const featurable = (quest: Quest) => !hasFeature(quest, EXCLUDE_FROM_FEATURED), list = (id: QuestSectionId) => found.get(id) ?? [];
  const byId = new Map(quests.map((quest) => [quest.id, quest]));
  const leading = (hero?.quest_ids ?? []).map((id) => byId.get(id)).filter((quest): quest is Quest => !!quest && featurable(quest));
  for (const quest of new Set([...leading, ...quests])) {
    const state = questState(quest, now), room = featurable(quest) && list("featured").length < FEATURED_LIMIT;
    if (isExpiredState(state) && state !== "expiredClaimable") continue;
    if (discovered.has(quest.id)) list("discovered").push(quest);
    const id = quest.user_status?.enrolled_at && !quest.user_status.claimed_at ? "in-progress" : room && leading.includes(quest) ? "featured"
      : Date.parse(quest.config.expires_at) <= now + ENDING_SOON ? "ending-soon" : room ? "featured" : hasReward(quest, Reward.Orbs) ? "orb" : "special-quests";
    list(id).push(quest);
  }
  list("discovered").sort((a, b) => (discovered.get(b.id) ?? 0) - (discovered.get(a.id) ?? 0));
  return sections.map(({ id, title }) => ({ id, title, quests: list(id) })).filter((section) => section.quests.length > 0);
}

const key = () => `wailscord-discovered-quests:${getCurrentUserId()}`;
export function readDiscovered(now = Date.now()): Map<string, number> {
  return new Map(Object.entries(readJSON<Record<string, number>>(key(), {})).filter(([, at]) => at > now - KEEP_DISCOVERED));
}
export function markDiscovered(id: string): Map<string, number> {
  const next = readDiscovered().set(id, Date.now());
  writeJSON(key(), Object.fromEntries(next));
  return next;
}
