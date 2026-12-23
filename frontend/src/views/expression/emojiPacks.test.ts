import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DiscordService } from "@/platform/native";
import { emit } from "@/stores/dispatcher";
import { loadEmojiPacks, packExperiment, usablePackEmoji, useEmojiPacks } from "@/stores/emojiPacks";
import { useUserSettingsStore } from "@/stores/userSettings";
import { murmurhash3 } from "@/utils/murmurhash";
import { queryEmojis } from "@/views/composer/autocomplete/queries";
import { customEmojiById, emojiName, quickReactions, resolveEmojis } from "./emojiData";
import { layout, move } from "./emojiGrid";
import { pinEmojiPack, recordUse } from "./pickerSettings";

vi.mock("@/platform/native", () => ({ DiscordService: {
  request: vi.fn(), loadFrecencySettings: vi.fn(), updateFrecencySettings: vi.fn(),
}, proxied: (s: string) => s }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const ready = (id = "1", bucket = 1, premium = 2) => emit("READY", {
  user: { id, username: "local", premium_type: premium }, guilds: [], session_id: "test",
  apex_experiments: { assignments: { 1: { [id]: { assignments: [[murmurhash3(packExperiment), bucket, 0]] } } } },
});
const sample = { id: "103", name: "pack_sunny", available: true, animated: true };
const faces = { id: "100", name: "Faces", available: true, emojis: [sample,
  { ...sample, id: "104", available: false }, { ...sample, id: "105", name: "a:1>" },
  { ...sample, id: "106", available: undefined }, { ...sample, id: "../1" }, { ...sample, name: "duplicate_id" }] };
const body = [faces, { ...faces, emojis: [{ ...sample, id: "109" }] },
  { ...faces, id: "200", emojis: [{ ...sample, id: "203" }] },
  { ...faces, id: "300", available: false, emojis: [{ ...sample, id: "303" }] },
  { ...faces, id: "../0" }, null];
const catalog = () => useEmojiPacks.getState();
const pins = () => useUserSettingsStore.getState().frecency.pinnedEmojiPacks;
const request = vi.mocked(DiscordService.request);
const load = vi.mocked(DiscordService.loadFrecencySettings);
const save = vi.mocked(DiscordService.updateFrecencySettings);
beforeEach(() => {
  ready();
  request.mockResolvedValue({ status: 200, body });
  load.mockResolvedValue({ pinnedEmojiPacks: { packIds: ["300", "200", "404"] }, favoriteEmojis: { emojis: ["103"] } });
  save.mockResolvedValue(undefined);
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); vi.restoreAllMocks(); });

test("search and favorites share usable emoji but disambiguation is not inserted into messages", async () => {
  await Promise.all([loadEmojiPacks(), loadEmojiPacks()]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0].slice(0, 2)).toEqual(["GET", "/emoji-packs"]);
  const { packs } = catalog();
  expect(packs.map((p) => p.id)).toEqual(["100", "200", "300"]);
  const custom = customEmojiById(packs);
  expect([...custom.keys()]).toEqual(["103", "203"]);
  expect(resolveEmojis(["103", "104", "303"], custom)).toEqual([expect.objectContaining({ id: "103", packId: "100", animated: true })]);
  expect(queryEmojis("packsunny", 10, packs).map(emojiName)).toEqual(["pack_sunny", "pack_sunny~1"]);
  const [picked] = queryEmojis("pack_sunny~1", 10, packs);
  expect(picked).toMatchObject({ name: "pack_sunny", id: "203" });
  recordUse(picked);
  await vi.waitFor(() => expect(quickReactions(1, packs)).toEqual([picked]));
  expect(quickReactions(1)).not.toEqual([picked]);
});

test("preview can inspect but cannot send from a tier without Nitro", async () => {
  ready("1", 1, 1);
  await loadEmojiPacks();
  expect(usablePackEmoji("103")).toBe(false);
  expect(usablePackEmoji("103", true)).toBe(true);
  expect(usablePackEmoji("104", true)).toBe(false);
  expect(usablePackEmoji("303", true)).toBe(false);
  ready("2", 0);
  await loadEmojiPacks();
  expect(request).toHaveBeenCalledTimes(1);
  expect(usablePackEmoji("103", true)).toBe(false);
  expect(catalog().packs).toEqual([]);
});

test.each([404, 403, 500])("a %i does not refetch in a render loop or authorize an item", async (status) => {
  request.mockResolvedValue({ status, body: { message: "fixture" } });
  await loadEmojiPacks();
  await loadEmojiPacks();
  expect(request).toHaveBeenCalledTimes(1);
  expect(catalog().status).toBe(status === 404 ? "ready" : "failed");
  expect(usablePackEmoji("103", true)).toBe(false);
});

test("a delayed catalog cannot cross a login even to the same account", async () => {
  const pending = deferred<{ status: number; body: unknown }>();
  request.mockReturnValueOnce(pending.promise);
  const first = loadEmojiPacks();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  ready();
  request.mockResolvedValue({ status: 200, body: [body[2]] });
  await loadEmojiPacks();
  pending.resolve({ status: 200, body });
  await first;
  expect(usablePackEmoji("103")).toBe(false);
  expect(usablePackEmoji("203")).toBe(true);
});

test("pinning serializes with removal, prunes inaccessible entries only on addition and preserves other fields", async () => {
  await loadEmojiPacks();
  pinEmojiPack("200", false);
  pinEmojiPack("100", true);
  pinEmojiPack("100", true);
  pinEmojiPack("300", true);
  pinEmojiPack("200", true);
  await vi.waitFor(() => expect(pins()).toEqual({ packIds: ["100", "200"] }));
  expect(save.mock.calls).toEqual([
    ["1", { pinnedEmojiPacks: { packIds: ["300", "404"] } }],
    ["1", { pinnedEmojiPacks: { packIds: ["100"] } }],
    ["1", { pinnedEmojiPacks: { packIds: ["100", "200"] } }],
  ]);
  expect(useUserSettingsStore.getState().frecency.favoriteEmojis).toEqual({ emojis: ["103"] });
});

test("a refused write rolls back before the next change", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await loadEmojiPacks();
  save.mockRejectedValueOnce(new Error("denied"));
  pinEmojiPack("100", true);
  pinEmojiPack("200", false);
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(pins()).toEqual({ packIds: ["300", "404"] });
});

test("changing sessions cancels both a settings load and the pins queued behind it", async () => {
  await loadEmojiPacks();
  const pending = deferred<Record<string, unknown>>();
  load.mockReturnValueOnce(pending.promise);
  pinEmojiPack("100", true);
  pinEmojiPack("200", true);
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  pending.resolve({ pinnedEmojiPacks: { packIds: ["100"] } });
  await vi.waitFor(() => expect(catalog().status).toBe("idle"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(pins()).toBeUndefined();
  expect(save).not.toHaveBeenCalled();
});

test("the discovery banner reserves vertical space but never intercepts an arrow navigation target", async () => {
  await loadEmojiPacks();
  const section = { id: "100", name: "Faces", emojis: [...customEmojiById(catalog().packs).values()] };
  const rows = layout([section], 1, new Set(), new Set(), 127);
  expect(rows[0].top).toBe(127);
  expect(move(rows, null, "ArrowDown")).toEqual({ sectionId: "100", index: 0 });
});
