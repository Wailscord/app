import type { Quest, QuestHero, QuestRewardCode, QuestTaskType } from "@/views/quests/data";
import { ME } from "./users";
import type { OrbsMockState } from "./orbs";
import { GAME_COMMUNITY_FIXTURE } from "./gameCommunities";
import { orbitApp } from "./channelActivity";
import video from "./rally.mp4";

export const QUEST_FIXTURE = { videoId: "1400000000000090001", playId: "1400000000000090002", completeId: "1400000000000090003", claimedId: "1400000000000090004", consoleId: "1400000000000090005", restrictedId: "1400000000000090006", serverId: "1400000000000090007" };
export interface QuestsMockState {
  orbs: OrbsMockState; quests: Map<string, Quest>; codes: Map<string, QuestRewardCode>; excluded: Set<string>;
  pendingClaims: Set<string>; hero: QuestHero | null; enrollmentBlockedUntil: string | null; suspendedUntil: string | null;
}
export function questsMockState(orbs: OrbsMockState, previewHero: string | null = null): QuestsMockState {
  function quest(id: string, type: QuestTaskType, name: string): Quest {
    return { id, config: { id, config_version: 2, starts_at: "2026-01-01T00:00:00Z", expires_at: "2099-12-01T00:00:00Z", features: [], assets: {},
      messages: { quest_name: `${name} (offline demo)`, game_title: "Moonvale", game_publisher: "Fictional offline sponsor" },
      task_config_v2: { join_operator: "or", tasks: { [type]: { type, target: type === "WATCH_VIDEO" ? 5 : 900, applications: [{ id: "1400000000000081000" }],
        ...(type === "WATCH_VIDEO" && { assets: { video: { url: video, width: 640, height: 360 } }, messages: { video_title: "Offline demo video" } }) } } },
      rewards_config: { rewards: [{ type: 4, sku_id: `${id}1`, orb_quantity: 100, messages: { name: "100 offline Orbs", name_with_article: "100 offline Orbs" } }], platforms: [0], rewards_expire_at: "2099-12-31T00:00:00Z" }, cta_config: {}, share_policy: "shareable_everywhere" }, user_status: null };
  }
  const watch = quest(QUEST_FIXTURE.videoId, "WATCH_VIDEO", "Watch a video"), play = quest(QUEST_FIXTURE.playId, "PLAY_ON_DESKTOP", "Explore Moonvale");
  const complete = quest(QUEST_FIXTURE.completeId, "PLAY_ON_DESKTOP", "Completed expedition"), claimed = quest(QUEST_FIXTURE.claimedId, "PLAY_ON_DESKTOP", "Claimed expedition");
  const console = quest(QUEST_FIXTURE.consoleId, "PLAY_ON_XBOX", "Console expedition"), restricted = quest(QUEST_FIXTURE.restrictedId, "WATCH_VIDEO", "Unavailable expedition");
  for (const entry of [complete, claimed]) {
    entry.config.rewards_config = { rewards: [{ type: 1, sku_id: `${entry.id}1`, messages: { name: "Fictional Moonvale lantern code", redemption_instructions_by_platform: { "4": "This is a fictional offline code. No live game accepts it." } } }], platforms: [4], rewards_expire_at: "2099-12-31T00:00:00Z" };
    entry.user_status = { user_id: ME.id, quest_id: entry.id, enrolled_at: "2026-01-02T00:00:00Z", completed_at: "2026-01-02T00:15:00Z", claimed_at: entry === claimed ? "2026-01-02T00:16:00Z" : null, progress: { PLAY_ON_DESKTOP: { event_name: "PLAY_ON_DESKTOP", value: 900 } } };
  }
  const server = quest(QUEST_FIXTURE.serverId, "ACHIEVEMENT_IN_PLATFORM", "Join Orbit Workshop");
  server.config.task_config_v2 = { join_operator: "or", tasks: { ACHIEVEMENT_IN_PLATFORM: { type: "ACHIEVEMENT_IN_PLATFORM", target: 1, entity_ids: [GAME_COMMUNITY_FIXTURE.guildIds[1]], deep_link: `https://discord.gg/${GAME_COMMUNITY_FIXTURE.invite}` } } };
  server.config.messages.game_title = "Orbit Workshop (Offline)";
  const code: QuestRewardCode = { user_id: ME.id, quest_id: claimed.id, code: "OFFLINE-NOT-REDEEMABLE", platform: 4, claimed_at: "2026-01-02T00:16:00Z" };
  if (previewHero === "activity") {
    for (const entry of [play, complete, claimed]) {
      const type = entry === complete ? "ACHIEVEMENT_IN_ACTIVITY" : "PLAY_ACTIVITY";
      entry.config.messages.game_title = orbitApp.name;
      entry.config.task_config_v2 = { join_operator: "or", tasks: { [type]: { type, target: entry === complete ? 1 : 900,
        applications: [{ id: orbitApp.id }], messages: entry === complete ? { task_description: "Harvest your first crop in Orbit Ranch." } : undefined } } };
      entry.user_status ??= { user_id: ME.id, quest_id: entry.id, enrolled_at: "2026-01-02T00:00:00Z" };
      delete entry.user_status.progress;
    }
    play.config.messages.quest_name = "Play Orbit Ranch (offline demo)";
    claimed.config.features = [25];
  }
  const series = previewHero === "series" || previewHero === "checklist";
  const hero: QuestHero | null = previewHero === "1" || series ? {
    id: "1400000000000090008", label_title: "Fictional offline campaign", label_subtitle: "This promotion exists only in the offline preview.",
    hero_image: "assets/content/fff9144c814ffc3126fdcaf5ec5bc68eff6d09e23ac8af5a3fbe61b05970cda0.png",
    starts_at: "2026-01-01T00:00:00Z", ends_at: "2099-12-01T00:00:00Z", quest_ids: [watch.id],
    quest_home_entrypoint: { gradient_preset: 2, image: "assets/content/ef081d5f86c6c1d63f7f026517c0226c59bba2618b3d65a7ce91dc10019b35ad.svg",
      tooltip_title: "Offline Quest campaign", tooltip_subtitle: "A fictional campaign for checking native entrypoint behavior.",
      tooltip_image: "assets/content/ef081d5f86c6c1d63f7f026517c0226c59bba2618b3d65a7ce91dc10019b35ad.svg" },
  } : null;
  if (hero && series) {
    const reward = quest("1400000000000090009", "PLAY_ON_DESKTOP", "Moonvale series");
    reward.config.features = [46];
    delete reward.config.task_config_v2;
    hero.features = [2, 3];
    hero.ends_at = new Date(Date.now() + 3 * 86_400_000).toISOString();
    hero.quest_ids = previewHero === "checklist" ? [watch.id, complete.id, claimed.id] : [complete.id, claimed.id];
    hero.quest_series = { reward_config_quest: reward.config, reward_config_user_status: { user_id: ME.id, quest_id: reward.id, claimed_at: null } };
  }
  return { orbs, quests: new Map([watch, play, complete, claimed, console, restricted, server].map((entry) => [entry.id, entry])), codes: new Map([[claimed.id, code]]), excluded: new Set([restricted.id]), pendingClaims: new Set(), hero, enrollmentBlockedUntil: null, suspendedUntil: null };
}
