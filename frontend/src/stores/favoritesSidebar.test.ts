import { beforeEach, expect, test, vi } from "vitest";
import { AUTO_ADDED_CATEGORY, favoriteLimit, getFavorites } from "./favorites";
import { favoriteMoves, getFavoriteGroups, shownFavorites } from "./favoritesSidebar";
import { addFavorites, moveFavorites, removeFavorite } from "./actions/favorites";
import { emit } from "./dispatcher";
import { mergeSettingsLocal, useUserSettingsStore } from "./userSettings";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({
  isMock: true,
  AppService: { setLocation: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
  DiscordService: { updateUserSettings: save },
}));

const text = (id: string, position: number) => ({ id, type: 0, name: `channel-${id}`, position });
const guild = { id: "10", name: "Guild", roles: [{ id: "10", permissions: "66560" }],
  channels: [text("11", 0), text("12", 1), text("13", 2), text("14", 3), { id: "15", type: 2, name: "voice", position: 4 }] };
const reference = (position: number, parentId = "0") => ({ type: "REFERENCE_ORIGINAL", channelType: 0, nickname: "", position, parentId });

function start(premium_type: number, favoriteChannels: Record<string, unknown>) {
  emit("READY", { user: { id: "1", premium_type }, guilds: [guild] });
  mergeSettingsLocal({ favorites: { favoriteChannels } });
}

beforeEach(() => {
  save.mockImplementation(async (_account: string, patch: { favorites: object }) => ({
    settings: { favorites: { ...useUserSettingsStore.getState().settings.favorites as object, ...patch.favorites } },
  }));
});

test("a free account stops at three channels and keeps the ones already added", async () => {
  start(0, { 11: reference(1), 12: reference(2) });
  const result = await addFavorites(["13", "14"], { parentId: null });
  expect(result).toEqual({ added: true, reached: { limit: 3, canUpsell: true } });
  expect(Object.keys(getFavorites())).toEqual(["11", "12", "13"]);
  expect(favoriteLimit().full).toBe(true);
});

test("a new category is reused for the next thread and its channels return to the top when it is removed", async () => {
  start(2, {});
  await addFavorites(["11"], { categoryName: AUTO_ADDED_CATEGORY });
  await addFavorites(["12"], { categoryName: "auto-added threads" });
  const [root, category] = getFavoriteGroups();
  expect(root.rows).toEqual([]);
  expect(category.rows.map(({ channel }) => channel.id)).toEqual(["11", "12"]);
  await removeFavorite(category.category?.id ?? "");
  expect(getFavoriteGroups().map(({ rows }) => rows.map(({ channel }) => channel.id))).toEqual([["11", "12"]]);
});

test("moving before a neighbour saves only shifted positions and never mixes voice with text", async () => {
  start(2, { 11: reference(1), 12: reference(2), 13: reference(3), 15: { ...reference(0), channelType: 2 } });
  const moves = favoriteMoves("13", { parentId: null, anchor: "12" });
  expect(moves).toEqual([{ id: "13", position: 2 }, { id: "12", position: 3 }]);
  await moveFavorites(moves);
  expect(getFavoriteGroups()[0].rows.map(({ channel }) => channel.id)).toEqual(["11", "13", "12", "15"]);
  expect(favoriteMoves("11", { parentId: null, anchor: "15" })).toEqual([]);
});

test("a collapsed category hides read channels but keeps the connected one", () => {
  start(2, { 90: { type: "CATEGORY", nickname: "Work", position: 1, parentId: "0", collapsed: true }, 11: reference(2, "90"), 15: { ...reference(3, "90"), channelType: 2 } });
  expect(shownFavorites()[1].rows).toEqual([]);
  expect(shownFavorites("15")[1].rows.map(({ channel }) => channel.id)).toEqual(["15"]);
});
