import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { Guild, Sticker } from "@/discord/types";
import { mockTransport, request } from "@/platform/mock";
import { E } from "@/platform/mock/fixtures/emoji";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import { media } from "@/platform/mock/media";
import { stickerURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getStickers } from "../guild";
import { createGuild } from "./guilds";
import { createGuildSticker, deleteGuildSticker, editGuildSticker, fetchGuildStickers, getGuildStickerAccess } from "./guildStickers";

vi.mock("@/platform/native", () => ({
  DiscordService: {
    request: (...args: Parameters<typeof request>) => request(...args),
    uploadSticker: (...args: unknown[]) => mockTransport.call("DiscordService", "UploadSticker", args),
  },
  proxied: (url: string) => media(new URL(url)),
}));

let guild: Guild;
let id: string;
const file = { name: "green.gif", contentType: "image/gif", data: "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" };
const input = { file, tags: E.check, name: "Green", description: "A green check mark" };
const edits = { name: "Complete", description: "", tags: "123456789012345678" };
const existing: Sticker = { id: "301", name: "Fish", tags: E.wave, description: null, user: U.kai, type: 2, format_type: 1 };

beforeEach(async () => {
  emit("READY", { user: ME, guilds: [] });
  guild = await createGuild("Greenhouse");
  id = guild.id;
});

afterEach(() => {
  request("DELETE", `/guilds/${id}`, null, null);
  emit("GUILD_DELETE", { id });
});

function grant(permissions: bigint) {
  const everyone = { ...guild.roles[0], permissions: String(permissions) };
  emit("GUILD_UPDATE", { id, owner_id: U.kai.id, roles: [everyone] });
}

test("creators can edit and remove their sticker after a gateway update omits the uploader", async () => {
  grant(Permissions.CREATE_GUILD_EXPRESSIONS);
  await createGuildSticker(id, input);
  const [created] = getStickers(id);
  expect(created).toMatchObject({ name: "Green", format_type: 4, user: { id: ME.id } });
  const src = `data:image/gif;base64,${file.data}`;
  expect(stickerURL(created)).toBe(src);
  emit("GUILD_STICKERS_UPDATE", { guild_id: id, stickers: [{ ...created, user: undefined, user_id: undefined }] });
  await editGuildSticker(id, created.id, edits);
  await fetchGuildStickers(id);
  expect(getStickers(id)).toMatchObject([{ ...edits, description: null, format_type: 4, id: created.id }]);
  await deleteGuildSticker(id, created.id);
  await fetchGuildStickers(id);
  expect(getStickers(id)).toEqual([]);
  expect(stickerURL(created)).not.toBe(src);
});

test("manage and create grants are independent and actions recheck revoked permissions", async () => {
  const fixture = GUILDS.find((g) => g.id === id);
  assert(fixture);
  fixture.stickers.push(existing, { ...existing, id: "302", user: undefined }, { ...existing, id: "303", user: undefined, user_id: ME.id });
  await fetchGuildStickers(id);
  grant(Permissions.CREATE_GUILD_EXPRESSIONS);
  for (const other of ["301", "302"]) {
    await expect(deleteGuildSticker(id, other)).rejects.toThrow(/permission/i);
    await expect(editGuildSticker(id, other, edits)).rejects.toThrow(/permission/i);
  }
  await editGuildSticker(id, "303", edits);
  grant(Permissions.MANAGE_GUILD_EXPRESSIONS);
  await expect(createGuildSticker(id, input)).rejects.toThrow(/permission/i);
  await deleteGuildSticker(id, "301");
  grant(Permissions.MANAGE_GUILD);
  await expect(deleteGuildSticker(id, "303")).rejects.toThrow(/permission/i);
  expect(fixture.stickers.map((s) => s.name)).toEqual(["Fish", "Complete"]);
  emit("GUILD_DELETE", { id, unavailable: true });
  await expect(fetchGuildStickers(id)).rejects.toThrow(/permission/i);
});

test("tier changes and extra slots update the upload limit without losing existing stickers", async () => {
  const stickers = Array.from({ length: 5 }, (_, i) => ({ ...existing, id: String(500 + i) }));
  emit("GUILD_STICKERS_UPDATE", { guild_id: id, stickers });
  await expect(createGuildSticker(id, input)).rejects.toThrow(/permission/i);
  for (const [premium_tier, capacity] of [[1, 15], [2, 30], [3, 60]]) {
    emit("GUILD_UPDATE", { id, premium_tier });
    expect(getGuildStickerAccess(id)).toMatchObject({ capacity, canUpload: true });
  }
  emit("GUILD_UPDATE", { id, premium_tier: 0, features: ["MORE_STICKERS", "PARTNERED"] });
  expect(getGuildStickerAccess(id)).toMatchObject({ capacity: 120, canUpload: true, allowLottie: true });
  expect(getStickers(id)).toEqual(stickers);
});

test("an older list or edit response cannot overwrite a concurrent gateway edit", async () => {
  await createGuildSticker(id, input);
  const [created] = getStickers(id);
  const list = fetchGuildStickers(id);
  const edit = editGuildSticker(id, created.id, edits);
  const live = [{ ...created, name: "Current" }, existing];
  emit("GUILD_STICKERS_UPDATE", { guild_id: id, stickers: live });
  await Promise.all([list, edit]);
  expect(getStickers(id)).toEqual(live);
  await expect(deleteGuildSticker(id, existing.id)).rejects.toThrow(/unknown sticker/i);
  expect(getStickers(id)).toEqual(live);
});

test("a response for the old login cannot add artwork to a new session", async () => {
  const pending = createGuildSticker(id, input);
  emit("LOGOUT", null);
  emit("READY", { user: ME, guilds: [guild] });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(getStickers(id)).toEqual([]);
});

test("invalid metadata, restricted animations and rejected uploads leave the picker unchanged", async () => {
  for (const fields of [{ name: "x" }, { name: "x".repeat(31) }, { tags: "" }, { description: "x" }, { description: "x".repeat(101) }]) {
    await expect(createGuildSticker(id, { ...input, ...fields })).rejects.toThrow(/invalid sticker/i);
  }
  await expect(createGuildSticker(id, { ...input, file: { ...file, contentType: "application/json" } })).rejects.toThrow(/unsupported file/i);
  await expect(createGuildSticker(id, { ...input, file: { ...file, data: "!" } })).rejects.toThrow(/invalid sticker/i);
  expect(getStickers(id)).toEqual([]);
});
