import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { getCachedGame } from "@/stores/actions/statusGames";
import { emit } from "@/stores/dispatcher";
import { autocompleteGames, changeGamePage, filterOptions, normalizeGameQuery, resetGamesSearch, submitGameSearch,
  toggleGameFilter, useGamesSearch } from "./search";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const results = {
  games: [{ id: "101", name: "Moon Base" }], total_count: 600,
  facets: { genres: [{ value: 8, count: 25 }], platform_availability: [{ value: "desktop", count: 7 }] },
};
function login() {
  emit("READY", { user: ME, guilds: [], private_channels: [] });
}
function submit(input: string) {
  useGamesSearch.setState({ input });
  submitGameSearch();
}
const current = () => useGamesSearch.getState().search;

beforeEach(() => {
  vi.useFakeTimers();
  service.request.mockReset().mockResolvedValue({ status: 200, body: results });
  login();
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
});

test("deduplicates equivalent requests and reuses a warm page after reselecting Games", async () => {
  submit("    ");
  submit(" MOON_base ");
  submit("moon base");
  await vi.advanceTimersByTimeAsync(0);
  expect(current()?.query).toBe("moon base");
  expect(getCachedGame("101")?.name).toBe("Moon Base");
  useGamesSearch.setState({ view: "trending" });
  resetGamesSearch();
  expect(useGamesSearch.getState()).toMatchObject({ input: "", view: "featured", search: undefined });
  submit(" Moon_Base ");
  expect(current()?.entry.data?.games[0].name).toBe("Moon Base");
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/games/search",
    { q: ["moon base"], filter_group: ["showcase"], limit: ["25"], offset: ["0"] }, undefined);
  await vi.advanceTimersByTimeAsync(3_600_001);
  submit("Moon_Base");
  expect(current()?.entry.loading).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("pages by raw offset up to 500 and restarts from zero with sorted, repeated filters", async () => {
  submit("Moon");
  await vi.advanceTimersByTimeAsync(0);
  changeGamePage(20);
  changeGamePage(21);
  await vi.advanceTimersByTimeAsync(0);
  expect(current()?.page).toBe(20);
  expect(service.request.mock.calls.at(-1)?.[2].offset).toEqual(["475"]);
  toggleGameFilter(8);
  toggleGameFilter(3);
  toggleGameFilter("mobile");
  toggleGameFilter("console");
  expect(current()?.previous?.total_count).toBe(600);
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request.mock.calls.at(-1)?.[2]).toMatchObject({
    genres: ["3", "8"], platform_availability: ["console", "mobile"], offset: ["0"],
  });
  expect(filterOptions(results.facets.genres, current()?.genres ?? [], (a, b) => a - b)).toEqual([[3, 0], [8, 25]]);
});

test("only suppresses autocomplete beyond a known empty prefix of at least seven characters", async () => {
  service.request.mockResolvedValue({ status: 200, body: [] });
  const query = normalizeGameQuery(`  STAR_WARS${"x".repeat(100)} `);
  expect(query).toBe(`star wars${"x".repeat(91)}`);
  for (const prefix of ["abcdef", "abcdefg", "abcdefgh"]) {
    autocompleteGames(prefix);
    await vi.advanceTimersByTimeAsync(0);
  }
  expect(service.request.mock.calls.map((call) => call[2].q[0])).toEqual(["abcdef", "abcdefg"]);
  expect(autocompleteGames("abcdefgh").data).toEqual([]);
});

test("same-query submit retries an unavailable page, while late data never replaces a different search", async () => {
  service.request.mockResolvedValueOnce({ status: 503, body: {} });
  submit("Moon");
  await vi.advanceTimersByTimeAsync(0);
  expect(current()?.entry).toMatchObject({ loading: false });
  submit("Moon");
  expect(current()?.entry.loading).toBe(true);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...results, games: [], total_count: 0 } });
  submit("Mars");
  await vi.advanceTimersByTimeAsync(0);
  expect(current()?.entry.data?.games).toEqual([]);
  expect(current()?.previous).toBeUndefined();
});

test("logout and READY discard pending pages, prefix caches and retries even on the same account", async () => {
  service.request.mockResolvedValueOnce({ status: 429, body: { retry_after: 2 } });
  autocompleteGames("moon");
  await vi.advanceTimersByTimeAsync(0);
  submit("Moon");
  await Promise.resolve();
  emit("LOGOUT", null);
  login();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(service.request).toHaveBeenCalledTimes(2);
  expect(getCachedGame("101")).toBeUndefined();
  expect(current()).toBeUndefined();
  expect(useGamesSearch.getState().suggestions.size).toBe(0);
  submit("Moon");
  await vi.advanceTimersByTimeAsync(0);
  expect(getCachedGame("101")?.name).toBe("Moon Base");
});
