import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Guild } from "@/discord/types";
import { request } from "@/platform/mock";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { CROWD, ME, U } from "@/platform/mock/fixtures/users";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import "../index";
import { banSearch, fetchAuditLog, fetchGuildBans, revokeBan, searchGuildBans } from "./moderation";
import { banMember } from "./people";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

let guild: Guild;

beforeEach(() => {
  service.request.mockReset().mockImplementation(request);
  service.requestWithOptions.mockReset().mockImplementation(request);
  guild = request("POST", "/guilds", null, { name: "Moderation" }).body as Guild;
  emit("READY", { user: ME, guilds: [guild], private_channels: [], auth_session_id_hash: "fixture", session_id: "gateway" });
});

afterEach(() => {
  emit("LOGOUT", {});
  request("DELETE", `/guilds/${guild.id}`, null, null);
});

function grantOnly(permission: bigint) {
  const fixture = GUILDS.find((g) => g.id === guild.id);
  if (!fixture) throw new Error("Missing test server");
  fixture.properties.owner_id = U.nova.id;
  fixture.roles[0].permissions = String(permission);
  emit("GUILD_CREATE", { ...fixture.properties, roles: fixture.roles, members: fixture.members });
}

const revoke = (id: string) => revokeBan(guild.id, id, () => true);

test("Manage Server alone does not grant either permission", async () => {
  grantOnly(Permissions.MANAGE_GUILD);
  await expect(fetchGuildBans(guild.id)).rejects.toThrow();
  await expect(revoke(U.otto.id)).rejects.toThrow();
  await expect(searchGuildBans(guild.id, banSearch("otto"))).rejects.toThrow();
  await expect(fetchAuditLog(guild.id)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  expect(request("GET", `/guilds/${guild.id}/bans`, null, null).status).toBe(403);
  expect(request("GET", `/guilds/${guild.id}/audit-logs`, null, null).status).toBe(403);
});

test("audit viewers can inspect active bans and reasons but cannot add or revoke bans", async () => {
  grantOnly(Permissions.BAN_MEMBERS);
  await banMember(guild.id, U.otto.id, 0, "Spam in chat");
  expect((await fetchGuildBans(guild.id)).rows).toMatchObject([{ user: { id: U.otto.id }, reason: "Spam in chat" }]);
  await expect(fetchAuditLog(guild.id)).rejects.toThrow();
  grantOnly(Permissions.VIEW_AUDIT_LOG);
  expect((await fetchGuildBans(guild.id)).rows).toMatchObject([{ user: { id: U.otto.id }, reason: "Spam in chat" }]);
  expect(await searchGuildBans(guild.id, banSearch(U.otto.username))).toMatchObject([{ user: { id: U.otto.id } }]);
  service.request.mockClear();
  await expect(revoke(U.otto.id)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  expect(request("DELETE", `/guilds/${guild.id}/bans/${U.otto.id}`, null, null).status).toBe(403);
  expect(request("PUT", `/guilds/${guild.id}/bans/${U.ada.id}`, null, {}).status).toBe(403);
  expect(await fetchAuditLog(guild.id)).toMatchObject({ entries: [
    { user_id: ME.id, target_id: U.otto.id, action_type: 22, reason: "Spam in chat" },
  ] });
  grantOnly(Permissions.BAN_MEMBERS);
  await revoke(U.otto.id);
  expect((await fetchGuildBans(guild.id)).rows).toEqual([]);
});

test("an in-flight result cannot disclose data after permission loss or guild outage", async () => {
  const bans = fetchGuildBans(guild.id);
  const matches = searchGuildBans(guild.id, banSearch(U.ada.id));
  grantOnly(Permissions.MANAGE_GUILD);
  await expect(bans).rejects.toThrow();
  await expect(matches).rejects.toThrow();
  grantOnly(Permissions.VIEW_AUDIT_LOG);
  const audit = fetchAuditLog(guild.id);
  emit("GUILD_DELETE", { id: guild.id, unavailable: true });
  await expect(audit).rejects.toThrow();
  await expect(fetchAuditLog(guild.id)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(3);
});

test("failed revokes preserve bans and only successful changes enter the audit log", async () => {
  await banMember(guild.id, U.ada.id, 0);
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(revoke(U.ada.id)).rejects.toMatchObject({ status: 403 });
  expect((await fetchGuildBans(guild.id)).rows).toMatchObject([{ user: { id: U.ada.id } }]);
  await revoke(U.ada.id);
  await expect(revoke(U.ada.id)).rejects.toMatchObject({ status: 404 });
  expect((await fetchAuditLog(guild.id)).entries.map((entry) => entry.action_type)).toEqual([23, 22]);
});

test("a dismissed or replaced ban cannot authorize a revoke", async () => {
  await expect(revokeBan(guild.id, U.ada.id, () => false)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).not.toHaveBeenCalled();
});

test("server search uses one name and explicit IDs, and validates bounded query and response sizes", async () => {
  for (const user of [U.ada, U.otto, U.juno]) await banMember(guild.id, user.id, 0);
  const name = U.ada.username.toUpperCase();
  const text = ` ${U.otto.id}, ${name} , ${U.juno.username} `;
  const match = banSearch(text);
  const result = await searchGuildBans(guild.id, match);
  expect(service.request).toHaveBeenLastCalledWith("GET", `/guilds/${guild.id}/bans/search`, { query: [name], user_ids: [U.otto.id], limit: ["10"] }, undefined);
  expect(result.map(({ user }) => user.id)).toEqual([U.ada.id, U.otto.id]);
  expect(banSearch("luna").matches({ user: { ...U.ada, global_name: "Luna" }, reason: null })).toBe(true);
  expect(match.matches({ user: U.otto, reason: null })).toBe(true);
  expect(match.matches({ user: U.juno, reason: null })).toBe(false);
  service.request.mockClear();
  for (const invalid of [" , ", "x".repeat(33), CROWD.slice(0, 11).map(({ id }) => id).join(",")]) {
    await expect(searchGuildBans(guild.id, banSearch(invalid))).rejects.toThrow();
  }
  expect(service.request).not.toHaveBeenCalled();
  for (const body of [[{ user: U.ada, reason: {} }], [{ user: { id: "bad" } }], Array(11).fill({ user: U.otto })]) {
    service.request.mockResolvedValueOnce({ status: 200, body });
    await expect(searchGuildBans(guild.id, match)).rejects.toThrow();
  }
});

test("ban batches advance by the last user id even if the boundary record disappears", async () => {
  const rows = Array.from({ length: 1000 }, (_, i) => ({ user: { ...U.ada, id: String(1000 + i) } }));
  service.request.mockResolvedValueOnce({ status: 200, body: rows });
  const first = await fetchGuildBans(guild.id);
  expect(first.next).toBe("1999");
  expect(first.rows.at(-1)?.user.id).toBe("1999");
  service.request.mockResolvedValueOnce({ status: 200, body: [{ user: { ...U.ada, id: "2015" } }] });
  const second = await fetchGuildBans(guild.id, first.next);
  expect(service.request).toHaveBeenLastCalledWith("GET", `/guilds/${guild.id}/bans`, { limit: ["1000"], after: ["1999"] }, undefined);
  expect(second.next).toBeUndefined();
  expect(second.rows[0].user.id).toBe("2015");
});

test("audit pages read newest first and continue after the last entry", async () => {
  const users = CROWD.slice(0, 60);
  for (const user of users) await banMember(guild.id, user.id, 0);
  const latest = await fetchAuditLog(guild.id);
  expect(latest.more).toBe(true);
  const earlier = await fetchAuditLog(guild.id, {}, latest.entries.at(-1)?.id);
  expect([...latest.entries, ...earlier.entries].map((entry) => entry.target_id)).toEqual(users.toReversed().map((u) => u.id));
  expect(earlier.more).toBe(false);
});

test("audit filters combine a moderator and an action", async () => {
  await fetchAuditLog(guild.id, { userId: ME.id, action: 22 }, "99");
  expect(service.request).toHaveBeenLastCalledWith("GET", `/guilds/${guild.id}/audit-logs`,
    { limit: ["50"], before: ["99"], user_id: [ME.id], action_type: ["22"] }, undefined);
});

test("malformed or nonadvancing pages are errors, not empty results or duplicate rows", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [{ user: U.ada }] });
  await expect(fetchGuildBans(guild.id, U.ada.id)).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: [{ user: { id: "bad id", username: "bad" } }] });
  await expect(fetchGuildBans(guild.id)).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: { users: [], audit_log_entries: [{ id: "3", action_type: 20, changes: [null] }] } });
  await expect(fetchAuditLog(guild.id)).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: { users: [], audit_log_entries: [{ id: "3", action_type: 20 }] } });
  await expect(fetchAuditLog(guild.id, {}, "2")).rejects.toThrow();
});
