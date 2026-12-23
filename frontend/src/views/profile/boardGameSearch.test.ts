import { beforeEach, expect, test, vi } from "vitest";
import { getBoardPickerGame, searchPickerGames } from "./boardGameSearch";

const { api, gateway } = vi.hoisted(() => ({ api: vi.fn(), gateway: { connected: true, generation: 0 } }));
vi.mock("@/stores/actions/messages", () => ({ api }));
vi.mock("@/stores/actions/statusGames", () => ({ getCachedGame: () => undefined, cacheGameRecords: vi.fn() }));
vi.mock("@/stores/user", () => ({ getCurrentUserId: () => "1" }));
vi.mock("@/stores/lurking", () => ({ useLurkingStore: { getState: () => gateway } }));
vi.mock("@/stores/dispatcher", () => ({ on: vi.fn() }));
vi.mock("@/platform/native", () => ({ proxied: (url: string) => url }));
vi.mock("./profileContent", () => ({ profileWidgets: vi.fn() }));

beforeEach(() => {
  gateway.generation++;
  api.mockReset();
});

test("autocomplete preserves rank and requires eligible full game records even when search omits classifications", async () => {
  const excluded = "484425151631589378";
  api.mockResolvedValueOnce([{ id: "2" }, { id: "3" }, { id: "4" }, { id: "2" }, { id: excluded }, { id: "5", platform_availability: ["desktop"] }])
    .mockResolvedValueOnce([
      { id: "5", name: "Last" }, { id: "3", name: "Restricted", content_classification: { developer_age_restricted: true } },
      { id: excluded, name: "Excluded" }, { id: "2", name: "First" }, { id: "6", name: "Unrequested" },
    ]);
  expect(await searchPickerGames("name", () => true)).toEqual([
    { id: "2", name: "First" }, { id: "5", name: "Last", platform_availability: ["desktop"] },
  ]);
});

test("a new gateway session cannot inherit or hydrate the previous search", async () => {
  api.mockResolvedValueOnce([{ id: "2" }]);
  const pending = searchPickerGames("name", () => true);
  gateway.generation++;
  expect(await pending).toEqual([]);
  expect(api).toHaveBeenCalledTimes(1);
  api.mockResolvedValueOnce([{ id: "2" }]).mockResolvedValueOnce([{ id: "2", name: "Game" }]);
  await searchPickerGames("name", () => true);
  expect(getBoardPickerGame("2")?.name).toBe("Game");
  gateway.generation++;
  expect(getBoardPickerGame("2")).toBeUndefined();
});

test("profile queries never load Board defaults, reuse successful answers, and suppress longer misses only after seven letters", async () => {
  const search = (query: string) => searchPickerGames(query, () => true, "profiles");
  api.mockResolvedValue([]);
  for (const q of ["", "abcdef", "abcdefg", "abcdefgh", "abcdef"]) expect(await search(q)).toEqual([]);
  expect(api.mock.calls).toEqual(["abcdef", "abcdefg"].map((q) => ["GET", "/games/autocomplete", undefined, { q: [q], filter_group: ["default"] }]));
  gateway.generation++;
  api.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce([{ id: "22" }]).mockResolvedValueOnce([{ id: "22", name: "Recovered" }]);
  await expect(search("abcdefgh")).rejects.toThrow("Offline");
  expect(await search("abcdefgh")).toEqual([{ id: "22", name: "Recovered" }]);
});

test("lost sessions and cancelled searches cannot publish games even after autocomplete succeeds", async () => {
  let current = true;
  api.mockResolvedValueOnce([{ id: "20" }]).mockImplementationOnce(async () => {
    current = false;
    return [{ id: "20", name: "Old query" }];
  });
  expect(await searchPickerGames("old", () => current, "profiles")).toEqual([]);
  api.mockResolvedValueOnce([{ id: "21" }]).mockImplementationOnce(async () => {
    gateway.generation++;
    return [{ id: "21", name: "Old session" }];
  });
  expect(await searchPickerGames("old account", () => true, "profiles")).toEqual([]);
  expect(getBoardPickerGame("21")).toBeUndefined();
});

test("widget suggestions exclude saved games across widgets and use a separate wishlist stack", async () => {
  const ids = Array.from({ length: 40 }, (_, i) => String(i + 10));
  const wishlist = ids.map((id) => `1${id}`);
  api.mockResolvedValueOnce({ suggested_games: ids, suggested_wishlist_games: wishlist }).mockImplementation(
    async (_method, _path, _body, query) => query.game_ids.map((id: string) => ({ id, name: id, media: { cover: { type: "hash", value: "cover" } } })),
  );
  const saved = [{ id: "2", data: { type: "played_games" as const, games: [{ game_id: "10" }] } }];
  const current = await searchPickerGames("", () => true, "current_games", saved);
  const favorite = await searchPickerGames("", () => true, "favorite_games", saved);
  const wanted = await searchPickerGames("", () => true, "want_to_play_games", saved);
  expect(current.slice(0, 6).map((game) => game.id)).toEqual(ids.slice(1, 7));
  expect(favorite[0].id).toBe("17");
  expect(wanted[0].id).toBe("110");
});
