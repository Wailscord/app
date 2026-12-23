import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { highestIconRole } from "@/discord/roleIcons";
import type { Guild, Role } from "@/discord/types";
import { solidColor, styleDefaults } from "@/discord/roleColors";
import { request } from "@/platform/mock";
import { G, GUILDS } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { media } from "@/platform/mock/media";
import { base64, unbase64 } from "@/utils/mediaBytes";
import { roleIconSource } from "@/utils/roleIcon";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getGuild, getRole, getSortedRoles } from "../guild";
import "../index";
import { deleteRole, disabledGrants, getRoleRisks, removeRiskyPermissions, saveRole, saveRoleOrder } from "./roles";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));
vi.mock("@/platform/native", () => ({
  DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

const guildId = "10";
const path = `/guilds/${guildId}/roles`;
function role(id: string, position: number, permissions = 0n): Role {
  return { id, position, permissions: String(permissions), name: `Role ${id}`, color: 0, hoist: false, managed: false, mentionable: false };
}

function moveRole(id: string, roleId: string, by: -1 | 1) {
  const order = getSortedRoles(id).map((role) => role.id).filter((item) => item !== id);
  const from = order.indexOf(roleId);
  if (from < 0) return saveRoleOrder(id, [...order, roleId]);
  order.splice(from + by, 0, ...order.splice(from, 1));
  return saveRoleOrder(id, order);
}

function ready(grants = Permissions.MANAGE_ROLES, owner = false, official = false) {
  const hash = murmurhash3("2026-03_guild_official_messages");
  emit("READY", { user: ME, session_id: "roles", auth_session_id_hash: "account",
    apex_experiments: official ? { assignments: { 1: { [ME.id]: { assignments: [[hash, 1, 1]] } } } } : undefined,
    guilds: [{
    id: guildId, name: "Garden", owner_id: owner ? ME.id : "90", channels: [],
    roles: [role(guildId, 0), role("11", 1), role("12", 2), { ...role("13", 3), managed: true },
      role("14", 4, grants), role("15", 5), role("16", 4)],
    members: [{ user_id: ME.id, roles: ["14"] }],
  }], private_channels: [] });
}

beforeEach(() => {
  service.request.mockReset().mockImplementation(request);
  service.requestWithOptions.mockReset();
  prompt.mockReset();
  ready();
});
afterEach(() => { emit("LOGOUT", {}); });

test("Manage Server alone is read-only and lost access is checked on submit", async () => {
  ready(Permissions.MANAGE_GUILD);
  await expect(saveRole(guildId, null, { name: "New" })).rejects.toThrow();
  await expect(saveRole(guildId, "11", { hoist: true })).rejects.toThrow();
  await expect(moveRole(guildId, "11", -1)).rejects.toThrow();
  await expect(deleteRole(guildId, "11")).rejects.toThrow();
  ready();
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, roles: [] });
  await expect(saveRole(guildId, "11", { name: "No longer allowed" })).rejects.toThrow();
  ready(Permissions.ADMINISTRATOR, true);
  emit("GUILD_UPDATE", { id: guildId, mfa_level: 1 });
  emit("USER_UPDATE", { ...ME, mfa_enabled: false });
  await expect(deleteRole(guildId, "11")).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("even an administrator cannot rename, reorder or delete peers, higher roles or everyone", async () => {
  ready(Permissions.ADMINISTRATOR);
  for (const id of [guildId, "14", "15", "16", "404"]) {
    await expect(saveRole(guildId, id, { name: "Edit" })).rejects.toThrow();
    await expect(deleteRole(guildId, id)).rejects.toThrow();
    await expect(moveRole(guildId, id, 1)).rejects.toThrow();
  }
  emit("GUILD_ROLE_DELETE", { guild_id: guildId, role_id: "13" });
  await expect(moveRole(guildId, "12", -1)).rejects.toThrow();
  ready(Permissions.ADMINISTRATOR, true);
  await expect(deleteRole(guildId, guildId)).rejects.toThrow();
  await expect(deleteRole(guildId, "13")).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("an app's role can be renamed and moved, but not deleted", async () => {
  emit("GUILD_ROLE_DELETE", { guild_id: guildId, role_id: "16" });
  service.request.mockImplementationOnce((_method, _path, _query, patch) => ({ status: 200, body: { ...role("13", 3), managed: true, ...patch } }));
  await saveRole(guildId, "13", { name: "Bot" });
  expect(getRole(guildId, "13")?.name).toBe("Bot");
  service.request.mockResolvedValueOnce({ status: 200, body: [role("12", 3), role("13", 2)] });
  await moveRole(guildId, "13", 1);
  expect(service.request).toHaveBeenLastCalledWith("PATCH", path, null, [{ id: "12", position: 3 }, { id: "13", position: 2 }]);
  await expect(deleteRole(guildId, "13")).rejects.toThrow();
});

test("the default role accepts only permission changes, and only while the target and grant remain valid", async () => {
  ready(Permissions.ADMINISTRATOR, true);
  const permissions = { SEND_MESSAGES: true };
  for (const draft of [{ name: "renamed" }, { colors: solidColor(22) }, { hoist: true }, { mentionable: true }]) {
    await expect(saveRole(guildId, guildId, { ...draft, permissions })).rejects.toThrow(/permission/i);
  }
  await expect(moveRole(guildId, guildId, -1)).rejects.toThrow();
  for (const invalid of [{ ...role(guildId, 0), managed: true }, role(guildId, 1)]) {
    emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: invalid });
    await expect(saveRole(guildId, guildId, { permissions })).rejects.toThrow();
  }
  emit("GUILD_ROLE_DELETE", { guild_id: guildId, role_id: guildId });
  await expect(saveRole(guildId, guildId, { permissions })).rejects.toThrow();
  ready(Permissions.MANAGE_ROLES | Permissions.SEND_MESSAGES);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, roles: [] });
  await expect(saveRole(guildId, guildId, { permissions })).rejects.toThrow();
  ready(Permissions.ADMINISTRATOR, true);
  emit("GUILD_UPDATE", { id: guildId, geo_restricted: true });
  await expect(saveRole(guildId, guildId, { permissions })).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("default edits reject malformed replies and never treat a create reply as the default role", async () => {
  ready(Permissions.ADMINISTRATOR, true);
  const before = getRole(guildId, guildId);
  const permissions = { ADD_REACTIONS: true };
  for (const invalid of [role(guildId, 1), role("11", 0), { ...role(guildId, 0), managed: true }]) {
    service.request.mockResolvedValueOnce({ status: 200, body: invalid });
    await expect(saveRole(guildId, guildId, { permissions })).rejects.toThrow();
  }
  service.request.mockResolvedValueOnce({ status: 200, body: role(guildId, 0) });
  await expect(saveRole(guildId, null, { name: "New" })).rejects.toThrow();
  expect(getRole(guildId, guildId)).toBe(before);
});

test("removing a grant needs independent access, including for a lower assigned role and Administrator", async () => {
  const send = Permissions.SEND_MESSAGES;
  const revoke = { permissions: { SEND_MESSAGES: false } };
  const set = (r: Role) => emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: r });
  set(role(guildId, 0, send));
  await expect(saveRole(guildId, guildId, revoke)).rejects.toThrow(/permission/i);
  set(role(guildId, 0, Permissions.ADMINISTRATOR));
  await expect(saveRole(guildId, guildId, { permissions: { ADMINISTRATOR: false } })).rejects.toThrow(/permission/i);
  set(role(guildId, 0));
  set(role("11", 1, send));
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, roles: ["14", "11"] });
  await expect(saveRole(guildId, "11", revoke)).rejects.toThrow(/permission/i);
  expect(service.request).not.toHaveBeenCalled();
  set(role(guildId, 0, send | Permissions.REQUEST_TO_SPEAK));
  service.request.mockResolvedValueOnce({ status: 200, body: role(guildId, 0, Permissions.REQUEST_TO_SPEAK) });
  await saveRole(guildId, guildId, revoke);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", `${path}/${guildId}`, null, { permissions: String(Permissions.REQUEST_TO_SPEAK) });
  await expect(saveRole(guildId, "11", revoke)).rejects.toThrow(/permission/i);
});

test("Safety Setup removes only the reviewed grants, with fresh independent authority", async () => {
  ready(Permissions.ADMINISTRATOR);
  const enabled = Permissions.MENTION_EVERYONE | Permissions.CREATE_EVENTS | Permissions.MANAGE_MESSAGES;
  const retained = Permissions.VIEW_CHANNEL | Permissions.MANAGE_OFFICIAL_MESSAGES | (1n << 61n);
  const set = (bits: bigint) => emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: role(guildId, 0, bits) });
  set(enabled | retained);
  expect(getRoleRisks(guildId)).toMatchObject({ enabled, permitted: true });
  set(enabled | retained | Permissions.BAN_MEMBERS);
  await expect(removeRiskyPermissions(guildId, enabled)).rejects.toThrow();
  set(enabled | retained);
  emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: role("14", 4, Permissions.MANAGE_ROLES | Permissions.MANAGE_GUILD) });
  expect(getRoleRisks(guildId)?.permitted).toBe(false);
  await expect(removeRiskyPermissions(guildId, enabled)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: role("14", 4, Permissions.ADMINISTRATOR) });
  service.request.mockResolvedValueOnce({ status: 200, body: role(guildId, 0, retained) });
  await removeRiskyPermissions(guildId, enabled);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", `${path}/${guildId}`, null, { permissions: String(retained) });
  expect(getRoleRisks(guildId)?.enabled).toBe(0n);
});

test("invalid values, a no-op, and adding or removing privileges the manager lacks don't reach REST", async () => {
  for (const draft of [{ name: "  " }, { name: "x".repeat(101) }, { colors: solidColor(-1) }, { colors: solidColor(0x1000000) }, { colors: solidColor(0.1) },
    { permissions: { ADMINISTRATOR: true } }]) await expect(saveRole(guildId, "11", draft)).rejects.toThrow();
  await expect(saveRole(guildId, null, {})).rejects.toThrow();
  await expect(saveRole(guildId, null, { name: "Bad", permissions: { BAN_MEMBERS: true } })).rejects.toThrow();
  emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: role("11", 1, Permissions.BAN_MEMBERS) });
  await expect(saveRole(guildId, "11", { permissions: { BAN_MEMBERS: false } })).rejects.toThrow();
  await saveRole(guildId, "11", { name: "Role 11", hoist: false });
  expect(service.request).not.toHaveBeenCalled();
});

test("official grants require verification and rollout, but a hidden grant survives other edits", async () => {
  const permissions = Permissions.MANAGE_ROLES | Permissions.PIN_MESSAGES | Permissions.MANAGE_OFFICIAL_MESSAGES;
  const grant = { permissions: { MANAGE_OFFICIAL_MESSAGES: true } };
  ready(permissions);
  emit("GUILD_UPDATE", { id: guildId, features: ["VERIFIED"] });
  await expect(saveRole(guildId, "11", grant)).rejects.toThrow(/permission/i);
  ready(permissions, false, true);
  await expect(saveRole(guildId, null, { name: "News", ...grant })).rejects.toThrow(/permission/i);
  expect(service.request).not.toHaveBeenCalled();
  emit("GUILD_UPDATE", { id: guildId, features: ["VERIFIED"] });
  service.request.mockImplementation((_method, _path, _query, patch) => ({ status: 200, body: { ...role("11", 1), ...patch } }));
  await saveRole(guildId, "11", grant);
  expect(getRole(guildId, "11")?.permissions).toBe(String(Permissions.MANAGE_OFFICIAL_MESSAGES));
  emit("GUILD_UPDATE", { id: guildId, features: [] });
  await expect(saveRole(guildId, "11", { permissions: { MANAGE_OFFICIAL_MESSAGES: false } })).rejects.toThrow(/permission/i);
  await saveRole(guildId, "11", { permissions: { PIN_MESSAGES: true } });
  expect(getRole(guildId, "11")?.permissions).toBe(String(Permissions.MANAGE_OFFICIAL_MESSAGES | Permissions.PIN_MESSAGES));
});

test.each(["CREATOR_MONETIZABLE", "CREATOR_MONETIZABLE_PROVISIONAL"])("%s and Community gate different permissions even for the owner", async (feature) => {
  ready(Permissions.ADMINISTRATOR, true);
  service.request.mockImplementation((_method, _path, _query, patch) => ({ status: 200, body: { ...role("11", 1), ...patch } }));
  const creator = Permissions.VIEW_CREATOR_MONETIZATION_ANALYTICS;
  const community = Permissions.VIEW_GUILD_ANALYTICS | Permissions.REQUEST_TO_SPEAK;
  emit("GUILD_UPDATE", { id: guildId, features: [feature] });
  await expect(saveRole(guildId, "11", { permissions: { VIEW_GUILD_ANALYTICS: true } })).rejects.toThrow(/permission/i);
  await expect(saveRole(guildId, null, { name: "Stage", permissions: { REQUEST_TO_SPEAK: true } })).rejects.toThrow(/permission/i);
  await saveRole(guildId, "11", { permissions: { VIEW_CREATOR_MONETIZATION_ANALYTICS: true } });
  expect(getRole(guildId, "11")?.permissions).toBe(String(creator));
  emit("GUILD_UPDATE", { id: guildId, features: [feature, "CREATOR_MONETIZABLE_DISABLED", "COMMUNITY"] });
  await expect(saveRole(guildId, "11", { permissions: { VIEW_CREATOR_MONETIZATION_ANALYTICS: false } })).rejects.toThrow(/permission/i);
  await saveRole(guildId, "11", { permissions: { VIEW_GUILD_ANALYTICS: true, REQUEST_TO_SPEAK: true } });
  expect(getRole(guildId, "11")?.permissions).toBe(String(community | creator));
  emit("GUILD_UPDATE", { id: guildId, features: [] });
  await expect(saveRole(guildId, "11", { permissions: { REQUEST_TO_SPEAK: false } })).rejects.toThrow(/permission/i);
  await saveRole(guildId, "11", { permissions: { PIN_MESSAGES: true } });
  expect(getRole(guildId, "11")?.permissions).toBe(String(community | creator | Permissions.PIN_MESSAGES));
  expect(service.request).toHaveBeenCalledTimes(3);
});

test("a color-only edit sends both representations, keeps each gradient stop distinct and supports an explicit reset", async () => {
  emit("GUILD_UPDATE", { id: guildId, features: ["ENHANCED_ROLE_COLORS"] });
  const colors = { primary_color: 0x123456, secondary_color: 0x654321, tertiary_color: null };
  service.request.mockImplementation((_method, _path, _query, patch) => ({ status: 200, body: { ...getRole(guildId, "11"), ...patch } }));
  await saveRole(guildId, "11", { colors });
  await saveRole(guildId, "11", { colors: { ...colors } });
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", `${path}/11`, null, { color: 0x123456, colors });
  await saveRole(guildId, "11", { colors: { ...colors, secondary_color: 0xaa00ff } });
  expect(getRole(guildId, "11")?.colors?.secondary_color).toBe(0xaa00ff);
  await saveRole(guildId, "11", { colors: styleDefaults.holographic });
  expect(getRole(guildId, "11")?.colors).toEqual({ primary_color: 11127295, secondary_color: 16759788, tertiary_color: 16761760 });
  emit("GUILD_UPDATE", { id: guildId, features: [] });
  await saveRole(guildId, "11", { name: "Helpers" });
  expect(service.request).toHaveBeenLastCalledWith("PATCH", `${path}/11`, null, { name: "Helpers" });
  expect(getRole(guildId, "11")?.colors?.tertiary_color).toBe(16761760);
  await saveRole(guildId, "11", { colors: solidColor(0) });
  expect(getRole(guildId, "11")).toMatchObject({ color: 0, colors: { primary_color: 0, secondary_color: null, tertiary_color: null } });
});

test("enhanced styles need the server perk and reject invalid stops or fabricated holographic palettes", async () => {
  await expect(saveRole(guildId, "11", { colors: styleDefaults.gradient })).rejects.toThrow();
  await expect(saveRole(guildId, null, { name: "New", colors: styleDefaults.holographic })).rejects.toThrow();
  emit("GUILD_UPDATE", { id: guildId, features: ["ENHANCED_ROLE_COLORS"] });
  for (const colors of [{ ...styleDefaults.gradient, secondary_color: -1 }, { ...solidColor(1), tertiary_color: 2 },
    { ...styleDefaults.holographic, primary_color: 2 }, { ...styleDefaults.gradient, secondary_color: 0 }]) {
    await expect(saveRole(guildId, "11", { colors })).rejects.toThrow();
  }
  expect(service.request).not.toHaveBeenCalled();
});

test.each(["perk", "manager", "role", "close"])("a color edit stops when %s changes during confirmation", async (reason) => {
  emit("GUILD_UPDATE", { id: guildId, features: ["ENHANCED_ROLE_COLORS"] });
  const ticket = "offline-challenge";
  let mounted = true;
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (_challenge, verify) => {
    if (reason === "perk") emit("GUILD_UPDATE", { id: guildId, features: [] });
    if (reason === "manager") emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, roles: [] });
    if (reason === "role") emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: { ...role("11", 1), color: 123 } });
    if (reason === "close") mounted = false;
    return verify({ ticket, mfa_type: "totp", data: "offline" });
  });
  await expect(saveRole(guildId, "11", { colors: styleDefaults.gradient }, () => mounted)).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(getRole(guildId, "11")?.color).toBe(reason === "role" ? 123 : 0);
});

test("bit edits merge with fresh role data and retain unknown and ungrantable bits as decimal strings", async () => {
  ready(Permissions.MANAGE_ROLES | Permissions.PIN_MESSAGES);
  const existing = role("11", 1, (1n << 61n) | Permissions.KICK_MEMBERS);
  emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: existing });
  service.request.mockImplementationOnce((_method, _path, _query, patch) => ({ status: 200, body: { ...existing, ...patch } }));
  await saveRole(guildId, "11", { permissions: { PIN_MESSAGES: true } });
  expect(service.request).toHaveBeenCalledWith("PATCH", `${path}/11`, null, { permissions: "2308094809027379202" });
  expect(getRole(guildId, "11")?.permissions).toBe("2308094809027379202");
});

test("failed or malformed responses leave roles intact, and delayed edits cannot restore a deleted role", async () => {
  const before = getSortedRoles(guildId);
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(deleteRole(guildId, "11")).rejects.toThrow("Denied");
  service.request.mockResolvedValueOnce({ status: 200, body: role("12", 2) });
  await expect(saveRole(guildId, "11", { name: "Edit" })).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: [role("12", 1)] });
  await expect(moveRole(guildId, "11", -1)).rejects.toThrow();
  expect(getSortedRoles(guildId)).toEqual(before);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...role("11", 1), hoist: true } });
  const pending = saveRole(guildId, "11", { hoist: true });
  emit("GUILD_ROLE_DELETE", { guild_id: guildId, role_id: "11" });
  await pending;
  expect(getRole(guildId, "11")).toBeUndefined();
});

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const sparkles = { icon: null, unicode_emoji: "\u2728" };

test("role icon uploads resolve by hash at every display size and are cleared when replaced by Unicode or removed", async () => {
  const guild = request("POST", "/guilds", null, { name: "Images" }).body as Guild;
  const { id } = guild;
  try {
    const fixture = GUILDS.find((g) => g.id === id);
    assert(fixture);
    fixture.properties.features = ["ROLE_ICONS"];
    emit("GUILD_CREATE", { ...guild, features: fixture.properties.features });
    const badge = { icon: png, unicode_emoji: null };
    await saveRole(id, null, { name: "Illustrators", badge });
    const [image] = getSortedRoles(id);
    expect(image.icon).toBeTruthy();
    expect(image.icon).not.toContain("data:");
    const route = `/guilds/${id}/roles/${image.id}`;
    for (const size of [16, 20, 32]) {
      const src = roleIconSource(image, size);
      assert(src);
      expect(media(new URL(src))).toBe(png);
    }
    await saveRole(id, image.id, { mentionable: true });
    expect(service.request).toHaveBeenLastCalledWith("PATCH", route, null, { mentionable: true });
    expect(getRole(id, image.id)?.icon).toBe(image.icon);
    expect(request("PATCH", route, null, { icon: image.icon }).status).toBe(400);
    await saveRole(id, image.id, { badge: sparkles });
    expect(service.request).toHaveBeenLastCalledWith("PATCH", route, null, sparkles);
    expect(getRole(id, image.id)).toMatchObject(sparkles);
    const old = roleIconSource(image, 16);
    assert(old);
    expect(media(new URL(old))).not.toBe(png);
    service.request.mockClear();
    await saveRole(id, image.id, { badge: sparkles });
    expect(service.request).not.toHaveBeenCalled();
    await saveRole(id, image.id, { badge });
    expect(getRole(id, image.id)).toMatchObject({ icon: image.icon, unicode_emoji: null });
    await saveRole(id, image.id, { badge: { icon: null, unicode_emoji: null } });
    expect(getRole(id, image.id)).toMatchObject({ icon: null, unicode_emoji: null });
    fixture.properties.features = [];
    expect(request("PATCH", route, null, sparkles).status).toBe(403);
  } finally { request("DELETE", `/guilds/${id}`, null, null); }
});

test("server icons reject hashes, external images, unsupported image types, oversize payloads and non-emoji text", async () => {
  await expect(saveRole(guildId, "11", { badge: sparkles })).rejects.toThrow();
  emit("GUILD_UPDATE", { id: guildId, features: ["ROLE_ICONS"] });
  const oversized = new Uint8Array(256_001);
  oversized.set(unbase64(png.split(",")[1]));
  for (const icon of ["deadbeef", "https://example.org/a.png", "data:image/png;base64,YQ==", png.replace("png", "gif"),
    `data:image/png;base64,${base64(oversized)}`]) {
    await expect(saveRole(guildId, "11", { badge: { icon, unicode_emoji: null } })).rejects.toThrow();
  }
  await expect(saveRole(guildId, "11", { badge: { icon: null, unicode_emoji: ":sparkles:" } })).rejects.toThrow();
  await expect(saveRole(guildId, guildId, { badge: sparkles })).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  const before = getRole(guildId, "11");
  service.request.mockResolvedValueOnce({ status: 200, body: { ...before, icon: png } });
  await expect(saveRole(guildId, "11", { badge: { icon: png, unicode_emoji: null } })).rejects.toThrow();
  expect(getRole(guildId, "11")).toBe(before);
});

test("role icons cannot be retried after losing their Boost entitlement", async () => {
  emit("GUILD_UPDATE", { id: guildId, features: ["ROLE_ICONS"] });
  const ticket = "offline-icon";
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (_challenge, verify) => {
    emit("GUILD_UPDATE", { id: guildId, features: [] });
    return verify({ ticket, mfa_type: "totp", data: "offline" });
  });
  await expect(saveRole(guildId, "11", { badge: sparkles })).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("icon precedence skips missing and iconless roles, breaks ties by older ID and retains subscription icons without Boosts", () => {
  const guild = getGuild(guildId);
  assert(guild);
  const roles = new Map<string, Role>([["11", { ...role("11", 2), ...sparkles }], ["12", { ...role("12", 2), icon: "hash" }],
    ["13", role("13", 3)], ["19", { ...role("19", 1), tags: { subscription_listing_id: "77" }, icon: "subscriber" }]]);
  const assigned = ["13", "12", "11", "14", "19"];
  expect(highestIconRole({ ...guild, features: ["ROLE_ICONS"] }, roles, assigned)?.id).toBe("11");
  expect(highestIconRole(guild, roles, assigned)?.id).toBe("19");
  expect(highestIconRole(guild, roles, ["13", "11"])).toBeUndefined();
});

test("owner CRUD and array moves round trip through mock REST without waiting for gateway events", async () => {
  const guild = request("POST", "/guilds", null, { name: "Local" }).body as Guild;
  const id = guild.id;
  const route = `/guilds/${id}/roles`;
  try {
    emit("GUILD_CREATE", guild);
    await saveRole(id, null, { name: "  Organizers ", hoist: true, colors: solidColor(0x2ecc71), permissions: { SEND_POLLS: true } });
    await saveRole(id, null, { name: "Visitors" });
    const [first, second] = getSortedRoles(id);
    expect(first).toMatchObject({ name: "Organizers", position: 2, color: 0x2ecc71, hoist: true, permissions: String(Permissions.SEND_POLLS) });
    expect(second).toMatchObject({ name: "Visitors", position: 1 });
    await saveRole(id, second.id, { name: "Friends", colors: solidColor(0xf1c40f), mentionable: true });
    await moveRole(id, second.id, -1);
    expect(getSortedRoles(id).map((role) => role.name)).toEqual(["Friends", "Organizers", "@everyone"]);
    expect(getRole(id, second.id)).toMatchObject({ mentionable: true, colors: { primary_color: 0xf1c40f } });
    expect(request("PATCH", route, null, [{ id: second.id, position: 1 }, { id, position: 2 }]).status).toBe(403);
    expect(request("PATCH", `${route}/${id}`, null, { name: "No" }).status).toBe(403);
    expect(request("DELETE", `${route}/${id}`, null, null).status).toBe(403);
    expect(request("PATCH", `${route}/${id}`, null, { color: 4, permissions: "0" }).status).toBe(403);
    const defaults = getRole(id, id);
    if (!defaults) throw new Error("Missing @everyone role");
    await saveRole(id, id, { permissions: disabledGrants(BigInt(defaults.permissions) & ~Permissions.REQUEST_TO_SPEAK) });
    expect(getRole(id, id)).toEqual({ ...defaults, permissions: String(Permissions.REQUEST_TO_SPEAK) });
    expect(request("GET", route, null, null).body).toContainEqual(getRole(id, id));
    expect(request("POST", route, null, { name: "", color: 1 }).status).toBe(400);
    expect(request("GET", route, null, null).body).toContainEqual(getRole(id, second.id));
    const me = GUILDS.find((g) => g.id === id)?.members[0];
    me?.roles.push(second.id);
    await deleteRole(id, second.id);
    expect(me?.roles).toEqual([]);
    expect(getRole(id, second.id)).toBeUndefined();
    expect(request("GET", route, null, null).body).not.toContainEqual(expect.objectContaining({ id: second.id }));
  } finally { request("DELETE", `/guilds/${id}`, null, null); }
  expect(request("POST", `/guilds/${G.lounge.id}/roles`, null, { name: "No" }).status).toBe(403);
});
