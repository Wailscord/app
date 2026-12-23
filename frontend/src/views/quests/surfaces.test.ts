import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { emit } from "@/stores/dispatcher";
import { claimQuest, dismissQuest, enrollQuest, fetchBarQuest, fetchEarnedQuests, fetchQuests, useQuestStore } from "@/stores/quests";
import { QUEST_FIXTURE as ids, questsMockState } from "@/platform/mock/fixtures/quests";
import { orbsMockState } from "@/platform/mock/fixtures/orbs";
import { mockState } from "@/platform/mock/state";
import { ME } from "@/platform/mock/fixtures/users";
import type { Quest } from "./data";
import { memberQuest, questForActivities } from "./match";
import { QuestContent, isDismissedFrom } from "./state";

const GAME = "1400000000000081000";
const loaded = (id: string): Quest => {
  const quest = useQuestStore.getState().quests.get(id);
  if (!quest) throw new Error("Missing offline Quest.");
  return quest;
};
const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
beforeEach(() => {
  const state = mockState();
  state.orbs = orbsMockState(); state.quests = questsMockState(state.orbs);
  service.request.mockReset().mockImplementation(request);
  emit("READY", { user: ME, guilds: [], session_id: "quest-surfaces" });
});
afterEach(() => { emit("LOGOUT", {}); });

test("accepting from the account panel sends the decision that offered the Quest, other places do not", async () => {
  await fetchBarQuest();
  const picked = useQuestStore.getState().bar?.questId;
  expect(picked).toBe(ids.videoId);
  await enrollQuest(ids.videoId, QuestContent.Bar);
  await enrollQuest(ids.playId, QuestContent.ActivityPanel);
  const bodies = new Map(service.request.mock.calls.filter(([, path]) => path.endsWith("/enroll")).map(([, path, , body]) => [path, body]));
  expect(bodies.get(`/quests/${ids.videoId}/enroll`)).toMatchObject({ location: 10, decision_id: "offline-decision", is_targeted: false });
  expect(bodies.get(`/quests/${ids.playId}/enroll`)).toMatchObject({ location: 4, is_targeted: false });
  expect(bodies.get(`/quests/${ids.playId}/enroll`)).not.toHaveProperty("decision_id");
});

test("hiding a Quest in one place keeps it everywhere else", async () => {
  await fetchQuests();
  await dismissQuest(ids.playId, QuestContent.ActivityPanel);
  const quest = loaded(ids.playId);
  expect(isDismissedFrom(quest, QuestContent.ActivityPanel)).toBe(true);
  expect(isDismissedFrom(quest, QuestContent.Bar)).toBe(false);
});

test("a Quest seen on someone else needs Discord's answer and the answer dies with the session", async () => {
  await fetchQuests();
  await fetchEarnedQuests([ids.playId, ids.restrictedId], QuestContent.ActivityPanel);
  const { earned } = useQuestStore.getState();
  expect(earned.get(`4:${ids.playId}`)?.deliver).toBe(true);
  expect(earned.get(`4:${ids.restrictedId}`)?.deliver).toBe(false);
  emit("READY", { user: { ...ME, id: "77" }, guilds: [], session_id: "other" });
  expect(useQuestStore.getState().earned.size).toBe(0);
});

test("a claimed Quest stays on a member row but never in the activity panel", async () => {
  await fetchQuests();
  const { eligible } = useQuestStore.getState(), playing = [{ application_id: GAME }], claimed = [loaded(ids.claimedId)];
  expect(questForActivities(claimed, playing)).toBeNull();
  expect(memberQuest(claimed, eligible, playing)?.id).toBe(ids.claimedId);
  expect(memberQuest(claimed, new Set(), playing)).toBeNull();
  expect(memberQuest(claimed, eligible, [{ application_id: "1" }])).toBeNull();
});

test("a reward for a single game platform is claimed without choosing a platform", async () => {
  await fetchQuests();
  await claimQuest(ids.completeId, 0, QuestContent.RewardModal);
  expect(service.request.mock.calls.find(([, path]) => path.endsWith("/claim-reward"))?.[3]).toMatchObject({ platform: 0, location: 25 });
  expect(mockState().quests.quests.get(ids.completeId)?.user_status?.claimed_at).toBeTruthy();
});
