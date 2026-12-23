import { beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import * as fixture from "@/platform/mock/state";
import { emit } from "../dispatcher";
import { getMember } from "../member";
import { getCurrentUser } from "../user";
import { saveProfile } from "./account";
import { fetchUserProfile } from "./misc";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
function fixtureValue<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Missing offline profile fixture");
  return value;
}
const guild = fixtureValue(GUILDS.find((g) => g.members.some((m) => m.user_id === ME.id)));
const member = fixtureValue(guild.members.find((m) => m.user_id === ME.id));
const guildId = guild.id;
const server = `/guilds/${guildId}`;
const slots = { decorationSkuId: "101", effectSkuId: "102", nameplateSkuId: "103", frameSkuId: "104" };
const identity = { decorationSkuId: "101", nameplateSkuId: "103" };
const frame = { type: 3, sku_id: "104" }, effect = { type: 1, sku_id: "102" };
const extra = { type: 11, sku_id: "111" };
const writes = () => native.request.mock.calls.filter(([method]) => method === "PATCH");

beforeEach(() => {
  const original = { ...ME }, saved = { avatar_decoration_data: member.avatar_decoration_data, collectibles: member.collectibles,
    display_name_styles: member.display_name_styles, nick: member.nick };
  const mock = fixture.createState();
  const current = vi.spyOn(fixture, "mockState").mockReturnValue(mock);
  for (const [type, sku_id] of Object.values(slots).entries()) {
    mock.shop.purchases.set(sku_id, { sku_id, type, name: `Owned ${type}`, purchase_type: 1, purchased_at: "2025-01-01T00:00:00Z",
      items: [{ type, sku_id }], expires_at: null });
  }
  native.request.mockReset().mockImplementation(request);
  native.requestWithOptions.mockReset().mockImplementation(request);
  emit("READY", { user: ME, session_id: "account", auth_session_id_hash: "account",
    guilds: [{ id: guildId, joined_at: guild.joinedAt, members: [member] }] });
  return () => {
    current.mockRestore();
    Object.assign(ME, original);
    Object.assign(member, saved);
    emit("LOGOUT", null);
  };
});

test("account identity and profile apparel round trip without mixing the two collectibles formats", async () => {
  const shop = fixture.mockState().shop;
  shop.profileCollectibles = [extra, extra, frame];
  const changes = { ...slots, frameSkuId: undefined, bio: "Retain the frame" };
  const write = saveProfile(ME.id, undefined, changes);
  changes.effectSkuId = "999";
  await write;
  expect(writes()).toEqual([
    ["PATCH", "/users/@me/profile", null, { bio: "Retain the frame", collectibles_sku_ids: ["111", "104", "102"] }],
    ["PATCH", "/users/@me", null, { avatar_decoration_sku_id: "101", nameplate_sku_id: "103" }],
  ]);
  expect(getCurrentUser()).toMatchObject({ collectibles: { nameplate: { sku_id: "103" } }, avatar_decoration_data: { sku_id: "101" } });
  await saveProfile(ME.id, undefined, { effectSkuId: null, decorationSkuId: null });
  expect(shop.profileCollectibles).toEqual([extra, frame]);
  expect(getCurrentUser()).toMatchObject({ avatar_decoration_data: null, collectibles: { nameplate: { sku_id: "103" } } });
});

test("per-server identity uses nested nameplates, preserves the main user and can clear all inherited overrides", async () => {
  const shop = fixture.mockState().shop;
  shop.profileCollectibles = [extra, frame];
  await saveProfile(ME.id, undefined, identity);
  await saveProfile(ME.id, guildId, { ...slots, name: "Server", displayNameStyles: { font_id: 3, effect_id: 1, colors: [] } });
  expect(writes().slice(-2)).toEqual([
    ["PATCH", `${server}/profile/@me`, null, { collectibles_sku_ids: ["102", "104"] }],
    ["PATCH", `${server}/members/@me`, null, { nick: "Server", avatar_decoration_sku_id: "101", collectibles: { nameplate: { sku_id: "103" } },
      display_name_font_id: 3, display_name_effect_id: 1, display_name_colors: [] }],
  ]);
  await saveProfile(ME.id, guildId, { frameSkuId: null });
  expect(shop.guildCollectibles.get(guildId)).toEqual([effect]);
  expect(getMember(guildId, ME.id)).toMatchObject({ avatar_decoration_data: { sku_id: "101" }, collectibles: { nameplate: { sku_id: "103" } } });
  native.request.mockClear();
  await saveProfile(ME.id, guildId, { decorationSkuId: null, nameplateSkuId: null, effectSkuId: null });
  expect(writes()).toEqual([
    ["PATCH", `${server}/profile/@me`, null, { collectibles_sku_ids: [] }],
    ["PATCH", `${server}/members/@me`, null, { avatar_decoration_sku_id: null, collectibles: { nameplate: null } }],
  ]);
  expect(native.request.mock.calls.some(([, path]) => path.endsWith("collectibles-purchases"))).toBe(false);
  expect(await fetchUserProfile(ME.id, { guildId })).toMatchObject({ user_profile: { collectibles: [extra, frame] },
    guild_member_profile: { collectibles: [] }, user: { collectibles: { nameplate: { sku_id: "103" } } } });
  expect(getMember(guildId, ME.id)?.collectibles?.nameplate ?? null).toBeNull();
  expect(getMember(guildId, ME.id)?.avatar_decoration_data).toBeNull();
});

test("expired, removed, wrong-slot and unavailable Nitro grants prevent the entire write", async () => {
  const purchases = fixture.mockState().shop.purchases;
  fixtureValue(purchases.get("101")).expires_at = "2000-01-01T00:00:00Z";
  fixtureValue(purchases.get("103")).purchase_type = 7;
  emit("USER_UPDATE", { id: ME.id, perks: { active_perks_bitmask: ["0"] } });
  for (const value of [{ decorationSkuId: "101" }, { frameSkuId: "999" }, { nameplateSkuId: "103" }, { frameSkuId: "102" }]) {
    await expect(saveProfile(ME.id, undefined, { ...value, bio: "unsent" })).rejects.toThrow();
  }
  expect(writes()).toEqual([]);
});

test.each(["login", "leave", "edit", "invalidate"])("a competing %s after the inventory read cancels the scoped request", async (reason) => {
  const saving = saveProfile(ME.id, guildId, slots);
  if (reason === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  if (reason === "leave") emit("GUILD_MEMBER_REMOVE", { guild_id: guildId, user: ME });
  if (reason === "edit") emit("GUILD_MEMBER_UPDATE", { user_id: ME.id, guild_id: guildId, collectibles: { nameplate: { sku_id: "222" } } });
  if (reason === "invalidate") emit("USER_PROFILE_UPDATE", { user: ME });
  await expect(saving).rejects.toThrow();
  expect(writes()).toEqual([]);
});

test("a partial response or malformed prior selection cannot authorize the next write", async () => {
  for (const guild_member_profile of [{ guild_id: "999", collectibles: [] }, { guild_id: guildId, collectibles: [{}] },
    { guild_id: guildId, profile_frame: { id: "unknown" } }]) {
    native.request.mockResolvedValueOnce({ status: 200, body: { user: ME, guild_member_profile } });
    await expect(saveProfile(ME.id, guildId, { effectSkuId: null })).rejects.toThrow();
  }
  expect(writes()).toEqual([]);
  native.request.mockImplementation((method, path, query, body) => method === "PATCH" ? { status: 200,
    body: { guild_id: guildId, collectibles: [{ ...effect, type: 3 }, frame] } } : request(method, path, query, body));
  await expect(saveProfile(ME.id, guildId, slots)).rejects.toThrow();
  expect(writes().map(([, path]) => path)).toEqual([`${server}/profile/@me`]);
});

test("a rejected identity update preserves the confirmed profile change and does not replay a different nameplate", async () => {
  const before = getCurrentUser()?.collectibles;
  native.request.mockImplementation((method, path, query, body) => path === "/users/@me" ? { status: 200,
    body: { id: ME.id, collectibles: { nameplate: { sku_id: "999" } } } } : request(method, path, query, body));
  await expect(saveProfile(ME.id, undefined, { nameplateSkuId: "103", effectSkuId: "102" })).rejects.toThrow();
  expect(fixture.mockState().shop.profileCollectibles).toEqual([effect]);
  expect(getCurrentUser()?.collectibles).toEqual(before);
  await expect(saveProfile(ME.id, undefined, { decorationSkuId: null })).rejects.toThrow();
});

test("guild fixture rejects foreign, malformed and user-shaped member updates atomically", () => {
  const target = `${server}/members/@me`;
  const other = fixtureValue(guild.members.find((m) => m.user_id !== ME.id));
  const before = member.nick;
  expect(request("PATCH", `${server}/members/${other.user_id}`, null, { avatar_decoration_sku_id: "101" }).status).toBe(403);
  for (const fields of [{ nameplate_sku_id: "103" }, { collectibles: { nameplate: { sku_id: "103", type: 2 } } }, { collectibles: [] },
    { collectibles: { nameplate: { sku_id: "101" } } }, { avatar_decoration_sku_id: "999" }]) {
    expect(request("PATCH", target, null, { ...fields, nick: "unsent" }).status).toBeGreaterThanOrEqual(400);
  }
  expect(member.nick).toBe(before);
});
