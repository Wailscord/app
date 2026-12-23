import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { mockState } from "@/platform/mock/state";
import { ME } from "@/platform/mock/fixtures/users";
import { orbsMockState } from "@/platform/mock/fixtures/orbs";
import { emit } from "./dispatcher";
import { claimOrbAchievement, fetchOrbAchievements, refreshOrbBalance, useOrbStore } from "./orbs";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
beforeEach(() => {
  mockState().orbs = orbsMockState();
  service.request.mockReset().mockImplementation(request);
  service.requestWithOptions.mockReset().mockImplementation((method, path, query, body, options) => request(method, path, query, body, options));
  emit("READY", { user: ME, guilds: [], session_id: "orb-test" });
});
afterEach(() => emit("LOGOUT", {}));
test("a balance update supersedes an older in-flight balance snapshot", async () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((done) => { resolve = done; });
  service.request.mockImplementationOnce(() => promise);
  const pending = refreshOrbBalance();
  emit("VIRTUAL_CURRENCY_BALANCE_UPDATE", { balance: 4500 });
  resolve({ status: 200, body: { balance: 4000 } });
  await pending;
  expect(useOrbStore.getState().balance).toBe(4500);
});
test("a late balance response cannot disclose a previous account's balance after READY", async () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((done) => { resolve = done; });
  service.request.mockImplementationOnce(() => promise);
  const pending = refreshOrbBalance();
  emit("READY", { user: { ...ME, id: "1400000000000099999" }, guilds: [], session_id: "other-account" });
  resolve({ status: 200, body: { balance: 4000 } });
  await expect(pending).rejects.toThrow(/session changed/);
  expect(useOrbStore.getState().balance).toBeNull();
});
test("claiming a completed offline challenge credits the shared balance once and hides the claimed row", async () => {
  await fetchOrbAchievements();
  await claimOrbAchievement("offline-orb-introduction");
  expect(useOrbStore.getState().balance).toBe(4200);
  expect(mockState().orbs.balance).toBe(4200);
  expect(useOrbStore.getState().achievements.filter((entry) => entry.status === 2)).toEqual([]);
  await expect(claimOrbAchievement("offline-orb-introduction")).rejects.toThrow(/ready/);
  expect(mockState().orbs.balance).toBe(4200);
});
test("pending challenge claims do not create success, clear markers, or fabricate an Orb balance", async () => {
  mockState().orbs.pendingClaims.add("offline-orb-introduction");
  await fetchOrbAchievements();
  await claimOrbAchievement("offline-orb-introduction");
  expect(useOrbStore.getState().achievements.find((entry) => entry.achievement_identifier === "offline-orb-introduction")?.status).toBe(2);
  expect(useOrbStore.getState().pendingClaims.has("offline-orb-introduction")).toBe(true);
  expect(useOrbStore.getState().balance).toBe(4000);
  await expect(claimOrbAchievement("offline-orb-introduction")).rejects.toThrow(/ready/);
  expect(mockState().orbs.balance).toBe(4000);
});
test("ineligible and incomplete challenge claims cannot make account writes", async () => {
  await fetchOrbAchievements();
  await expect(claimOrbAchievement("offline-orb-nitro")).rejects.toThrow(/ready/);
  expect(service.request.mock.calls.some(([method]) => method === "POST")).toBe(false);
});
