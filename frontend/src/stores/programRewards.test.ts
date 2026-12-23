import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { emit } from "./dispatcher";
import { programRewardView, refreshProgramRewards, useProgramRewardsStore, orbPerkSources, type ProgramReward } from "./programRewards";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const now = new Date(2026, 11, 18, 12).getTime();
const day = 86400_000;
const reward = (overrides: Partial<ProgramReward> = {}): ProgramReward => ({ reward_program: 0, program_current_state: "active", next_reward_date: new Date(now + 4 * day).toISOString(), reward_amount: 250, total_countdown_duration_ms: 30 * day, total_rewarded_from_program: 500, ...overrides });
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(now);
  service.request.mockReset().mockResolvedValue({ status: 200, body: { rewards: [reward()] } });
  emit("READY", { user: { ...ME, premium_type: 2 }, guilds: [], session_id: "program-rewards" });
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); });

test.each(["", "not-a-date", new Date(now - 1).toISOString(), new Date(now).toISOString()])("invalid or expired active drop %s cannot disclose a countdown or progress", (date) => {
  const view = programRewardView(reward({ next_reward_date: date }), now);
  expect(view.passesGeneralUIInvariant).toBe(false);
  expect(view.passesProgressBarInvariant).toBe(false);
  expect(view.daysUntilReward).toBeNull();
});
test.each(["payment_processing", "payment_error"] as const)("%s may omit the drop date without inventing countdown progress", (state) => {
  expect(programRewardView(reward({ program_current_state: state, next_reward_date: null }), now)).toMatchObject({ passesGeneralUIInvariant: true, passesProgressBarInvariant: false, daysUntilReward: null });
  expect(programRewardView(reward({ program_current_state: state, next_reward_date: "invalid" }), now).passesGeneralUIInvariant).toBe(false);
});
test.each(["premium_churning", "program_rollback"] as const)("%s requires a valid future date", (state) => {
  expect(programRewardView(reward({ program_current_state: state }), now)).toMatchObject({ passesGeneralUIInvariant: true, passesProgressBarInvariant: true, daysUntilReward: 4, totalDays: 30 });
  expect(programRewardView(reward({ program_current_state: state, next_reward_date: null }), now).passesGeneralUIInvariant).toBe(false);
});
test.each([null, 0, -1, NaN, Infinity, day])( "nonpositive, nonfinite or shorter duration %s never overfills progress", (duration) => {
  expect(programRewardView(reward({ total_countdown_duration_ms: duration }), now).passesProgressBarInvariant).toBe(false);
});
test("same-day future drops keep zero calendar days for the source progress and positive sub-day duration rounds up", () => {
  expect(programRewardView(reward({ next_reward_date: new Date(now + 1000).toISOString(), total_countdown_duration_ms: 1000 }), now)).toMatchObject({ passesGeneralUIInvariant: true, passesProgressBarInvariant: true, daysUntilReward: 0, totalDays: 1 });
});
test("concurrent consumers share one request and an unexpired result", async () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((done) => { resolve = done; });
  service.request.mockImplementationOnce(() => promise);
  const first = refreshProgramRewards(), second = refreshProgramRewards();
  expect(first).toBe(second);
  resolve({ status: 200, body: { rewards: [reward()] } });
  await first;
  await refreshProgramRewards();
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(useProgramRewardsStore.getState().rewards[0].reward_amount).toBe(250);
});
test("cache expires ten minutes after a nearby drop without crediting its reward", async () => {
  service.request.mockResolvedValue({ status: 200, body: { rewards: [reward({ next_reward_date: new Date(now + 1000).toISOString() })] } });
  await refreshProgramRewards();
  expect(useProgramRewardsStore.getState().expiresAt).toBe(now + 601000);
  vi.setSystemTime(now + 601001);
  service.request.mockResolvedValue({ status: 200, body: { rewards: [] } });
  await refreshProgramRewards();
  expect(useProgramRewardsStore.getState().rewards).toEqual([]);
});
test("payment processing bypasses the valid cache when revisiting", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { rewards: [reward({ program_current_state: "payment_processing", next_reward_date: null })] } });
  await refreshProgramRewards(); await refreshProgramRewards();
  expect(service.request).toHaveBeenCalledTimes(2);
});
test.each(["READY", "LOGOUT", "CONNECTION_CLOSED"])("late reward response cannot repopulate state after %s", async (event) => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((done) => { resolve = done; });
  service.request.mockImplementationOnce(() => promise);
  const pending = refreshProgramRewards();
  emit(event, event === "READY" ? { user: { ...ME, id: "1400000000000099999", premium_type: 2 }, guilds: [], session_id: "replacement" } : {});
  resolve({ status: 200, body: { rewards: [reward()] } });
  await expect(pending).rejects.toThrow(/session changed/);
  expect(useProgramRewardsStore.getState().rewards).toEqual([]);
});
test("entitlement revocation invalidates an in-flight snapshot before it can reveal old account rewards", async () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((done) => { resolve = done; });
  service.request.mockImplementationOnce(() => promise);
  const pending = refreshProgramRewards();
  emit("USER_UPDATE", { id: ME.id, premium_type: 3 });
  resolve({ status: 200, body: { rewards: [reward()] } });
  await expect(pending).rejects.toThrow(/session changed/);
  expect(useProgramRewardsStore.getState().rewards).toEqual([]);
  await refreshProgramRewards();
  expect(service.request).toHaveBeenCalledTimes(1);
});
test("Xbox eligibility requires the actual monthly Orb perk bit and third-party source", async () => {
  const perks = { active_perks_bitmask: [String(1n << 23n)], config_by_perk: { "23": { source: [2] } } };
  emit("USER_UPDATE", { id: ME.id, premium_type: 0, perks });
  expect(orbPerkSources({ ...ME, perks }, 23)).toEqual([2]);
  await refreshProgramRewards();
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(orbPerkSources({ ...ME, perks: { ...perks, active_perks_bitmask: ["0"] } }, 23)).toEqual([]);
});
