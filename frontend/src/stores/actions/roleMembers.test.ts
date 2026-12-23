import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { Permissions as P } from "@/utils/permissions";
import { emit, getMember, getRole } from "../index";
import { resetMemberRequests } from "./members";
import { MAX_ROLE_ADDITIONS, addRoleMembers, changeRoleMember, loadRoleCounts, loadRoleMembers } from "./roleMembers";
import { startRolePreview } from "./rolePreview";

const service = vi.hoisted(() => ({ request: vi.fn(), gatewaySend: vi.fn(async (_op: number, _body: unknown) => undefined) }));
vi.mock("@/platform/native", () => ({ DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));
const guild = "100", actor = "1", id = "101";
const mounted = () => true;
const role = (id: string, position: number, bits = 0n) => ({ id, name: id, position, permissions: String(bits), managed: false });
const targets = Array.from({ length: 31 }, (_, i) => String(200 + i));
const ok = (body: unknown) => ({ status: 200, body });
const confirmed = (id: string) => ({ user: { id }, roles: ["101", "106"], nick: "Unrelated response metadata" });
function ready(grants = P.MANAGE_GUILD | P.MANAGE_ROLES) {
  emit("READY", { user: { id: actor, username: "me" }, auth_session_id_hash: "membership", session_id: "membership", guilds: [{
    id: guild, name: "Server", owner_id: "90", features: [], channels: [],
    roles: [role(guild, 0), role(id, 1), { ...role("102", 2), managed: true }, role("103", 3, grants), role("104", 4), role("106", 5, P.ADMINISTRATOR)],
    members: [{ user_id: actor, roles: ["103"] }, { user_id: "2", roles: [id, "102"] }, ...targets.map((user_id) => ({ user_id, roles: ["102"] }))],
  }] });
}
function target(roleId = id) {
  const value = getRole(guild, roleId);
  assert(value);
  return value;
}
const add = (ids: string[]) => addRoleMembers(guild, target(), ids, mounted);

beforeEach(() => { service.request.mockReset(); service.gatewaySend.mockClear(); ready(); });
afterEach(() => { resetMemberRequests(); emit("LOGOUT", null); });

test("deduplicates role counts and hydrates only unknown members from the bounded ID list", async () => {
  service.request.mockResolvedValueOnce(ok({ 101: 4 })).mockResolvedValueOnce(ok(["2", "250", "251"]));
  await Promise.all([loadRoleCounts(guild), loadRoleCounts(guild)]);
  await loadRoleCounts(guild);
  await loadRoleMembers(guild, id, mounted);
  await loadRoleMembers(guild, id, mounted);
  expect(service.request.mock.calls.map((call) => call.slice(0, 2))).toEqual([
    ["GET", "/guilds/100/roles/member-counts"], ["GET", "/guilds/100/roles/101/member-ids"],
  ]);
  expect(service.gatewaySend).toHaveBeenCalledExactlyOnceWith(8, { guild_id: [guild], user_ids: ["250", "251"], presences: false });
  await expect(loadRoleMembers(guild, guild, mounted)).rejects.toMatchObject({ name: "AbortError" });
  ready();
  service.request.mockResolvedValueOnce(ok({ 101: -1 }));
  await expect(loadRoleCounts(guild)).rejects.toThrow();
  for (const body of [["invalid"], ["251", "251"], Array.from({ length: 101 }, (_, i) => String(i + 1000))]) {
    service.request.mockResolvedValueOnce(ok(body));
    await expect(loadRoleMembers(guild, id, mounted)).rejects.toThrow();
  }
  expect(service.gatewaySend).toHaveBeenCalledTimes(1);
});

test("one reviewed batch adds at most 30 distinct cached members and never replaces other roles", async () => {
  const ids = targets.slice(0, 30);
  expect(MAX_ROLE_ADDITIONS).toBe(30);
  for (const invalid of [[], targets, ["200", "200"], ["2"], ["999"]]) await expect(add(invalid)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValueOnce(ok(Object.fromEntries(ids.map((id) => [id, confirmed(id)]))));
  expect(await add(ids)).toEqual([]);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", "/guilds/100/roles/101/members", null, { member_ids: ids });
  for (const id of ids) {
    const member = getMember(guild, id);
    expect(member?.roles).toEqual(["102", "101"]);
    expect(member?.nick).toBeUndefined();
  }
  expect(getMember(guild, "230")?.roles).toEqual(["102"]);
});

test("partial replies return the unconfirmed selection and malformed replies grant nothing", async () => {
  service.request.mockResolvedValueOnce(ok({ 200: confirmed("200") }));
  expect(await add(["200", "201"])).toEqual(["201"]);
  expect(getMember(guild, "200")?.roles).toContain(id);
  for (const body of [null, [], { 201: confirmed("202") }, { 201: { ...confirmed("201"), guild_id: "wrong" } },
    { 201: { user: { id: "201" }, roles: [] } }, { 201: confirmed("201"), 203: confirmed("203") }]) {
    service.request.mockResolvedValueOnce(ok(body));
    await expect(add(["201"])).rejects.toThrow();
    expect(getMember(guild, "201")?.roles).toEqual(["102"]);
    expect(getMember(guild, "203")?.roles).toEqual(["102"]);
  }
});

test("removal and profile assignment only write the requested role, never stale full member records", async () => {
  service.request.mockResolvedValue({ status: 204, body: null });
  await changeRoleMember(guild, target(), "2", false);
  expect(getMember(guild, "2")?.roles).toEqual(["102"]);
  await changeRoleMember(guild, target(), "2", true);
  expect(getMember(guild, "2")?.roles).toEqual(["102", "101"]);
  expect(service.request.mock.calls).toEqual([["DELETE", "/guilds/100/members/2/roles/101", null, undefined],
    ["PUT", "/guilds/100/members/2/roles/101", null, undefined]]);
});

test("managed, default, equal, higher and replaced roles, lost permission, preview and closed dialogs cannot write", async () => {
  for (const roleId of [guild, "102", "103", "104"]) {
    await expect(addRoleMembers(guild, target(roleId), ["200"], mounted)).rejects.toThrow();
  }
  const reviewed = target();
  emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: role(id, 1, P.ADMINISTRATOR) });
  await expect(addRoleMembers(guild, reviewed, ["200"], mounted)).rejects.toThrow();
  await expect(changeRoleMember(guild, reviewed, "2", false)).rejects.toThrow();
  await expect(addRoleMembers(guild, target(), ["200"], () => false)).rejects.toThrow();
  expect(startRolePreview(guild, "103")).toBe(true);
  await expect(add(["200"])).rejects.toThrow();
  ready(P.MANAGE_GUILD);
  await expect(changeRoleMember(guild, target(), "2", false)).rejects.toThrow();
  await expect(add(["200"])).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("newer gateway changes, actor permissions and session boundaries take precedence over replies", async () => {
  service.request.mockImplementationOnce(() => {
    emit("GUILD_MEMBER_UPDATE", { guild_id: guild, user_id: "200", roles: [] });
    return Promise.resolve(ok({ 200: confirmed("200"), 1: confirmed(actor) }));
  });
  expect(await add(["200", actor])).toEqual([]);
  expect(getMember(guild, "200")?.roles).toEqual([]);
  expect(getMember(guild, actor)?.roles).toEqual(["103"]);
  for (const revoke of [() => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" }), () => emit("CONNECTION_CLOSED", {}),
    () => emit("GUILD_MEMBER_UPDATE", { guild_id: guild, user_id: actor, roles: [] })]) {
    ready();
    service.request.mockImplementationOnce(() => { revoke(); return Promise.resolve(ok({ 201: confirmed("201") })); });
    await expect(add(["201"])).rejects.toMatchObject({ name: "AbortError" });
    expect(getMember(guild, "201")?.roles).toEqual(["102"]);
  }
});
