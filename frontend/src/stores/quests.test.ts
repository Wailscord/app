import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { mockState } from "@/platform/mock/state";
import { ME } from "@/platform/mock/fixtures/users";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { orbsMockState } from "@/platform/mock/fixtures/orbs";
import { questsMockState, QUEST_FIXTURE as ids } from "@/platform/mock/fixtures/quests";
import { gameCommunityMockState, GAME_COMMUNITY_FIXTURE } from "@/platform/mock/fixtures/gameCommunities";
import { filterQuests, questProgress } from "@/views/quests/data";
import { QuestContent } from "@/views/quests/state";
import { emit } from "./dispatcher";
import { ANY_ACTIVITY_ID, checkQuestPlatform, claimQuest, dismissQuest, enrollQuest, fetchQuests, questActivityId, questSession, reportQuestVideo, useQuestStore } from "./quests";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const initialGuilds = [...GUILDS];
const surveyAction = vi.hoisted(() => vi.fn());
vi.mock("./surveys", () => ({ surveyAction }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
beforeEach(() => {
  const state = mockState();
  state.orbs = orbsMockState(); state.quests = questsMockState(state.orbs); state.gameCommunities = gameCommunityMockState();
  service.request.mockReset().mockImplementation(request);
  service.requestWithOptions.mockReset().mockImplementation((method, path, query, body, options) => request(method, path, query, body, options));
  emit("READY", { user: ME, guilds: [], session_id: "quest-test" });
});
afterEach(() => { emit("LOGOUT", {}); GUILDS.splice(0, GUILDS.length, ...initialGuilds); });
function loadedQuest(id: string) {
  const quest = useQuestStore.getState().quests.get(id);
  if (!quest) throw new Error("Missing offline Quest fixture.");
  return quest;
}

test("only the selected Activity task supplies a target, never a sponsor link, another task or the any-Activity marker", async () => {
  await fetchQuests();
  const quest = loadedQuest(ids.playId);
  const activity = { type: "PLAY_ACTIVITY" as const, target: 900, applications: [{ id: "42" }, { id: "43" }], deep_link: "https://discord.com/activities/44" };
  const achievement = { type: "ACHIEVEMENT_IN_ACTIVITY" as const, target: 1, applications: [{ id: "45" }] };
  const desktop = { type: "PLAY_ON_DESKTOP" as const, target: 5, applications: [{ id: "46" }] };
  quest.config.cta_config = { link: "https://discord.com/activities/47" };
  quest.config.task_config_v2 = { join_operator: "or", tasks: { PLAY_ACTIVITY: activity, ACHIEVEMENT_IN_ACTIVITY: achievement, PLAY_ON_DESKTOP: desktop } };
  expect(questActivityId(quest, activity)).toBeUndefined();
  await enrollQuest(quest.id);
  const current = loadedQuest(quest.id);
  expect(questActivityId(current, activity)).toBe("42");
  expect(questActivityId(current, achievement)).toBe("45");
  expect(questActivityId(current, desktop)).toBeUndefined();
  expect(questActivityId(current, { ...activity })).toBeUndefined();
  for (const id of [ANY_ACTIVITY_ID, "0", "bad"]) {
    achievement.applications = [{ id }, { id: "43" }];
    expect(questActivityId(current, achievement)).toBeUndefined();
  }
  expect(service.request.mock.calls.filter(([method]) => method === "POST").map(([, path]) => path)).toEqual([`/quests/${quest.id}/enroll`]);
});
test("an active Activity can be revisited after claiming but not from a suspended, excluded, expired or stale Quest", async () => {
  mockState().quests = questsMockState(mockState().orbs, "activity");
  await fetchQuests();
  const quest = loadedQuest(ids.claimedId), task = quest.config.task_config_v2?.tasks.PLAY_ACTIVITY;
  if (!task?.applications?.[0]) throw new Error("Missing offline Activity task.");
  expect(questActivityId(quest, task)).toBe(task.applications[0].id);
  const state = useQuestStore.getState();
  state.suspendedUntil = "2099-01-01T00:00:00Z";
  expect(questActivityId(quest, task)).toBeUndefined();
  state.suspendedUntil = null;
  state.excluded.add(quest.id);
  expect(questActivityId(quest, task)).toBeUndefined();
  state.excluded.delete(quest.id);
  quest.config.expires_at = "2020-01-01T00:00:00Z";
  expect(questActivityId(quest, task)).toBeUndefined();
  quest.config.expires_at = "2099-01-01T00:00:00Z";
  emit("READY", { user: ME, guilds: [], session_id: "replacement" });
  await fetchQuests();
  expect(questActivityId(quest, task)).toBeUndefined();
  expect(service.request.mock.calls.some(([method]) => method !== "GET")).toBe(false);
});
test("expired, not-yet-started and server-excluded Quests cannot enroll", async () => {
  await fetchQuests();
  const quest = loadedQuest(ids.videoId);
  quest.config.expires_at = "2020-01-01T00:00:00Z";
  await expect(enrollQuest(quest.id)).rejects.toThrow(/ended/);
  quest.config.expires_at = "2099-12-01T00:00:00Z"; quest.config.starts_at = "2099-01-01T00:00:00Z";
  await expect(enrollQuest(quest.id)).rejects.toThrow(/started/);
  await expect(enrollQuest(ids.restrictedId)).rejects.toThrow(/unavailable/);
  expect(service.request.mock.calls.some(([method]) => method === "POST")).toBe(false);
});
test("a full progress counter alone cannot authorize a reward claim", async () => {
  await fetchQuests(); await enrollQuest(ids.videoId);
  const quest = loadedQuest(ids.videoId);
  quest.user_status = { user_id: ME.id, quest_id: quest.id, enrolled_at: "2026-01-01T00:00:00Z", completed_at: null, progress: { WATCH_VIDEO: { event_name: "WATCH_VIDEO", value: 10 } } };
  const task = quest.config.task_config_v2?.tasks.WATCH_VIDEO;
  if (!task) throw new Error("Missing offline video task.");
  expect(questProgress(quest, task)).toBe(0.99);
  await expect(claimQuest(quest.id, 0)).rejects.toThrow(/Complete/);
  expect(mockState().orbs.balance).toBe(4000);
});
test("reward expiry is independent of task expiry and expired rewards cannot be claimed", async () => {
  await fetchQuests();
  const quest = loadedQuest(ids.completeId);
  quest.config.expires_at = "2020-01-01T00:00:00Z";
  await claimQuest(quest.id, 0);
  expect(useQuestStore.getState().quests.get(quest.id)?.user_status?.claimed_at).toBeTruthy();
  emit("READY", { user: ME, guilds: [], session_id: "quest-test-2" });
  await fetchQuests();
  const expired = loadedQuest(ids.videoId);
  expired.user_status = { user_id: ME.id, quest_id: expired.id, completed_at: "2026-01-01T00:00:00Z" };
  if (!expired.config.rewards_config) throw new Error("Missing offline reward config.");
  expired.config.rewards_config.rewards_expire_at = "2020-01-01T00:00:00Z";
  await expect(claimQuest(expired.id, 0)).rejects.toThrow(/no longer available/);
});
test("concurrent pending reward claims send once and never fabricate a claim or Orb credit", async () => {
  await fetchQuests();
  let resolve!: (value: { status: number; body: null }) => void;
  const promise = new Promise<{ status: number; body: null }>((done) => { resolve = done; });
  service.request.mockImplementationOnce(() => promise);
  const first = claimQuest(ids.completeId, 4), second = claimQuest(ids.completeId, 4);
  expect(second).toBe(first);
  resolve({ status: 202, body: null }); await first;
  expect(useQuestStore.getState().pendingClaims.has(ids.completeId)).toBe(true);
  await claimQuest(ids.completeId, 4);
  expect(service.request.mock.calls.filter(([, path]) => path.endsWith("/claim-reward"))).toHaveLength(1);
  expect(useQuestStore.getState().quests.get(ids.completeId)?.user_status?.claimed_at).toBeNull();
  expect(mockState().orbs.balance).toBe(4000);
});
test("an enrollment reply for another Quest cannot change either campaign", async () => {
  await fetchQuests();
  const before = loadedQuest(ids.serverId).user_status;
  service.request.mockResolvedValueOnce({ status: 200, body: { user_id: ME.id, quest_id: ids.serverId, enrolled_at: "2026-01-01T00:00:00Z" } });
  await expect(enrollQuest(ids.videoId)).rejects.toThrow(/different Quest/);
  expect(loadedQuest(ids.videoId).user_status?.enrolled_at).toBeFalsy();
  expect(loadedQuest(ids.serverId).user_status).toEqual(before);
});
test("an old session's enrollment response cannot populate the next account", async () => {
  await fetchQuests();
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((done) => { resolve = done; });
  service.request.mockImplementationOnce(() => promise);
  const pending = enrollQuest(ids.videoId);
  emit("READY", { user: { ...ME, id: "1400000000000099999" }, guilds: [], session_id: "replacement" });
  resolve({ status: 200, body: { user_id: ME.id, quest_id: ids.videoId, enrolled_at: "2026-01-01T00:00:00Z" } });
  await expect(pending).rejects.toThrow(/session changed/);
  expect(useQuestStore.getState().quests.size).toBe(0);
  expect(useQuestStore.getState().busy.size).toBe(0);
});
test("video reporting requires current enrollment and rejects an old READY session", async () => {
  await fetchQuests(); const previous = questSession();
  await expect(reportQuestVideo(ids.videoId, 10, previous)).rejects.toThrow(/Accept/);
  await enrollQuest(ids.videoId);
  await expect(reportQuestVideo(ids.videoId, Infinity, previous)).rejects.toThrow(/Invalid/);
  emit("READY", { user: ME, guilds: [], session_id: "new-ready" });
  await expect(reportQuestVideo(ids.videoId, 10, previous)).rejects.toThrow(/session changed/);
  expect(service.request.mock.calls.some(([, path]) => path.endsWith("/video-progress"))).toBe(false);
});
test("preview membership cannot complete a server Quest but a confirmed offline invite join can", async () => {
  await fetchQuests(); await enrollQuest(ids.serverId);
  const state = mockState(), guildId = GAME_COMMUNITY_FIXTURE.guildIds[1];
  state.gameCommunities.lurking.add(guildId);
  await checkQuestPlatform(ids.serverId);
  expect(loadedQuest(ids.serverId).user_status?.completed_at).toBeNull();
  request("POST", `/invites/${GAME_COMMUNITY_FIXTURE.invite}`, null, {});
  await checkQuestPlatform(ids.serverId);
  expect(loadedQuest(ids.serverId).user_status?.completed_at).toBeTruthy();
  expect(state.orbs.balance).toBe(4000);
});
test("a survey follows the first completion and a Quest hidden from the bar, nothing else", async () => {
  surveyAction.mockReset();
  await fetchQuests(); await enrollQuest(ids.playId);
  await dismissQuest(ids.playId, QuestContent.ActivityPanel);
  expect(surveyAction).not.toHaveBeenCalled();
  await dismissQuest(ids.playId, QuestContent.Bar);
  expect(surveyAction.mock.calls).toEqual([["quest_dismissed", { quest_id: ids.playId }]]);
  const user_status = { ...loadedQuest(ids.playId).user_status, completed_at: "2026-12-01T00:00:00Z" };
  emit("QUESTS_USER_STATUS_UPDATE", { user_status });
  emit("QUESTS_USER_STATUS_UPDATE", { user_status });
  expect(surveyAction.mock.calls.slice(1)).toEqual([["quest_completed", { quest_id: ids.playId }]]);
});
test("a Quest without a reward platform stays unavailable even if its raw config is delivered", async () => {
  const quest = mockState().quests.quests.get(ids.videoId);
  if (!quest?.config.rewards_config) throw new Error("Missing offline video reward.");
  quest.config.rewards_config.platforms = [];
  await fetchQuests();
  await expect(enrollQuest(ids.videoId)).rejects.toThrow(/unavailable/);
  expect(service.request.mock.calls.some(([method]) => method === "POST")).toBe(false);
});
test("task filters are alternatives within one group and intersect reward filters", () => {
  const quests = [...questsMockState(orbsMockState()).quests.values()];
  const filtered = filterQuests(quests, "all", ["task_video", "task_play", "reward_virtual_currency"], "suggested", "", Date.parse("2026-06-01"));
  expect(filtered.map((quest) => quest.id)).toEqual(expect.arrayContaining([ids.videoId, ids.playId]));
  expect(filtered.some((quest) => quest.id === ids.completeId)).toBe(false);
  expect(filterQuests(quests, "all", ["task_video", "reward_collectible"], "suggested", "", Date.parse("2026-06-01"))).toEqual([]);
});
