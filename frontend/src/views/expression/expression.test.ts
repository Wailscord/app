import { describe, expect, it, vi } from "vitest";
import { DiscordService } from "@/platform/native";
import { emit } from "@/stores/dispatcher";
import { useUserSettingsStore } from "@/stores/userSettings";
import { favoriteKey, favoriteKeys, resolveEmojis, unicodeByFirstName, withTone, type PickerEmoji } from "./emojiData";
import { COMFORTABLE, layout, move, rowAt, type Section } from "./emojiGrid";
import { masonry, savedGifs, toggleGif, type Gif, type GifFavorites } from "./gifs";
import { sortExpressions } from "./pickerRedesign";
import { editFavoriteGifs, toggleFavoriteEmoji } from "./pickerSettings";

const account = vi.hoisted(() => ({
  favoriteEmojis: { emojis: ["heart", "9876543210"] },
  favoriteGifs: { gifs: {}, hideTooltip: true } as GifFavorites,
}));
vi.mock("@/platform/native", () => ({
  DiscordService: {
    loadFrecencySettings: vi.fn(async () => structuredClone(account)),
    updateFrecencySettings: vi.fn(async (accountId: string, patch: Partial<typeof account>) => {
      if (accountId !== "1") throw new Error("The current account changed.");
      return Object.assign(account, structuredClone(patch));
    }),
  },
  proxied: (url: string) => url,
}));

const blob: PickerEmoji = { type: "custom", guildId: "1", id: "22", name: "blob", available: true, animated: false };
const gif: Gif = { url: "https://tenor.com/view/dancing-cat", src: "//media.tenor.com/cat.webm", gif_src: "//media.tenor.com/cat.gif", width: 240, height: 120 };

function section(id: string, count: number): Section {
  return { id, name: id, emojis: Array.from({ length: count }, (_, i) => ({ ...blob, id: String(i) })) };
}

describe("emoji keyboard navigation", () => {
  const rows = layout([section("a", 5), section("b", 12), section("c", 4)], 3, new Set(["b"]), new Set());
  it("keeps the same emoji selected when larger cells wrap it past the banner onto the next row", () => {
    const sections = [section("a", 12), section("b", 2)];
    const compact = layout(sections, 9, new Set(), new Set(), 127);
    const last = move(compact, { sectionId: "a", index: 0 }, "End");
    const wide = layout(sections, 8, new Set(), new Set(), 127, COMFORTABLE);
    const row = wide[rowAt(wide, last)];
    expect(row.top).toBe(127 + 32 + 56);
    expect(move(wide, last, "ArrowUp")).toEqual({ sectionId: "a", index: 0 });
    expect(wide[rowAt(wide, { sectionId: "b", index: 0 })].top).toBe(row.top + 56 + 12 + 32);
  });
  it("crosses headers, skips collapsed sections and clamps to a short final row", () => {
    const first = move(rows, null, "ArrowDown");
    expect(first).toEqual({ sectionId: "a", index: 0 });
    const end = move(rows, first, "End");
    expect(end).toEqual({ sectionId: "a", index: 2 });
    const short = move(rows, end, "ArrowDown");
    expect(short).toEqual({ sectionId: "a", index: 4 });
    expect(move(rows, short, "ArrowDown")).toEqual({ sectionId: "c", index: 1 });
    const across = move(rows, short, "ArrowRight");
    expect(across).toEqual({ sectionId: "c", index: 0 });
    expect(move(rows, across, "ArrowLeft")).toEqual(short);
  });

  it("targets virtual rows outside the viewport and drops stale search positions", () => {
    const end = move(rows, { sectionId: "a", index: 2 }, "End", true);
    expect(end).toEqual({ sectionId: "c", index: 3 });
    expect(move(rows, end, "ArrowDown")).toEqual(end);
    expect(move(rows, end, "Home", true)).toEqual({ sectionId: "a", index: 0 });
    const empty = layout([section("search", 0)], 9, new Set(), new Set());
    expect(move(empty, end, "ArrowDown")).toBeNull();
    expect(rowAt(empty, end)).toBe(-1);
  });

  it("makes room for the Nitro dividers around the locked servers", () => {
    const laid = layout([section("a", 3), { ...section("b", 3), locked: true }, section("c", 3)], 3, new Set(), new Set());
    const headers = laid.filter((row) => row.count === 0);
    expect(headers.map((row) => row.footer)).toEqual(["top", "bottom", undefined]);
    expect(headers.map((row) => row.top)).toEqual([0, 32 + 48 + 41, 2 * (32 + 48) + 41 + 33]);
  });

  it("keeps the third row toggle reachable and restores every locked emoji on expand", () => {
    const server = { ...section("guild", 12), guildId: "1", locked: true };
    const folded = layout([server], 3, new Set(), new Set());
    const last = move(folded, null, "End");
    expect(last).toEqual({ sectionId: "guild", index: 8 });
    expect(folded[rowAt(folded, last)].toggle).toBe(true);
    const expanded = layout([server], 3, new Set(), new Set(["guild"]));
    const collapse = move(expanded, null, "End");
    expect(collapse).toEqual({ sectionId: "guild", index: 12 });
    expect(move(expanded, collapse, "ArrowLeft")).toEqual({ sectionId: "guild", index: 11 });
    expect(move(layout([section("guild", 12)], 3, new Set(), new Set()), null, "End")).toEqual({ sectionId: "guild", index: 11 });
  });
});

it("sorts expressions by age, use and name without touching the saved order", () => {
  const items = [{ id: "20", name: "beta" }, { id: "100", name: "Alpha" }, { id: "3", name: "gamma" }];
  const usage: Record<string, { totalUses: number; recentUses: string[] }> = {
    20: { totalUses: 2, recentUses: ["900"] }, 3: { totalUses: 9, recentUses: ["50", "100"] },
  };
  const sorted = (order: Parameters<typeof sortExpressions>[1]) =>
    sortExpressions(items, order, { id: (item) => item.id, name: (item) => item.name, usage: (item) => usage[item.id] }).map((item) => item.id);
  expect(sorted("newest")).toEqual(["100", "20", "3"]);
  expect(sorted("frequent")).toEqual(["3", "20", "100"]);
  expect(sorted("recent")).toEqual(["20", "3", "100"]);
  expect(sorted("alphabetical")).toEqual(["100", "20", "3"]);
  expect(sorted("default")).toEqual(["20", "100", "3"]);
});

describe("expression favorites", () => {
  const ready = () => emit("READY", { user: { id: "1", username: "me" }, guilds: [] });

  it("resolves aliases and every tone as one base emoji while keeping missing server IDs on disk", () => {
    const base = unicodeByFirstName("thumbsup");
    if (!base) throw new Error("Missing thumbs up");
    expect(favoriteKey(withTone(base, 4))).toBe("thumbsup");
    const keys = favoriteKeys(["+1", "thumbsup_tone2", "22", "99"]);
    expect([...keys]).toEqual(["thumbsup", "22", "99"]);
    expect(resolveEmojis(keys, new Map([[blob.id, blob]]))).toEqual([base, blob]);
  });

  it("loads before editing, serializes rapid toggles and leaves unrelated favorites intact", async ({ onTestFinished }) => {
    const previous = structuredClone(account);
    onTestFinished(() => {
      Object.assign(account, previous);
      emit("LOGOUT", null);
    });
    ready();
    toggleFavoriteEmoji(blob);
    editFavoriteGifs({ kind: "add", gif });
    toggleFavoriteEmoji(blob);
    editFavoriteGifs({ kind: "remove", url: gif.url });
    toggleFavoriteEmoji({ ...blob, id: "23" });
    await vi.waitFor(() => expect(account.favoriteEmojis.emojis).toEqual(["heart", "9876543210", "23"]));
    expect(account.favoriteGifs).toEqual({ gifs: {}, hideTooltip: true });
    expect(useUserSettingsStore.getState().frecency).toEqual(account);
  });

  it("discards queued favorites on a fresh login to the same account without waiting for the old load", async () => {
    const load = vi.mocked(DiscordService.loadFrecencySettings);
    const save = vi.mocked(DiscordService.updateFrecencySettings);
    const previous = structuredClone(account);
    let finish!: (value: typeof previous) => void;
    const pending = new Promise<typeof previous>((resolve) => { finish = resolve; });
    load.mockReturnValueOnce(pending);
    save.mockClear();
    ready();
    toggleFavoriteEmoji(blob);
    editFavoriteGifs({ kind: "add", gif });
    await Promise.resolve();
    emit("LOGOUT", null);
    ready();
    account.favoriteEmojis.emojis = ["new"];
    toggleFavoriteEmoji({ ...blob, id: "42" });
    try {
      await vi.waitFor(() => expect(account.favoriteEmojis.emojis).toEqual(["new", "42"]));
      finish(previous);
      await vi.waitFor(() => expect(useUserSettingsStore.getState().frecency).toEqual(account));
      expect(save).toHaveBeenCalledTimes(1);
      expect(account.favoriteGifs.gifs).toEqual({});
    } finally {
      finish(previous);
      Object.assign(account, previous);
      emit("LOGOUT", null);
    }
  });

  it("uses the send URL as key, prefers GIF over video and preserves category membership", () => {
    const other = "https://tenor.com/view/other";
    const previous = { gifs: { [other]: { src: "https://media.tenor.com/old.gif", width: 100, height: 100, order: 9, categoryIds: ["pets"] } }, categories: [{ id: "pets", name: "Cats", order: 1 }] };
    const saved = toggleGif(previous, gif);
    expect(saved.gifs?.[gif.url]).toEqual({ src: "https://media.tenor.com/cat.gif", format: "IMAGE", width: 240, height: 120, order: 10 });
    expect(savedGifs(saved, "").map((g) => g.url)).toEqual([gif.url, other]);
    expect(savedGifs(saved, "DANCING _ cat").map((g) => g.url)).toEqual([gif.url]);
    expect(savedGifs(saved, "cat dancing")).toEqual([]);
    expect(savedGifs(saved, "old")).toEqual([]);
    expect(toggleGif(saved, gif).gifs).toEqual(previous.gifs);
    expect(saved.categories).toEqual(previous.categories);
  });
});

it("places the next GIF under the shortest column without changing send order", () => {
  const wide = { ...gif, url: "wide" };
  const tall = { ...gif, url: "tall", width: 120, height: 240 };
  const next = { ...gif, url: "next", width: 0, height: 0 };
  const { tiles, height } = masonry([tall, wide, next], 412);
  expect(tiles.map((tile) => tile.gif.url)).toEqual(["tall", "wide", "next"]);
  expect(tiles[2].style).toEqual({ insetInlineStart: 212, top: 112, width: 200, height: 200 });
  expect(height).toBe(400);
});
