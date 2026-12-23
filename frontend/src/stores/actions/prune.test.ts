import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { Guild } from "@/discord/types";
import { request } from "@/platform/mock";
import { on } from "@/platform/mock/emitter";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { CROWD, ME, U } from "@/platform/mock/fixtures/users";
import type { GatewayDispatch } from "@/platform/types";
import { Permissions as P } from "@/utils/permissions";
import { dispatch, emit } from "../dispatcher";
import { getGuild, getRole } from "../guild";
import { getMember } from "../member";
import "../index";
import { saveSafetySetting } from "./guildSafety";
import { canPruneMembers, pruneRoles, watchPruneEstimate, type PruneEstimate } from "./prune";
import { PRUNE_RESTRICTION } from "./prunePolicy";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

const id = "100";
const grant = P.MANAGE_GUILD | P.KICK_MEMBERS;
const cleanups: (() => void)[] = [];
function ready(bits = grant, features: string[] = [], owner = false) {
  const roles = [["100", 0], ["102", 4], ["101", 4], ["103", 4], ["104", 1]].map(([rid, position]) => ({
    id: rid, position, name: String(rid), permissions: String(rid === "102" ? bits : 0n),
  }));
  emit("READY", { user: ME, session_id: "fixture", auth_session_id_hash: "fixture", guilds: [{
    id, name: "Community", owner_id: owner ? ME.id : U.nova.id, features, roles, members: [{ user_id: ME.id, roles: ["102"] }],
  }] });
}
function event(fields: Record<string, unknown> = {}, guild = id) {
  dispatch({ t: "GUILD_PRUNE_UPDATE", s: 2, d: { guild_id: guild, prune: {
    days: 7, is_preview: true, is_finished: true, include_roles: [], prune_count: 4, ...fields,
  } } });
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function preview() {
  const { promise, resolve } = deferred<PruneEstimate | null>();
  const close = watchPruneEstimate(id, { days: 7, roles: [] }, resolve);
  cleanups.push(close);
  return { promise, close };
}

beforeEach(() => {
  service.request.mockReset().mockResolvedValue({ status: 204, body: null });
  ready();
});
afterEach(() => {
  for (const close of cleanups.splice(0)) close();
  vi.useRealTimers();
  emit("LOGOUT", {});
});

test("prune needs both moderation grants or administrator under the owner restriction", () => {
  for (const permission of [P.KICK_MEMBERS, P.MANAGE_GUILD]) {
    ready(permission);
    expect(canPruneMembers(id)).toBe(false);
  }
  ready();
  expect(canPruneMembers(id)).toBe(true);
  expect(pruneRoles(id).map((role) => role.id)).toEqual(["103", "104"]);
  const higher = getRole(id, "101");
  if (!higher) throw new Error("Missing higher role");
  expect(() => watchPruneEstimate(id, { days: 7, roles: [higher] }, vi.fn())).toThrow();
  ready(grant, [PRUNE_RESTRICTION]);
  expect(() => preview()).toThrow();
  ready(P.ADMINISTRATOR, [PRUNE_RESTRICTION]);
  expect(canPruneMembers(id)).toBe(true);
  ready(0n, [PRUNE_RESTRICTION], true);
  expect(pruneRoles(id).map((role) => role.id)).toEqual(["101", "102", "103", "104"]);
  emit("GUILD_UPDATE", { id, mfa_level: 1 });
  emit("USER_UPDATE", { ...ME, mfa_enabled: false });
  expect(canPruneMembers(id)).toBe(false);
  expect(service.request).not.toHaveBeenCalled();
});

test("the feature patch is owner-only and a newer gateway feature list wins", async () => {
  const save = (value: boolean) => {
    const guild = getGuild(id);
    assert(guild);
    return saveSafetySetting(guild, { field: "prune", value }, () => true);
  };
  ready(P.ADMINISTRATOR);
  await expect(save(true)).rejects.toMatchObject({ name: "AbortError" });
  ready(0n, ["COMMUNITY"], true);
  const features = ["COMMUNITY", PRUNE_RESTRICTION];
  service.request.mockResolvedValueOnce({ status: 200, body: { id, features } });
  await save(true);
  expect(getGuild(id)?.features).toEqual(features);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", "/guilds/100", null, { features });
  service.request.mockResolvedValueOnce({ status: 200, body: { id: "999", features: [] } });
  await expect(save(false)).rejects.toThrow(/Unexpected/);
  expect(getGuild(id)?.features).toEqual(features);
  service.request.mockResolvedValueOnce({ status: 200, body: { id, features: ["COMMUNITY"] } });
  const pending = save(false);
  emit("GUILD_UPDATE", { id, features: ["VERIFIED", ...features] });
  await pending;
  expect(getGuild(id)?.features).toEqual(["VERIFIED", ...features]);
});

test("only matching monotone previews can authorize the exact period and role set once", async () => {
  const report = vi.fn<(value: PruneEstimate | null) => void>();
  const roles = pruneRoles(id);
  cleanups.push(watchPruneEstimate(id, { days: 30, roles }, report));
  expect(service.request).toHaveBeenCalledWith("GET", "/guilds/100/prune/v2", { days: ["30"], include_roles: ["103", "104"] }, undefined);
  const selection = { days: 30, include_roles: ["104", "103"] };
  event(selection, "999");
  for (const invalid of [{ days: 7 }, { include_roles: ["103", "103"] }, { include_roles: [] }, { is_preview: false },
    { prune_count: "-1" }, { prune_count: null }, { prune_count: 1.5 }]) event({ ...selection, ...invalid });
  event({ ...selection, is_finished: false, prune_count: "8" });
  await vi.waitFor(() => expect(report).toHaveBeenCalledTimes(1));
  expect(report.mock.calls[0][0]).toEqual({ count: 8, finished: false, submit: undefined });
  event({ ...selection, prune_count: 6 });
  expect(report).toHaveBeenCalledTimes(1);
  event({ ...selection, prune_count: 9 });
  event({ ...selection, prune_count: 12 });
  expect(report).toHaveBeenCalledTimes(2);
  const result = report.mock.calls[1][0];
  if (!result?.submit || result.count !== 9) throw new Error("Missing final preview");
  roles.reverse();
  await result.submit();
  await expect(result.submit()).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).toHaveBeenCalledTimes(2);
  expect(service.request).toHaveBeenLastCalledWith("POST", "/guilds/100/prune", null,
    { days: 30, compute_prune_count: false, include_roles: ["103", "104"] });
});

test("an early final count cannot authorize a rejected estimate, and zero never enables pruning", async () => {
  const { promise, resolve } = deferred<{ status: number }>();
  service.request.mockReturnValueOnce(promise);
  const first = preview();
  event();
  resolve({ status: 403 });
  expect(await first.promise).toBeNull();
  const second = preview();
  event({ prune_count: 0 });
  expect(await second.promise).toEqual({ count: 0, finished: true, submit: undefined });
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET", "GET"]);
});

test.each(["close", "session", "policy", "role", "expiry"])("a %s change invalidates a reviewed count", async (reason) => {
  vi.useFakeTimers();
  const { promise, resolve } = deferred<PruneEstimate | null>();
  const close = watchPruneEstimate(id, { days: 7, roles: pruneRoles(id) }, resolve);
  cleanups.push(close);
  event({ include_roles: ["103", "104"] });
  const estimate = await promise;
  if (!estimate?.submit) throw new Error("No estimate");
  if (reason === "close") close();
  if (reason === "session") ready();
  if (reason === "policy") emit("GUILD_UPDATE", { id, features: [PRUNE_RESTRICTION] });
  if (reason === "role") emit("GUILD_ROLE_DELETE", { guild_id: id, role_id: "103" });
  if (reason === "expiry") vi.advanceTimersByTime(3_600_001);
  await expect(estimate.submit()).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("offline review includes roleless inactive members, removes no one on preview, and records the confirmed count", async () => {
  service.request.mockImplementation(request);
  const guild = request("POST", "/guilds", null, { name: "Review" }).body as Guild;
  const fixture = GUILDS.find((g) => g.id === guild.id);
  if (!fixture) throw new Error("Missing guild");
  cleanups.push(() => { request("DELETE", `/guilds/${guild.id}`, null, null); });
  for (const roleId of ["401", "402"]) fixture.roles.push({ ...fixture.roles[0], id: roleId, name: roleId, position: 1 });
  const members = [CROWD[2], CROWD[18], CROWD[34], CROWD[37], CROWD[38]];
  const grants = [[], [], [], ["401"], ["401", "402"]];
  members.forEach((user, i) => fixture.members.push({ user_id: user.id, roles: grants[i], joined_at: null }));
  fixture.memberCount = fixture.members.length;
  emit("READY", { user: ME, session_id: "local", auth_session_id_hash: "local", guilds: [{ ...guild, roles: fixture.roles, members: fixture.members }] });
  cleanups.push(on("discord:dispatch", (event) => dispatch(event as GatewayDispatch)));
  const { resolve, promise } = deferred<PruneEstimate | null>();
  const roles = pruneRoles(guild.id).filter((role) => role.id === "401");
  cleanups.push(watchPruneEstimate(guild.id, { days: 30, roles }, resolve));
  const result = await promise;
  expect(result?.count).toBe(2);
  expect(fixture.members).toHaveLength(6);
  if (!result?.submit) throw new Error("Expected a final estimate");
  await result.submit();
  expect(members.map((user) => !!getMember(guild.id, user.id))).toEqual([true, true, false, false, true]);
  expect(request("GET", `/guilds/${guild.id}/audit-logs`, null, null).body).toMatchObject({
    audit_log_entries: [{ action_type: 21, options: { members_removed: "2" } }],
  });
});
