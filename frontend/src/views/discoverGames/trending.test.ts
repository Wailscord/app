import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { getCachedGame } from "@/stores/actions/statusGames";
import { emit } from "@/stores/dispatcher";
import { murmurhash3 } from "@/utils/murmurhash";
import { discoveryGameVisible } from "./shared";
import { fetchTrending, newThisWeek, officialInviteCode, useChartStore } from "./trending";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url, isMock: false }));

const game = { id: "384", name: "Moon Base" };
const week = "2026-12-14";
const entry = { game_id: game.id, game, rank: 2, total_players_pct_change: 0.073, categories: [] };
const response = { status: 200, body: { week, games: [entry] } };
function login(bucket = 1) {
  const assignments = [[murmurhash3("2026-10-game-discovery"), bucket, 0]];
  emit("READY", { user: ME, guilds: [], apex_experiments: { assignments: { 1: { [ME.id]: { assignments } } } } });
}
const { getState } = useChartStore;
beforeEach(() => {
  vi.useFakeTimers();
  service.request.mockReset().mockResolvedValue(response);
  login();
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
});

test("only fetches while assigned and shares a single chart for six hours", async () => {
  login(0);
  await fetchTrending();
  expect(service.request).not.toHaveBeenCalled();
  login();
  await Promise.all([fetchTrending(), fetchTrending()]);
  expect(getCachedGame(game.id)).toEqual(game);
  expect(getState().chart?.entries[0]).toMatchObject({ game_id: game.id, rank: 2 });
  vi.advanceTimersByTime(6 * 3_600_000 - 1);
  await fetchTrending();
  expect(service.request).toHaveBeenCalledTimes(1);
  service.request.mockResolvedValueOnce({ status: 503, body: {} });
  vi.advanceTimersByTime(1);
  await fetchTrending();
  expect(getState().failed).toBe(true);
  expect(getState().chart?.entries[0].rank).toBe(2);
  vi.advanceTimersByTime(299_999);
  await fetchTrending();
  expect(service.request).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(1);
  service.request.mockResolvedValueOnce({ status: 200, body: { week, games: [] } });
  await fetchTrending();
  expect(getState()).toMatchObject({ failed: false, chart: { week, entries: [] } });
});

test("a new READY for the same account discards in-flight chart and game records", async () => {
  const old = fetchTrending();
  login();
  await old;
  expect(getState().chart).toBeUndefined();
  expect(getCachedGame(game.id)).toBeUndefined();
});

test("a mismatched game cannot supply the profile or guild for a rank", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { week, games: [
    { ...entry, game_id: "8" }, { ...entry, game: { id: "45" } }, entry, { ...entry, rank: 4 },
  ] } });
  await fetchTrending();
  expect(getState().chart?.entries.map((row) => row.rank)).toEqual([2]);
  expect(getCachedGame("45")).toBeUndefined();
});

test("Discover suppresses disabled, adult and malformed game records even for adults", () => {
  expect(discoveryGameVisible(game)).toBe(true);
  expect(discoveryGameVisible({ ...game, id: "invalid" })).toBe(false);
  expect(discoveryGameVisible({ ...game, game_flags: 1 })).toBe(false);
  for (const content_classification of [{ developer_age_restricted: true }, { discord_classifications: "16" },
    { discord_classifications: "unknown" }, { agency_ratings: { esrb: { rating: 5 } } }]) {
    expect(discoveryGameVisible({ ...game, content_classification })).toBe(false);
  }
});

test("new releases require zero change and fall within the seven calendar days ending on chart day", () => {
  expect(newThisWeek(week, "2026-12-07T23:59:59Z", 0)).toBe(false);
  expect(newThisWeek(week, "2026-12-08T00:00:00Z", 0)).toBe(true);
  expect(newThisWeek(week, "2026-12-14T16:30:00Z", 0)).toBe(true);
  expect(newThisWeek(week, "2026-12-15", 0)).toBe(false);
  expect(newThisWeek(week, week, 0.001)).toBe(false);
  expect(newThisWeek(week, undefined, 0)).toBe(false);
});

test("official server links only resolve Discord invitation destinations", () => {
  const code = (invite_link_url: string) => officialInviteCode({ id: "21", name: "Arcade", invite_link_url });
  for (const url of ["https://discord.gg/arcade", "https://discord.com/invite/arcade", "/invite/arcade"]) expect(code(url)).toBe("arcade");
  for (const url of ["https://example.com/invite/me", "https://discord.gg.example.com/arcade", "http://discord.gg/x",
    "https://discord.com@discord.gg/x", "https://discord.com/channels/21", "discord://-/invite/x", "//discord.gg/x"]) expect(code(url)).toBeUndefined();
});
