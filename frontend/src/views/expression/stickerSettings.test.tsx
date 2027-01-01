import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MenuEntry } from "@/components/common";
import { greetingSticker } from "@/discord/greet";
import type { StickerItem } from "@/discord/types";
import * as registry from "@/extensions/registry";
import { STICKER_PACKS } from "@/platform/mock/fixtures/expression";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME } from "@/platform/mock/fixtures/users";
import { fetchStickerPacks } from "@/stores/actions/composer";
import { sendGreeting } from "@/stores/actions/greet";
import { emit } from "@/stores/dispatcher";
import { useUserSettingsStore } from "@/stores/userSettings";
import { MessageType } from "@/views/chat/constants";
import { useStickerMenu } from "@/views/menus/StickerContextMenu";
import { recordStickerUse, toggleFavoriteSticker } from "./pickerSettings";

const service = vi.hoisted(() => ({
  request: vi.fn(), requestWithOptions: vi.fn(), loadFrecencySettings: vi.fn(), updateFrecencySettings: vi.fn(),
}));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const first = { id: "301", guild_id: "100", type: 2, format_type: 1, name: "Fish", tags: "fish", description: null };
const second = { ...first, id: "302", name: "Shark" };
const guild = { id: "100", name: "Aquarium", owner_id: ME.id, stickers: [first, second],
  joined_at: "2024-01-01", channels: [{ id: "101", type: 0 }], members: [{ user: ME, roles: [] }] };
const save = service.updateFrecencySettings;

beforeEach(() => {
  emit("READY", { user: ME, guilds: [guild], session_id: "local", auth_session_id_hash: "original" });
  service.loadFrecencySettings.mockResolvedValue({});
  save.mockResolvedValue(undefined);
});
afterEach(() => { emit("LOGOUT", null); vi.restoreAllMocks(); vi.resetAllMocks(); });

function menuFor(sticker: StickerItem, developer = true) {
  let items: MenuEntry[] = [];
  function Menu() {
    items = useStickerMenu(sticker, developer);
    return null;
  }
  renderToStaticMarkup(<Menu />);
  return items;
}

test("message favorites use the local sticker, preserve unloaded IDs and do not invert a queued add", async () => {
  const item = { id: first.id, name: first.name, format_type: first.format_type };
  const unknown = menuFor({ ...item, id: "999" }, false).map((entry) => entry.id);
  expect(unknown).not.toContain("favorite");
  expect(unknown).toEqual(expect.arrayContaining(["open-sticker", "copy-sticker-link"]));
  const add = menuFor(item).find((entry) => entry.id === "favorite");
  if (add?.type !== "item" || !add.action) throw new Error("Missing Favorite Sticker action");
  service.loadFrecencySettings.mockResolvedValue({ favoriteStickers: { stickerIds: ["999", second.id] } });
  add.action();
  add.action();
  toggleFavoriteSticker(second.id);
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(save.mock.calls).toEqual([
    [ME.id, { favoriteStickers: { stickerIds: ["999", second.id, first.id] } }],
    [ME.id, { favoriteStickers: { stickerIds: ["999", first.id] } }],
  ]);
});

test("only a full guild and pack snapshot can prune missing stickers", async () => {
  emit("GUILD_CREATE", { id: "200", name: "Other" });
  service.request.mockResolvedValue({ status: 200, body: { sticker_packs: STICKER_PACKS } });
  const [pack] = await fetchStickerPacks();
  const packed = pack.stickers[0];
  expect(menuFor(packed).some((entry) => entry.id === "favorite")).toBe(true);
  service.loadFrecencySettings.mockResolvedValue({ favoriteStickers: { stickerIds: ["999", packed.id] } });
  toggleFavoriteSticker(first.id);
  await vi.waitFor(() => expect(save).toHaveBeenCalledWith(ME.id, { favoriteStickers: { stickerIds: ["999", packed.id, first.id] } }));
  emit("GUILD_STICKERS_UPDATE", { guild_id: "200", stickers: [] });
  toggleFavoriteSticker(second.id);
  await vi.waitFor(() => expect(save).toHaveBeenLastCalledWith(ME.id, { favoriteStickers: { stickerIds: [packed.id, first.id, second.id] } }));
});

test("unresolved favorites count toward the cap but removing one frees a slot", async () => {
  const toast = vi.spyOn(registry, "showToast").mockImplementation(() => {});
  const unknown = Array.from({ length: 249 }, (_, index) => String(1000 + index));
  service.loadFrecencySettings.mockResolvedValue({ favoriteStickers: { stickerIds: [first.id, ...unknown] } });
  toggleFavoriteSticker(second.id);
  toggleFavoriteSticker(first.id);
  toggleFavoriteSticker(second.id);
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(toast).toHaveBeenCalledWith(expect.stringContaining("250"), { kind: "error" });
  expect(useUserSettingsStore.getState().frecency.favoriteStickers).toEqual({ stickerIds: [...unknown, second.id] });
});

test("history keeps the 100 most recently sampled stickers, even if the oldest scores highest", async () => {
  const stickers = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [String(1000 + index), {
    recentUses: [String(1000 + index)], totalUses: index === 0 ? 50 : 1, frecency: index === 0 ? 5000 : 100,
  }]));
  service.loadFrecencySettings.mockResolvedValue({ stickerFrecency: { stickers } });
  recordStickerUse(first.id);
  recordStickerUse(first.id);
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  const history = save.mock.calls[1][1].stickerFrecency.stickers;
  expect(Object.keys(history)).toHaveLength(100);
  expect(history["1000"]).toBeUndefined();
  expect(history["1001"]).toEqual(stickers["1001"]);
  expect(history[first.id]).toMatchObject({ totalUses: 2, score: 200, frecency: 200 });
});

test("only an accepted greeting from the active session counts toward recent stickers", async () => {
  const writer = new Writer("101", null);
  const join = writer.system(2, "cleo", MessageType.USER_JOIN);
  const reply = writer.say(1, ME, "", { type: MessageType.REPLY });
  service.requestWithOptions.mockResolvedValueOnce({ status: 429, body: { message: "Rate limited" } })
    .mockImplementationOnce(async () => {
      emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
      return { status: 200, body: reply };
    }).mockResolvedValueOnce({ status: 200, body: reply });
  await expect(sendGreeting(join, ME.id)).rejects.toMatchObject({ status: 429 });
  await expect(sendGreeting(join, ME.id)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.loadFrecencySettings).not.toHaveBeenCalled();
  await sendGreeting(join, ME.id);
  const { id } = greetingSticker(join, ME.id);
  await vi.waitFor(() => expect(save).toHaveBeenCalledWith(ME.id, { stickerFrecency: { stickers: {
    [id]: { totalUses: 1, recentUses: [expect.any(String)], score: 100, frecency: 100 },
  } } }));
});
