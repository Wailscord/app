import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { Emoji, Guild } from "@/discord/types";
import { request } from "@/platform/mock";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import { media } from "@/platform/mock/media";
import { emojiURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getEmojis } from "../guild";
import { createGuildEmoji, deleteGuildEmoji, fetchGuildEmojis, renameGuildEmoji } from "./guildEmoji";
import { createGuild } from "./guilds";

vi.mock("@/platform/native", () => ({
  DiscordService: { request: (...args: Parameters<typeof request>) => request(...args) },
  proxied: (url: string) => media(new URL(url)),
}));

const image = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
let guild: Guild;
let id: string;

beforeEach(async () => {
  emit("READY", { user: ME, guilds: [] });
  guild = await createGuild("Garden");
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

test("creators can upload, rename and delete their own emoji, including after a refresh", async () => {
  grant(Permissions.CREATE_GUILD_EXPRESSIONS);
  await createGuildEmoji(id, "new_art", image);
  const created = getEmojis(id)[0];
  expect(created).toMatchObject({ name: "new_art", animated: true, user: { id: ME.id } });
  assert(created.id);
  expect(emojiURL(created.id, true)).toBe(image);
  await renameGuildEmoji(id, created.id, "new_art_2");
  await fetchGuildEmojis(id);
  expect(getEmojis(id)).toEqual([{ ...created, name: "new_art_2" }]);
  await deleteGuildEmoji(id, created.id);
  await fetchGuildEmojis(id);
  expect(getEmojis(id)).toEqual([]);
  expect(emojiURL(created.id, true)).not.toBe(image);
});

test("rename never sends stale role restrictions or loses concurrent gateway changes", async () => {
  const fixture = GUILDS.find((g) => g.id === id);
  assert(fixture);
  const original: Emoji = { id: "301", name: "seed", roles: [], user: U.kai };
  fixture.emojis.push(original);
  await fetchGuildEmojis(id);
  grant(Permissions.MANAGE_GUILD_EXPRESSIONS);
  await expect(createGuildEmoji(id, "no_create", image)).rejects.toThrow(/permission/i);
  fixture.emojis[0] = { ...original, roles: [id] };
  const pending = renameGuildEmoji(id, "301", "sprout");
  const other = { id: "302", name: "fern" };
  emit("GUILD_EMOJIS_UPDATE", { guild_id: id, emojis: [{ ...original, roles: [id], available: false }, other] });
  await pending;
  expect(getEmojis(id)).toEqual([{ ...original, roles: [id], available: false, name: "sprout" }, other]);
  expect(fixture.emojis[0]).toMatchObject({ name: "sprout", roles: [id] });
});

test("losing Manage Expressions blocks other and unknown uploaders, even while Create is still granted", async () => {
  const fixture = GUILDS.find((g) => g.id === id);
  assert(fixture);
  fixture.emojis.push({ id: "300", name: "old", user: U.otto }, { id: "301", name: "unknown" });
  await fetchGuildEmojis(id);
  grant(Permissions.CREATE_GUILD_EXPRESSIONS);
  for (const target of ["300", "301"]) {
    await expect(renameGuildEmoji(id, target, "changed")).rejects.toThrow(/permission/i);
    await expect(deleteGuildEmoji(id, target)).rejects.toThrow(/permission/i);
  }
  expect(fixture.emojis.map((e) => e.name)).toEqual(["old", "unknown"]);
});

test("owners cannot change integration emoji, missing targets or unavailable guilds", async () => {
  const managed = { id: "303", name: "integration", managed: true };
  emit("GUILD_EMOJIS_UPDATE", { guild_id: id, emojis: [managed] });
  for (const target of [managed.id, "404"]) {
    await expect(renameGuildEmoji(id, target, "renamed")).rejects.toThrow(/permission/i);
    await expect(deleteGuildEmoji(id, target)).rejects.toThrow(/permission/i);
  }
  emit("GUILD_DELETE", { id, unavailable: true });
  await expect(createGuildEmoji(id, "unavailable", image)).rejects.toThrow(/permission/i);
  await expect(fetchGuildEmojis(id)).rejects.toThrow(/permission/i);
});

test("revoked permissions also block an uploader after choosing a file or opening confirmation", async () => {
  await createGuildEmoji(id, "green", image);
  const green = getEmojis(id)[0];
  grant(Permissions.MANAGE_GUILD);
  await expect(createGuildEmoji(id, "denied", image)).rejects.toThrow(/permission/i);
  assert(green.id);
  await expect(renameGuildEmoji(id, green.id, "denied")).rejects.toThrow(/permission/i);
  await expect(deleteGuildEmoji(id, green.id)).rejects.toThrow(/permission/i);
  expect(getEmojis(id)).toEqual([green]);
});

test("a stale list cannot revive deleted emoji and a rejected edit leaves the current list intact", async () => {
  await createGuildEmoji(id, "sprout", image);
  const pending = fetchGuildEmojis(id);
  const live = [{ id: "888", name: "live" }];
  emit("GUILD_EMOJIS_UPDATE", { guild_id: id, emojis: live });
  await pending;
  expect(getEmojis(id)).toEqual(live);
  await expect(renameGuildEmoji(id, "888", "stale")).rejects.toThrow(/unknown emoji/i);
  await expect(deleteGuildEmoji(id, "888")).rejects.toThrow(/unknown emoji/i);
  expect(getEmojis(id)).toEqual(live);
});

test("rejects invalid names, unsupported formats and image data over 256 KB before publishing", async () => {
  for (const name of ["a", "a b", "a:b", "x".repeat(33)]) await expect(createGuildEmoji(id, name, image)).rejects.toThrow(/length|naming/i);
  await expect(createGuildEmoji(id, "png", "data:image/svg+xml;base64,YQ==")).rejects.toThrow(/type/i);
  await expect(createGuildEmoji(id, "too_big", "data:image/png;base64," + "a".repeat(349528))).rejects.toThrow(/256 KB/);
  expect(getEmojis(id)).toEqual([]);
});
