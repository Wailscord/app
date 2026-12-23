import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "@/stores";
import type { UserProfile } from "@/stores/actions/misc";
import { addToRotation, boardChanged, boardSubmission, canAddBoardGame, canSaveBoard, readBoard } from "./boardDraft";
import { saveBoard } from "./boardEditor";
import type { ProfileWidget } from "./contentTypes";
import { loadProfile, useProfileStore } from "./profileStore";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (url: string) => url }));
const user = { id: "1", username: "local", discriminator: "0", avatar: null, global_name: null };
const current: ProfileWidget = { id: "11", data: { type: "current_games", games: [{ game_id: "2", tags: ["casual"] }] } };
const favorite: ProfileWidget = { id: "12", data: { type: "favorite_games", games: [{ game_id: "3", comment: "a" }] } };
const app: ProfileWidget = { id: "13", data: { type: "application", application_id: "19" } };
const empty: ProfileWidget = { id: "draft:played_games", data: { type: "played_games", games: [] } };
const profile: UserProfile = { user, widgets: [current, favorite], user_profile: { bio: "local" } };
const cache = () => useProfileStore.getState().profiles;
function ready() {
  emit("READY", { user, users: [], guilds: [], relationships: [] });
  cache().set("1:", { type: "modal", profile });
}
beforeEach(ready);
afterEach(() => { emit("LOGOUT", null); request.mockReset(); });

function pending() {
  let finish: (body: unknown) => void = () => { throw new Error("Request not queued"); };
  request.mockReturnValueOnce(new Promise((resolve) => { finish = (body) => resolve({ status: 200, body }); }));
  return finish;
}

test("empty additions are transient, clearing an existing row removes it, and tag order and favorite text matter", () => {
  const a: ProfileWidget = { ...favorite, data: { type: "favorite_games", games: [{ game_id: "3", comment: "a", tags: [] }] } };
  expect(boardChanged([favorite], [empty, a])).toBe(false);
  expect(boardChanged([current], [{ ...current, data: { type: "current_games", games: [] } }])).toBe(true);
  expect(boardChanged([favorite], [{ ...a, data: { type: "favorite_games", games: [{ game_id: "3", comment: "b" }] } }])).toBe(true);
  const tagged = (tags: string[]): ProfileWidget => ({ ...current, data: { type: "current_games", games: [{ game_id: "2", tags }] } });
  expect(boardChanged([tagged(["casual", "love_it"])], [tagged(["love_it", "casual"])])).toBe(true);
  expect(boardChanged([favorite, current], [current, favorite])).toBe(true);
});

test("game selection excludes blocked and restricted games, including for adult accounts", () => {
  const game = { id: "10", name: "Pixel" };
  expect(canAddBoardGame(game)).toBe(true);
  expect(canAddBoardGame({ ...game, id: "484425151631589378" })).toBe(false);
  expect(canAddBoardGame({ ...game, content_classification: { discord_classifications: "16" } })).toBe(false);
  expect(canAddBoardGame({ ...game, content_classification: { agency_ratings: { esrb: { rating: 5 } } } })).toBe(false);
});

test("the playing shortcut creates a rotation only when a slot is available and never adds duplicates or restricted games", () => {
  const game = { id: "2", name: "Pixel" };
  const full: ProfileWidget[] = Array.from({ length: 10 }, (_, i) => ({ id: String(20 + i), data: { type: "application", application_id: String(40 + i) } }));
  expect(addToRotation(full, game)).toBeUndefined();
  const widgets = [favorite, current, ...full.slice(0, 8)];
  expect(addToRotation(widgets, game)).toBe(widgets);
  expect(addToRotation(widgets, { ...game, id: "3", content_classification: { developer_age_restricted: true } })).toBe(widgets);
  expect(addToRotation(widgets, { ...game, id: "3" })?.[1]).toEqual({
    id: current.id, data: { type: "current_games", games: [{ game_id: "3" }, { game_id: "2", tags: ["casual"] }] },
  });
  const result = addToRotation([favorite], game);
  expect(result && boardSubmission(result)).toEqual([{ data: { type: "current_games", games: [{ game_id: "2" }] } }, favorite]);
});

test("a sixth playing game opens an unsaveable draft without evicting an existing choice", () => {
  const games = Array.from({ length: 5 }, (_, index) => ({ game_id: String(10 + index) }));
  const rotation: ProfileWidget = { ...current, data: { type: "current_games", games } };
  const result = addToRotation([favorite, rotation], { id: "16", name: "New" });
  expect(result).toEqual([favorite, { id: rotation.id, data: { type: "current_games", games: [{ game_id: "16" }, ...games] } }]);
  const added = result?.[1].data;
  if (!result || added?.type !== "current_games") throw new Error("Missing rotation");
  expect(canSaveBoard(result)).toBe(false);
  added.games.pop();
  expect(canSaveBoard(result)).toBe(true);
  expect(games).toHaveLength(5);
});

test("only complete Board snapshots can be replaced, including when a future widget appears", async () => {
  const future = { id: "98", data: { type: "future" } };
  const stale = { ...profile, widgets: [current, future] };
  cache().set("1:", { type: "modal", profile: stale });
  await expect(saveBoard(stale, [])).rejects.toThrow();
  expect(readBoard([{ ...current, data: { type: "current_games", games: [{ game_id: "2" }, { game_id: "2" }] } }])).toBeUndefined();
  expect(readBoard([current, { ...current, id: "23" }])).toBeUndefined();
  expect(readBoard([app, { ...favorite, id: app.id }])).toBeUndefined();
  expect(readBoard([{ id: "99", data: { type: "clips_gallery", clips: [{ id: "1" }] } }])).toBeUndefined();
  expect(request).not.toHaveBeenCalled();
});

test("distinct application widgets share the ten-slot limit, with per-type limits for games and clips", () => {
  const apps: ProfileWidget[] = Array.from({ length: 10 }, (_, i) => ({ id: String(i + 100), data: { type: "application", application_id: String(20 + i) } }));
  expect(canSaveBoard(apps)).toBe(true);
  expect(canSaveBoard([...apps, current])).toBe(false);
  expect(canSaveBoard([app, { ...app, id: "14" }])).toBe(false);
  for (const [type, max] of [["favorite_games", 1], ["current_games", 5], ["played_games", 20], ["want_to_play_games", 20]] as const) {
    const games = Array.from({ length: max }, (_, i) => ({ game_id: String(i + 1) }));
    expect(canSaveBoard([{ id: "1", data: { type, games } }])).toBe(true);
    expect(canSaveBoard([{ id: "1", data: { type, games: [...games, { game_id: "99" }] } }])).toBe(false);
  }
  const clips = Array.from({ length: 5 }, (_, i) => ({ id: String(i + 1), file_id: `file-${i}`, title: "x".repeat(200) }));
  const gallery = { id: "1", data: { type: "clips_gallery" as const, clips } };
  expect(canSaveBoard([gallery])).toBe(false);
  clips.pop();
  expect(canSaveBoard([gallery])).toBe(true);
  clips[0].title += "x";
  expect(canSaveBoard([gallery])).toBe(false);
  clips[0] = clips[1];
  expect(readBoard([gallery])).toBeUndefined();
});

test("saving edited clips preserves recording metadata, never signed URLs or local draft identifiers", () => {
  const wire = { id: "17", file_id: "18", title: "Flight", local_clip_id: "local", game_id: "22", clip_events_timeline: [{ at: 10 }] };
  const gallery: ProfileWidget = { id: "16", updated_at: "yesterday", data: { type: "clips_gallery", clips: [
    { ...wire, video_url: "signed", thumbnail_url: "signed" }, { id: "20", file_id: "21" },
  ] } };
  const newApp = { ...app, id: "draft:application:19" };
  expect(boardSubmission([empty, newApp, gallery])).toEqual([{ data: app.data }, { id: "16", data: {
    type: "clips_gallery", clips: [wire, { id: "20", file_id: "21" }],
  } }]);
  expect(boardChanged([gallery], [{ id: "16", data: { type: "clips_gallery", clips: [{ id: "20", file_id: "21" }, wire] } }])).toBe(true);
});

test("a save publishes assigned IDs to each guild profile only after confirmation and supersedes concurrent profile reads", async () => {
  const other = { ...profile, user: { ...user, id: "2" } };
  cache().set("2:", { type: "modal", profile: other });
  cache().set("1:5", { type: "modal", profile: { ...profile, guild_member_profile: { bio: "guild" } } });
  const read = pending(), put = pending();
  const loading = loadProfile("1", "7", false, "modal");
  const saving = saveBoard(profile, [empty, { ...app, id: "draft:application:19" }, favorite]);
  expect(cache().get("1:")?.profile).toBe(profile);
  expect(request.mock.calls[1]).toEqual(["PUT", "/users/@me/widgets", null, { widgets: [{ data: app.data }, favorite] }]);
  await expect(saveBoard(profile, [])).rejects.toMatchObject({ name: "AbortError" });
  put({ widgets: [app, favorite] });
  await saving;
  read(profile);
  await loading;
  expect(cache().get("1:")?.profile?.widgets).toEqual([app, favorite]);
  expect(cache().get("1:5")?.profile).toMatchObject({ widgets: [app, favorite], guild_member_profile: { bio: "guild" } });
  expect(cache().has("1:7")).toBe(false);
  expect(cache().get("2:")?.profile).toBe(other);
  expect(request).toHaveBeenCalledTimes(2);
});

test("failed writes and incomplete echoes preserve the last confirmed profile and permit a retry", async () => {
  request.mockResolvedValueOnce({ status: 503, body: {} }).mockResolvedValueOnce({ status: 200, body: { widgets: [favorite] } })
    .mockResolvedValueOnce({ status: 200, body: { widgets: [] } });
  await expect(saveBoard(profile, [])).rejects.toThrow();
  await expect(saveBoard(profile, [current])).rejects.toThrow();
  expect(cache().get("1:")?.profile).toBe(profile);
  await saveBoard(profile, []);
  expect(cache().get("1:")?.profile?.widgets).toEqual([]);
});

test.each(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED", "USER_PROFILE_UPDATE"])("%s discards a late Board response", async (event) => {
  const finish = pending();
  const saving = saveBoard(profile, []);
  if (event === "READY") ready();
  else emit(event, { user });
  finish({ widgets: [] });
  await expect(saving).rejects.toMatchObject({ name: "AbortError" });
  expect(cache().get("1:")?.profile?.widgets).not.toEqual([]);
});
