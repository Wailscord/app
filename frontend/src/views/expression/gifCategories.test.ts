import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { settingsProto } from "@/discord/proto";
import * as registry from "@/extensions/registry";
import { t } from "@/i18n";
import { emit } from "@/stores/dispatcher";
import { useUserSettingsStore } from "@/stores/userSettings";
import { murmurhash3 } from "@/utils/murmurhash";
import { gifCategoryExperiment, sortedGifCategories } from "./gifCategories";
import { favoriteGifKey, masonry, savedGifs, type GifFavorites } from "./gifs";
import { editFavoriteGifs } from "./pickerSettings";

const service = vi.hoisted(() => ({ loadFrecencySettings: vi.fn(), updateFrecencySettings: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const load = service.loadFrecencySettings;
const save = service.updateFrecencySettings;
const ready = (bucket = 1) => emit("READY", {
  user: { id: "1", username: "local" }, guilds: [], session_id: "local",
  apex_experiments: { assignments: { 1: { 1: { assignments: [[murmurhash3(gifCategoryExperiment), bucket, 0]] } } } },
});
const url = "https://tenor.com/view/red-cat";
const preview = { src: "https://media.tenor.com/red.gif", width: 240, height: 100 };
const gif = { url, ...preview };
const cats = { id: "a", name: "Cats", order: 4 };
const pets = { id: "b", name: "Pets", order: 2 };
const current = () => useUserSettingsStore.getState().frecency.favoriteGifs as GifFavorites;

beforeEach(() => {
  ready();
  load.mockResolvedValue({});
  save.mockResolvedValue(undefined);
});
afterEach(() => { emit("LOGOUT", null); vi.restoreAllMocks(); vi.resetAllMocks(); });

test("only Discord attachment URLs lose their expiring parameters", () => {
  const query = "?ex=1&is=2&hm=3&size=100#preview";
  for (const host of ["cdn.discordapp.com", "media.discordapp.net", "cdn-eu.discordapp.com", "us.media.discordapp.net"]) {
    for (const path of ["attachments", "ephemeral-attachments"]) {
      const base = `https://${host}/${path}/1/2/file.gif`;
      expect(favoriteGifKey(base + query)).toBe(`${base}?size=100#preview`);
    }
  }
  for (const base of ["https://cdn.discordapp.com.fake.org/attachments/x", "https://example.com/attachments/x",
    "https://media.discordapp.net/external/x", "https://cdn.discordapp.com/icons/x", "https://media.discordapp.net/attachments-old/x"]) {
    expect(favoriteGifKey(base + query)).toBe(base + query);
  }
});

test("local search preserves ties, rejects unsafe tiles and keeps eight columns on wide screens", () => {
  const other = "https://tenor.com/view/red_cat_2";
  const signed = "https://cdn.discordapp.com/attachments/1/2/red-cat.gif?ex=3&hm=4";
  const fav: GifFavorites = { gifs: {
    [url]: { ...preview, order: 3 }, [other]: { ...preview, order: 3 }, [signed]: { ...preview, order: 8, categoryIds: [cats.id] },
    [`${url}-4`]: { ...preview, width: 0 }, [`${url}-5`]: { ...preview, height: -1 },
    [`${url}-6`]: { ...preview, src: "https://untrusted.example/a.gif" }, [`${url} @everyone`]: preview,
  } };
  expect(savedGifs(fav, "red CAT").map((item) => item.url)).toEqual([signed, url, other]);
  const { tiles } = masonry(Array.from({ length: 9 }, () => gif), 2000);
  expect(tiles.slice(0, 8).every((tile) => tile.style.top === 0)).toBe(true);
  expect(tiles[8].style.top).toBeGreaterThan(0);
});

test("queued add and remove intents cannot invert one another or discard existing memberships", async () => {
  const original = { ...preview, order: 9, categoryIds: ["missing"], future: true };
  load.mockResolvedValue({ favoriteGifs: { gifs: { [url]: original }, categories: [cats, pets], extra: 3 } });
  editFavoriteGifs({ kind: "add", gif });
  editFavoriteGifs({ kind: "add", gif, categoryId: cats.id });
  editFavoriteGifs({ kind: "membership", id: cats.id, url, checked: true });
  editFavoriteGifs({ kind: "membership", id: pets.id, url, checked: true });
  editFavoriteGifs({ kind: "membership", id: cats.id, url, checked: false });
  editFavoriteGifs({ kind: "membership", id: cats.id, url, checked: false });
  editFavoriteGifs({ kind: "remove", url });
  editFavoriteGifs({ kind: "remove", url });
  editFavoriteGifs({ kind: "add", gif, categoryId: "deleted" });
  editFavoriteGifs({ kind: "add", gif, categoryId: cats.id });
  await vi.waitFor(() => expect(current().gifs?.[url]?.order).toBe(1));
  expect(save).toHaveBeenCalledTimes(5);
  expect(save.mock.calls[2][1].favoriteGifs).toEqual({
    gifs: { [url]: { ...original, categoryIds: ["missing", pets.id] } }, categories: [cats, pets], extra: 3,
  });
  expect(current().gifs?.[url]?.categoryIds).toEqual([cats.id]);
  expect(original.categoryIds).toEqual(["missing"]);
});

test("creating a category and favoriting its first animation is atomic and keeps the signed preview", async () => {
  const base = "https://media.discordapp.net/attachments/1/2/fish.gif";
  const signed = `${base}?ex=1&is=2&hm=3`;
  load.mockResolvedValue({ favoriteGifs: { categories: [cats, pets] } });
  editFavoriteGifs({ kind: "create", name: "Fish", gif: { ...gif, url: signed, src: signed } });
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const category = current().categories?.at(-1);
  if (!category) throw new Error("Missing first GIF category");
  expect(category).toEqual({ id: expect.any(String), name: "Fish", order: 5 });
  expect(current().gifs).toEqual({ [base]: { ...preview, src: `${signed}&format=webp&animated=true`, categoryIds: [category.id], format: "IMAGE", order: 1 } });
  editFavoriteGifs({ kind: "create", name: "Also fish", url: signed });
  editFavoriteGifs({ kind: "create", name: "Empty" });
  editFavoriteGifs({ kind: "remove", url: `${base}?ex=4` });
  await vi.waitFor(() => expect(current().gifs).toEqual({}));
  expect(save.mock.calls[1][1].favoriteGifs.gifs[base].categoryIds).toEqual([category.id, current().categories?.[3].id]);
  expect(current().categories?.at(-1)?.name).toBe("Empty");
});

test("renames and reordering preserve unknown fields, deletion only removes the target membership", async () => {
  const other = `${url}-2`;
  const gifs = { [url]: { ...preview, categoryIds: [cats.id, pets.id, cats.id, "missing"] }, [other]: { ...preview, categoryIds: [cats.id] } };
  const categories = [cats, { ...pets, extra: 3 }];
  load.mockResolvedValue({ favoriteGifs: { categories, gifs, hideTooltip: true } });
  expect(sortedGifCategories({ categories }).map((entry) => entry.id)).toEqual([pets.id, cats.id]);
  editFavoriteGifs({ kind: "order", ids: [cats.id, pets.id] });
  editFavoriteGifs({ kind: "rename", id: pets.id, name: "x".repeat(101) });
  editFavoriteGifs({ kind: "delete", id: cats.id });
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(3));
  expect(current()).toEqual({ categories: [{ ...pets, extra: 3, name: "x".repeat(100), order: 1 }], hideTooltip: true,
    gifs: { [url]: { ...preview, categoryIds: [pets.id, "missing"] }, [other]: { ...preview, categoryIds: [] } } });
  expect(categories[0]).toEqual(cats);
  expect(gifs[other].categoryIds).toEqual([cats.id]);
});

test.each([0, 2])("bucket %i permits plain favorites but no category writes", async (bucket) => {
  ready(bucket);
  load.mockResolvedValue({ favoriteGifs: { categories: [cats] } });
  editFavoriteGifs({ kind: "delete", id: cats.id });
  editFavoriteGifs({ kind: "create", name: "Disabled", gif });
  editFavoriteGifs({ kind: "add", gif, categoryId: cats.id });
  editFavoriteGifs({ kind: "add", gif });
  await vi.waitFor(() => expect(current()?.gifs?.[url]).toMatchObject(preview));
  expect(save).toHaveBeenCalledTimes(1);
  expect(current().categories).toEqual([cats]);
  expect(current().gifs?.[url]?.categoryIds ?? []).toEqual([]);
});

test("invalid additions and category limits never leave half a transaction behind", async () => {
  const ids = Array.from({ length: 100 }, (_, i) => `old-${i}`);
  const categories = ids.slice(1).map((id, order) => ({ id, order, name: id }));
  load.mockResolvedValue({ favoriteGifs: { categories, gifs: { [url]: { ...preview, categoryIds: ids } } } });
  editFavoriteGifs({ kind: "create", name: "Overfull", url });
  editFavoriteGifs({ kind: "create", name: "Invalid", gif: { ...gif, url: "javascript:alert(1)" } });
  editFavoriteGifs({ kind: "create", name: "Invalid", gif: { ...gif, url: `${url}-2`, src: "https://evil.example/x.gif" } });
  editFavoriteGifs({ kind: "create", name: "Allowed".repeat(15) });
  editFavoriteGifs({ kind: "create", name: "Overflow", gif: { ...gif, url: `${url}-3` } });
  editFavoriteGifs({ kind: "remove", url });
  await vi.waitFor(() => expect(current()?.gifs).toEqual({}));
  expect(save).toHaveBeenCalledTimes(2);
  expect(current().categories?.at(-1)?.name).toBe("Allowed".repeat(15).slice(0, 100));
});

test("the protobuf byte cap accepts exactly 762880 bytes and rejects a larger combined edit", async () => {
  const toast = vi.spyOn(registry, "showToast").mockImplementation(() => {});
  const key = `${url}-old`;
  const old = { ...preview, src: "a".repeat(17000), categoryIds: ["missing"] };
  const initial = { hideTooltip: true, categories: [{ ...cats, name: "Café" }], gifs: { [key]: old } };
  const encoded = settingsProto({ favoriteGifs: { ...initial, gifs: { [key]: old, [url]: { ...preview, order: 1, format: "IMAGE" } } } }, 2);
  const bytes = atob(encoded).length - 4;
  old.src += "a".repeat(762880 - bytes);
  load.mockResolvedValue({ favoriteGifs: initial });
  editFavoriteGifs({ kind: "add", gif });
  editFavoriteGifs({ kind: "create", name: "Too big", gif: { ...gif, url: `${url}-2` } });
  await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(t("YSDH9n"), { kind: "error" }));
  expect(save).toHaveBeenCalledTimes(1);
  expect(current().gifs?.[url]).toMatchObject(preview);
  expect(current().categories).toEqual(initial.categories);
});

test("a gateway snapshot arriving during lazy load is the base of queued edits", async () => {
  load.mockImplementationOnce(async () => {
    emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 2 }, decoded: { favoriteGifs: { categories: [cats, pets] } } });
    return { favoriteGifs: { categories: [cats] } };
  });
  editFavoriteGifs({ kind: "add", gif, categoryId: pets.id });
  await vi.waitFor(() => expect(current()?.gifs?.[url]?.categoryIds).toEqual([pets.id]));
  expect(current().categories).toEqual([cats, pets]);
});

test("failed writes restore omitted fields, but never revert or notify over newer gateway state", async () => {
  const toast = vi.spyOn(registry, "showToast").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  load.mockResolvedValue({ favoriteGifs: { hideTooltip: true } });
  save.mockRejectedValueOnce(new Error("offline"));
  editFavoriteGifs({ kind: "create", name: "Uncommitted", gif });
  await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
  expect(current()).toEqual({ hideTooltip: true });
  save.mockImplementationOnce(async () => {
    await Promise.resolve();
    emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 2 }, decoded: { favoriteGifs: { categories: [cats] } } });
    throw new Error("outdated");
  });
  editFavoriteGifs({ kind: "add", gif });
  editFavoriteGifs({ kind: "rename", id: cats.id, name: "Newest" });
  await vi.waitFor(() => expect(current().categories?.[0]?.name).toBe("Newest"));
  expect(current().gifs).toBeUndefined();
  expect(toast).toHaveBeenCalledTimes(1);
});
