import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { mockState } from "@/platform/mock/state";
import { ME } from "@/platform/mock/fixtures/users";
import { orbsMockState } from "@/platform/mock/fixtures/orbs";
import { questsMockState, QUEST_FIXTURE as ids } from "@/platform/mock/fixtures/quests";
import { emit } from "./dispatcher";
import { activeQuestSeries, claimQuestSeries, fetchQuestHero, fetchQuestRewardCode, fetchQuests, useQuestStore } from "./quests";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const now = Date.parse("2026-10-25T12:00:00Z"), time = new Date(now).toISOString();
const heroId = "1400000000000090008", rewardId = "1400000000000090009";
const post = () => claimQuestSeries(heroId, rewardId);
const load = () => Promise.all([fetchQuests(), fetchQuestHero()]);
function status(id: string, claimed: boolean, user = ME.id) {
  emit("QUESTS_USER_STATUS_UPDATE", { user_status: { user_id: user, quest_id: id, completed_at: time, claimed_at: claimed ? time : null } });
}
function pendingClaim() {
  let finish: (value: unknown) => void;
  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  return (value: unknown) => finish(value);
}
function promotion() {
  const hero = mockState().quests.hero;
  if (!hero?.quest_series) throw new Error("Missing offline reward config");
  return { hero, series: hero.quest_series };
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(now);
  service.request.mockReset().mockImplementation(request);
  const state = mockState();
  state.orbs = orbsMockState(); state.quests = questsMockState(state.orbs, "series");
  emit("READY", { user: ME, guilds: [], session_id: "series" });
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); });

test("creative claims use both sealed fields but never claim an individual Quest or mutate its status", async () => {
  const { hero } = promotion();
  await fetchQuests();
  service.request.mockResolvedValueOnce({ status: 200, body: { decisions: [{ creative: { creative_type: 2, creative_content: hero, ends_at: hero.ends_at },
    metadata_sealed: "opaque", traffic_metadata_sealed: "source" }] } });
  await fetchQuestHero();
  expect(activeQuestSeries()).toMatchObject({ complete: true, claimed: false, verified: true });
  const first = post(); expect(post()).toBe(first); await first;
  expect(service.request).toHaveBeenLastCalledWith("POST", `/quests/creatives/${heroId}/claim-reward`, null,
    { ad_creative_type: 2, decision_metadata_sealed: "opaque", traffic_metadata_sealed: "source" });
  expect(activeQuestSeries()?.claimed).toBe(true);
  await post();
  expect(service.request.mock.calls.filter(([method]) => method === "POST")).toHaveLength(1);
  expect(mockState().orbs.balance).toBe(4100);
  const state = useQuestStore.getState();
  expect(state.quests.get(ids.completeId)?.user_status?.claimed_at).toBeNull();
  expect(state.quests.has(rewardId)).toBe(false);
});

test.each(["unassigned", "excluded", "missing", "wrong account", "wrong reward", "invalid version", "not started", "ended"])("%s series never authorizes a claim", async (kind) => {
  const { hero, series } = promotion();
  if (kind === "unassigned") hero.features = [3];
  if (kind === "excluded") mockState().quests.excluded.add(ids.completeId);
  if (kind === "missing") hero.quest_ids = ["404"];
  if (kind === "wrong account") series.reward_config_user_status = { user_id: "11", quest_id: rewardId };
  if (kind === "wrong reward") series.reward_config_user_status = { user_id: ME.id, quest_id: ids.claimedId };
  if (kind === "invalid version") series.reward_config_quest.config_version = 1;
  if (kind === "not started") hero.starts_at = new Date(now + 1).toISOString();
  if (kind === "ended") hero.ends_at = time;
  await load(); expect(activeQuestSeries()).toBeNull();
  await expect(post()).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request.mock.calls.some(([method]) => method === "POST")).toBe(false);
});

test("aggregate completion counts only distinct server-confirmed tasks for the current account", async () => {
  const { hero } = promotion(); hero.quest_ids = [ids.videoId, ids.completeId, ids.claimedId];
  await load();
  status(ids.videoId, true, "11");
  expect(activeQuestSeries()?.completed.size).toBe(2);
  await expect(post()).rejects.toThrow(/available/);
  status(ids.videoId, false);
  expect(activeQuestSeries()).toMatchObject({ complete: true, claimed: false });
  expect(service.request.mock.calls.some(([method]) => method === "POST")).toBe(false);
  hero.quest_ids = [ids.completeId, ids.completeId];
  vi.advanceTimersByTime(300_001); await fetchQuestHero();
  expect(activeQuestSeries()?.complete).toBe(false);
});

test("an Orb series requires verified email even for a phone account, non-Orb series accept a phone", async () => {
  emit("READY", { user: { ...ME, verified: false, phone: "+12025550141" }, guilds: [], session_id: "phone" });
  await load();
  await expect(post()).rejects.toThrow(/available/);
  const config = promotion().series.reward_config_quest.rewards_config;
  if (!config) throw new Error("Missing rewards");
  config.rewards[0].type = 1;
  vi.advanceTimersByTime(300_001); await fetchQuestHero();
  expect(activeQuestSeries()?.verified).toBe(true);
  useQuestStore.setState({ suspendedUntil: new Date(Date.now() + 1).toISOString() });
  await expect(post()).rejects.toThrow(/available/);
  config.rewards_expire_at = time;
  vi.advanceTimersByTime(300_001); await fetchQuestHero();
  await expect(post()).rejects.toThrow(/available/);
  expect(service.request.mock.calls.some(([method]) => method === "POST")).toBe(false);
});

test("pending reward status can resolve from a refresh without double claiming or fabricating a balance", async () => {
  await load(); mockState().quests.pendingClaims.add(rewardId);
  await post(); await post();
  expect(useQuestStore.getState().pendingClaims.has(rewardId)).toBe(true);
  expect(mockState().orbs.balance).toBe(4000);
  expect(activeQuestSeries()?.claimed).toBe(false);
  promotion().series.reward_config_user_status = { user_id: ME.id, quest_id: rewardId, claimed_at: time };
  await fetchQuestHero(true);
  expect(activeQuestSeries()?.claimed).toBe(true);
  expect(useQuestStore.getState().pendingClaims.has(rewardId)).toBe(false);
  expect(service.request.mock.calls.filter(([method]) => method === "POST")).toHaveLength(1);
});

test("a delayed acceptance cannot undo a gateway claim, and code reads still require ownership", async () => {
  await load();
  const finish = pendingClaim();
  const operation = post(); status(rewardId, true);
  finish({ status: 202, body: null }); await operation;
  expect(useQuestStore.getState().pendingClaims.has(rewardId)).toBe(false);
  expect(activeQuestSeries()?.claimed).toBe(true);
  service.request.mockResolvedValueOnce({ status: 200, body: { user_id: "11", quest_id: rewardId, code: "foreign" } });
  await expect(fetchQuestRewardCode(rewardId)).rejects.toThrow(/different reward/);
  expect(useQuestStore.getState().codes.has(rewardId)).toBe(false);
});

test.each(["account", "creative"])("a late claim cannot update a replacement %s", async (replacement) => {
  await load();
  const finish = pendingClaim();
  const operation = post();
  if (replacement === "account") emit("READY", { user: ME, guilds: [], session_id: "new" });
  else { promotion().hero.id = "900"; vi.advanceTimersByTime(300_001); await fetchQuestHero(); }
  finish({ status: 200, body: { claimed_at: time, entitlements: [], errors: [] } });
  await expect(operation).rejects.toMatchObject({ name: "AbortError" });
  expect(useQuestStore.getState().claims.has(rewardId)).toBe(false);
  expect(activeQuestSeries()?.claimed).not.toBe(true);
});
