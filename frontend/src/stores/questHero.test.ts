import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { mockState } from "@/platform/mock/state";
import { ME } from "@/platform/mock/fixtures/users";
import { orbsMockState } from "@/platform/mock/fixtures/orbs";
import { questsMockState } from "@/platform/mock/fixtures/quests";
import { questHeroHasEntrypoint, type QuestHero } from "@/views/quests/data";
import { murmurhash3 } from "@/utils/murmurhash";
import { emit } from "./dispatcher";
import { fetchQuestHero, getActiveQuestHero, markQuestHeroSeen, useQuestStore } from "./quests";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const now = Date.parse("2026-10-25T12:00:00Z"), hash = murmurhash3("2026-11-quest-home-hero-shared-ad-refresh");
function ready(id = ME.id, shared = false) {
  emit("READY", { user: { ...ME, id }, guilds: [], session_id: `hero-${id}`, apex_experiments: shared ? { assignments: { 1: { [id]: { assignments: [[hash, 2]] } } } } : undefined });
}
function hero(): QuestHero {
  return { id: "offline-promotion", label_title: "", label_subtitle: "Offline fixture", starts_at: "2026-01-01T00:00:00Z", ends_at: "2099-01-01T00:00:00Z", quest_home_entrypoint: { image: "assets/content/fixture.png", gradient_preset: 1 } };
}
function response(ttl?: number) {
  const { starts_at, ends_at, ...creative_content } = hero();
  return { status: 200, body: { decisions: [{ creative: { creative_type: 2, creative_content, starts_at, ends_at }, response_ttl_seconds: ttl }] } };
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(now);
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  service.request.mockReset().mockImplementation(request);
  service.requestWithOptions.mockReset().mockImplementation((method, path, query, body, options) => request(method, path, query, body, options));
  const state = mockState(); state.orbs = orbsMockState(); state.quests = questsMockState(state.orbs); state.quests.hero = hero();
  ready();
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); vi.unstubAllGlobals(); });

test("creative-envelope expiry controls the visible promotion, not its label or task dates", async () => {
  await fetchQuestHero();
  expect(questHeroHasEntrypoint(getActiveQuestHero())).toBe(true);
  expect(getActiveQuestHero(Date.parse("2099-01-01T00:00:00Z"))).toBeNull();
  useQuestStore.setState({ hero: { ...hero(), ends_at: undefined } });
  expect(getActiveQuestHero()).toBeNull();
  useQuestStore.setState({ hero: { ...hero(), ends_at: "invalid" } });
  expect(getActiveQuestHero()).toBeNull();
});

test.each([
  [{ gradient_preset: 1 }, false],
  [{ linear_gradient: { start: "blue" } }, false],
  [{ linear_gradient: { start: "blue", end: "purple" } }, true],
  [{ radial_gradient: { start: "blue", end: "purple" } }, true],
  [{ tooltip_title: "Title" }, false],
  [{ tooltip_title: "Title", tooltip_subtitle: "Body" }, true],
])("entrypoint content %j follows native onboarding precedence", (entry, visible) => {
  expect(questHeroHasEntrypoint({ ...hero(), quest_home_entrypoint: entry })).toBe(visible);
});

test("a pending hero read is shared and the legacy refresh boundary is five minutes inclusive", async () => {
  let release: ((value: ReturnType<typeof response>) => void) | undefined;
  service.request.mockImplementationOnce(() => new Promise<ReturnType<typeof response>>((resolve) => { release = resolve; }));
  const first = fetchQuestHero(), second = fetchQuestHero();
  expect(service.request).toHaveBeenCalledTimes(1);
  if (!release) throw new Error("Missing pending hero request");
  release(response()); await Promise.all([first, second]);
  vi.setSystemTime(now + 300_000); await fetchQuestHero();
  expect(service.request).toHaveBeenCalledTimes(1);
  vi.setSystemTime(now + 300_001); await fetchQuestHero();
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("shared refresh expires at the canonical decision TTL and waits for focus", async () => {
  ready(ME.id, true);
  vi.stubGlobal("document", { hasFocus: () => true });
  service.request.mockImplementation(() => Promise.resolve(response(1)));
  await fetchQuestHero(); vi.setSystemTime(now + 1000);
  expect(getActiveQuestHero()).not.toBeNull(); await fetchQuestHero();
  expect(service.request).toHaveBeenCalledTimes(1);
  vi.setSystemTime(now + 1001); expect(getActiveQuestHero()).toBeNull();
  vi.stubGlobal("document", { hasFocus: () => false }); await fetchQuestHero();
  expect(service.request).toHaveBeenCalledTimes(1);
  vi.stubGlobal("document", { hasFocus: () => true }); await fetchQuestHero();
  expect(service.request).toHaveBeenCalledTimes(2);
});

test.each([undefined, 0, -1, 21_601])("missing or invalid TTL %s retains the native six-hour maximum", async (ttl) => {
  ready(ME.id, true); service.request.mockResolvedValue(response(ttl));
  await fetchQuestHero();
  vi.setSystemTime(now + 21_600_001);
  expect(getActiveQuestHero()).toBeNull();
});

test("seen promotion state is account-private and an old response cannot enter a replacement session", async () => {
  await fetchQuestHero(); markQuestHeroSeen(hero().id);
  expect(useQuestStore.getState().heroSeenId).toBe(hero().id);
  ready("1400000000000099999");
  expect(useQuestStore.getState().heroSeenId).toBeNull();
  let release: ((value: ReturnType<typeof response>) => void) | undefined;
  service.request.mockImplementationOnce(() => new Promise<ReturnType<typeof response>>((resolve) => { release = resolve; }));
  const pending = fetchQuestHero(); ready();
  if (!release) throw new Error("Missing pending hero request");
  release(response()); await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(useQuestStore.getState().hero).toBeNull();
  expect(useQuestStore.getState().heroSeenId).toBe(hero().id);
});
