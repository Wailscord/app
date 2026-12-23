import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { Guild, Role } from "@/discord/types";
import { request } from "@/platform/mock";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { Permissions as P } from "@/utils/permissions";
import { emit, getMember, getRole, getSortedRoles } from "../index";
import { duplicateRole } from "./duplicateRole";
import { changeRoleMember } from "./roleMembers";
import { startRolePreview } from "./rolePreview";
import { deleteRole, saveRole } from "./roles";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));
const id = "100", path = `/guilds/${id}/roles`, active = () => true;
const ok = (body: unknown) => ({ status: 200, body });
const role = (id: string, position: number, permissions = 0n): Role => ({
  id, name: id, position, permissions: String(permissions), color: 0, managed: false, mentionable: false, hoist: false,
});
const target: Role = { ...role("102", 2, P.KICK_MEMBERS), name: "Helpers", hoist: true, mentionable: true,
  color: 123, colors: { primary_color: 123, secondary_color: 234, tertiary_color: null },
  description: "Support", icon: "stored-hash", unicode_emoji: "\u2728", tags: { guild_connections: null }, managed: true };
const copy: Role = { ...role("109", 1, P.KICK_MEMBERS), name: "Helpers copy copy" };
const rules = [[{ connection_type: "application", application_id: "259", connection_metadata_field: "level", operator: 2, value: "6" },
  { connection_type: "twitch" }], [{ connection_type: "github" }]];
const positionReply = [{ ...copy, position: 2 }, { id: "101", position: 1 }, { id: "102", position: 3 }];
function ready(grants = P.MANAGE_GUILD | P.MANAGE_ROLES | P.KICK_MEMBERS) {
  emit("READY", { user: ME, session_id: "one", auth_session_id_hash: "account", guilds: [{
    id, name: "Test", owner_id: "97", channels: [], features: ["ENHANCED_ROLE_COLORS", "ROLE_ICONS"],
    roles: [role(id, 0), { ...role("101", 1), name: "Helpers copy" }, { ...target }, { ...role("103", 3), managed: true },
      role("104", 4, grants), role("105", 5)], members: [{ user_id: ME.id, roles: ["104"] }, { user_id: "3", roles: [target.id] }],
  }] });
}
function source(roleId = target.id) {
  const value = getRole(id, roleId);
  assert(value);
  return value;
}
const duplicate = () => duplicateRole(id, source(), active);
beforeEach(() => { service.request.mockReset(); ready(); });
afterEach(() => emit("LOGOUT", null));

test("copies display fields, name, permissions and AND/OR rules, never membership, an icon hash, tags or returned eligibility", async () => {
  const withData = rules.map((group) => group.map((rule) => ({ ...rule, description: "private", application: { id: "259" }, result: true })));
  service.request.mockResolvedValueOnce(ok(withData)).mockResolvedValueOnce(ok(copy)).mockResolvedValueOnce(ok(positionReply)).mockResolvedValueOnce(ok(rules));
  expect(await duplicate()).toEqual({ id: copy.id, positioned: true, linked: true });
  expect(service.request.mock.calls).toEqual([
    ["GET", `${path}/102/connections/configuration`, null, undefined],
    ["POST", path, null, { name: copy.name, permissions: String(P.KICK_MEMBERS), colors: target.colors, color: 123, hoist: true,
      mentionable: true, description: "Support", unicode_emoji: target.unicode_emoji }],
    ["PATCH", path, null, [{ id: copy.id, position: 2 }]],
    ["PUT", `${path}/109/connections/configuration`, null, rules],
  ]);
  expect(getSortedRoles(id).map((role) => role.id)).toEqual(["105", "104", "103", "102", "109", "101", id]);
  expect(getMember(id, "3")?.roles).toEqual([target.id]);
  expect(getRole(id, copy.id)?.tags).toEqual({ guild_connections: null });
});

test("refuses protected, unavailable, over-limit, preview and ungrantable copies before making a request", async () => {
  for (const roleId of [id, "103", "104", "105"]) await expect(duplicateRole(id, source(roleId), active)).rejects.toThrow();
  await expect(changeRoleMember(id, source(), "3", false)).rejects.toThrow();
  await expect(duplicateRole(id, source(), () => false)).rejects.toThrow();
  expect(startRolePreview(id, "104")).toBe(true);
  await expect(duplicate()).rejects.toThrow();
  ready(P.MANAGE_ROLES);
  await expect(duplicate()).rejects.toThrow();
  ready();
  for (let i = 0; i < 244; i++) emit("GUILD_ROLE_CREATE", { guild_id: id, role: role(String(i + 1000), 1) });
  await expect(duplicate()).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test.each(["ENHANCED_ROLE_COLORS", "ROLE_ICONS"])("losing %s during a linked-role lookup prevents creating a styled copy", async (perk) => {
  service.request.mockImplementationOnce(() => {
    emit("GUILD_UPDATE", { id, features: [perk === "ROLE_ICONS" ? "ENHANCED_ROLE_COLORS" : "ROLE_ICONS"] });
    return ok(rules);
  });
  await expect(duplicate()).rejects.toThrow();
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", `${path}/102/connections/configuration`, null, undefined);
});

test("rejects malformed or incomplete linked conditions before creating a role", async () => {
  for (const body of [[], null, [[]], [[{ connection_type: "application" }]], [[{ connection_type: "twitch", operator: 2 }]],
    [[{ connection_type: "reddit" }, null]], [[{ connection_type: "application_identity", application_id: "1", identity_auth_required_scopes: ["extra"] }]]]) {
    service.request.mockResolvedValueOnce(ok(body));
    await expect(duplicate()).rejects.toThrow();
  }
  expect(service.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test("checks the exact source after a rules lookup and stops after the session changes", async () => {
  service.request.mockImplementationOnce(() => {
    emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { ...target, position: 7 } });
    return Promise.resolve(ok(rules));
  });
  await expect(duplicate()).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
  ready();
  service.request.mockResolvedValueOnce(ok(rules)).mockImplementationOnce(() => {
    emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" });
    return Promise.resolve(ok(copy));
  });
  await expect(duplicate()).rejects.toMatchObject({ name: "AbortError" });
  expect(getRole(id, copy.id)).toBeUndefined();
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET", "GET", "POST"]);
});

test("never repositions an existing role after a wrong creation response", async () => {
  for (const body of [{ ...copy, id: "101" }, { ...copy, guild_id: "2" }, { ...copy, managed: true }, { ...copy, permissions: "8" }]) {
    service.request.mockResolvedValueOnce(ok(rules)).mockResolvedValueOnce(ok(body));
    await expect(duplicate()).rejects.toThrow();
  }
  expect(source("101").position).toBe(1);
  expect(getRole(id, copy.id)).toBeUndefined();
  expect(service.request.mock.calls.every(([method]) => method === "GET" || method === "POST")).toBe(true);
});

test("retains the created role and reports failed ordering or rule mismatches without repeating creation", async () => {
  service.request.mockResolvedValueOnce(ok(rules)).mockResolvedValueOnce(ok(copy)).mockResolvedValueOnce({ status: 403, body: {} });
  expect(await duplicate()).toEqual({ id: copy.id, positioned: false, linked: false });
  expect(getRole(id, copy.id)?.position).toBe(1);
  ready();
  service.request.mockResolvedValueOnce(ok(rules)).mockResolvedValueOnce(ok(copy)).mockResolvedValueOnce(ok(positionReply)).mockResolvedValueOnce(ok([rules[1]]));
  expect(await duplicate()).toEqual({ id: copy.id, positioned: true, linked: false });
  expect(getRole(id, copy.id)?.tags).toBeUndefined();
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET", "POST", "PATCH", "GET", "POST", "PATCH", "PUT"]);
});

test("local REST preserves simple and linked copies through list, eligibility and unlink-before-delete", async () => {
  service.request.mockImplementation(request);
  const guild = request("POST", "/guilds", null, { name: "Detached" }).body as Guild;
  const route = `/guilds/${guild.id}/roles`;
  try {
    emit("GUILD_CREATE", guild);
    await saveRole(guild.id, null, { name: "Test" });
    const [plain] = getSortedRoles(guild.id);
    const first = await duplicateRole(guild.id, plain, active);
    expect(first).toMatchObject({ positioned: true, linked: true });
    expect(service.request.mock.calls.map(([method]) => method)).toEqual(["POST", "POST"]);
    const result = request("PUT", `${route}/${plain.id}/connections/configuration`, null, rules);
    expect(result.status).toBe(200);
    const linked = GUILDS.find((g) => g.id === guild.id)?.roles.find((r) => r.id === plain.id);
    assert(linked);
    emit("GUILD_ROLE_UPDATE", { guild_id: guild.id, role: linked });
    const second = await duplicateRole(guild.id, linked, active);
    expect(second).toMatchObject({ positioned: true, linked: true });
    expect(request("GET", `${route}/connections-configurations`, null, null).body).toContainEqual({ role_id: second.id, rules, applications: {} });
    expect(request("GET", `${route}/${second.id}/connections/eligibility`, null, null).body).toMatchObject([
      [{ application_id: "259", result: false }, { connection_type: "twitch" }], [{ connection_type: "github", result: true }],
    ]);
    await deleteRole(guild.id, second.id);
    expect(service.request.mock.calls.slice(-2)).toEqual([["PUT", `${route}/${second.id}/connections/configuration`, null, []],
      ["DELETE", `${route}/${second.id}`, null, undefined]]);
    expect(getRole(guild.id, second.id)).toBeUndefined();
    await deleteRole(guild.id, plain.id);
  } finally { request("DELETE", `/guilds/${guild.id}`, null, null); }
});
