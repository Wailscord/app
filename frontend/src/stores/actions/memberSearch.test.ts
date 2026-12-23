import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { memberQuery, type MemberFilters, type MemberHit, type MemberQuery } from "@/discord/memberSearch";
import type { Guild } from "@/discord/types";
import { request } from "@/platform/mock";
import { GUILDS } from "@/platform/mock/fixtures/guilds";
import { CROWD, ME, U } from "@/platform/mock/fixtures/users";
import { Permissions as P } from "@/utils/permissions";
import { idFromTimestamp } from "@/utils/snowflake";
import { emit } from "../dispatcher";
import { getMember } from "../member";
import { getUser } from "../user";
import "../index";
import { openMemberSearch } from "./memberSearch";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));
const id = "100";
const filters: MemberFilters = { roles: [], signals: [], query: "" };
const me = { user_id: ME.id, roles: ["101"] };
const joined = "2025-01-03T08:30:00Z";
const member = { user: U.ada, joined_at: joined, roles: ["102"] };
function ready(permission = P.MANAGE_GUILD) {
  emit("READY", { user: ME, session_id: "directory", auth_session_id_hash: "directory", guilds: [{
    id, name: "Community", owner_id: U.nova.id, features: [], members: [me], roles: [
      { id, permissions: "0" }, { id: "101", permissions: String(permission) }, { id: "102", permissions: "0" },
    ],
  }] });
}
const result = (row: MemberHit, guild_id = id) => ({ status: 200, body: {
  guild_id, members: [row], page_result_count: 1, total_result_count: 1,
} });
const load = (params = filters, codes = true) => openMemberSearch(id, params, 12, codes)(0, new AbortController().signal, vi.fn());

beforeEach(() => {
  service.request.mockReset();
  ready();
});
afterEach(() => {
  emit("LOGOUT", {});
  vi.useRealTimers();
});

test("account ranges and comma-separated IDs share the user filter while safety signals stay alternatives", () => {
  const after = Date.parse(joined), before = after + 3600000;
  const query = memberQuery({ ...filters, query: `Ada, ${U.ada.id},  Nova , ,${U.nova.id}`, roles: ["101", "102"],
    joined: { preset: 3, after }, created: { preset: 7, after, before }, invite: "room", sort: 4,
    signals: ["dm", "spam", "quarantine", "timeout"] }, 100, before);
  expect(query).toEqual({ limit: 500, sort: 4, and_query: {
    usernames: { or_query: ["Ada", "Nova"] }, user_id: { or_query: [U.ada.id, U.nova.id],
      range: { gte: idFromTimestamp(after), lte: idFromTimestamp(before) } },
    role_ids: { and_query: ["101", "102"] }, guild_joined_at: { range: { gte: after } }, source_invite_code: { or_query: ["room"] },
  }, or_query: { safety_signals: {
    unusual_dm_activity_until: { range: { gte: before - 172800000 } }, communication_disabled_until: { range: { gte: before } },
    unusual_account_activity: true, automod_quarantined_username: true,
  } } });
});

test("only managers may narrow by dates or invite codes. Non-manager replies cannot disclose join details", async () => {
  ready(P.KICK_MEMBERS);
  for (const field of [{ invite: "hidden" }, { source: 5 }, { joined: { preset: 2, after: Date.now() } }]) {
    await expect(load({ ...filters, ...field })).rejects.toMatchObject({ name: "AbortError" });
  }
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValueOnce(result({ member, source_invite_code: "hidden", inviter_id: ME.id, join_source_type: 5 }));
  expect(await load()).toEqual({ total: 1, rows: [{ member }] });
  ready();
  service.request.mockResolvedValueOnce(result({ member, source_invite_code: "hidden", join_source_type: 5 }));
  expect(await load(filters, false)).toEqual({ total: 1, rows: [{ member, join_source_type: 5 }] });
  await expect(load({ ...filters, invite: "hidden" }, false)).rejects.toMatchObject({ name: "AbortError" });
  expect(getMember(id, U.ada.id)).toBeUndefined();
});

test("indexing waits for retry_after, stops on cancellation and bounds retries", async () => {
  vi.useFakeTimers();
  const controller = new AbortController(), indexing = vi.fn();
  service.request.mockResolvedValue({ status: 202, body: { retry_after: 2 } });
  const search = openMemberSearch(id, filters, 12, true);
  const canceled = search(0, controller.signal, indexing);
  await vi.advanceTimersByTimeAsync(1999);
  expect(indexing).toHaveBeenCalledTimes(1);
  expect(service.request).toHaveBeenCalledTimes(1);
  controller.abort();
  await expect(canceled).rejects.toMatchObject({ name: "AbortError" });
  const failure = expect(load()).rejects.toThrow("Member index unavailable");
  await vi.advanceTimersByTimeAsync(6000);
  await failure;
  expect(service.request).toHaveBeenCalledTimes(5);
  service.request.mockResolvedValueOnce({ status: 202, body: { retry_after: -1 } });
  await expect(load()).rejects.toThrow("Member index unavailable");
});

test("stale searches cannot publish after permission loss, role deletion, same-user reconnect or cancellation", async () => {
  service.request.mockResolvedValue(result({ member }));
  for (const reason of ["grant", "role", "login", "abort"]) {
    ready();
    const controller = new AbortController();
    const pending = openMemberSearch(id, { ...filters, roles: ["102"] }, 12, true)(0, controller.signal, vi.fn());
    if (reason === "grant") emit("GUILD_MEMBER_UPDATE", { guild_id: id, ...me, roles: [] });
    if (reason === "role") emit("GUILD_ROLE_DELETE", { guild_id: id, role_id: "102" });
    if (reason === "login") ready();
    if (reason === "abort") controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  }
  expect(service.request).toHaveBeenCalledTimes(4);
  expect(getMember(id, member.user.id)).toBeUndefined();
  expect(getUser(member.user.id)).toBeUndefined();
});

test("foreign, inconsistent, repeated and malformed results never enter the directory or replace the account", async () => {
  const valid = result({ member });
  for (const response of [result({ member }, "200"), result({ member: { ...member, guild_id: "200" } }),
    result({ member: { ...member, user_id: ME.id } }), result({ member: { ...member, joined_at: "invalid" } }),
    { status: 200, body: { ...valid.body, members: [{ member }, { member }], total_result_count: 2, page_result_count: 2 } },
    { status: 200, body: { ...valid.body, page_result_count: 7 } }]) {
    service.request.mockResolvedValueOnce(response);
    await expect(load()).rejects.toThrow(/Invalid member/);
  }
  service.request.mockResolvedValueOnce(result({ member: { ...member, user: { ...U.ada, id: ME.id } } }));
  await load();
  expect(getUser(ME.id)?.username).toBe(ME.username);
});

test("a 12-row page spans the endpoint cursor boundary without repeats or cache-dependent omissions", async () => {
  service.request.mockImplementation(request);
  const created = request("POST", "/guilds", null, { name: "Search" }).body as Guild;
  try {
    const server = GUILDS.find((g) => g.id === created.id);
    if (!server) throw new Error("Missing fixture");
    const role = { ...server.roles[0], id: "102", name: "Active", position: 1 };
    server.roles.push(role);
    for (const user of CROWD) server.members.push({ user_id: user.id, roles: [role.id], joined_at: joined });
    emit("READY", { user: ME, auth_session_id_hash: "local", session_id: "local", guilds: [{
      ...created, roles: server.roles, members: [{ user_id: ME.id, roles: [] }],
    }] });
    const search = openMemberSearch(created.id, { ...filters, roles: [role.id], sort: 4 }, 12, true);
    const go = (n: number) => search(n, new AbortController().signal, vi.fn());
    const sorted = CROWD.map((user) => user.id).sort((a, b) => Number(BigInt(a) - BigInt(b)));
    expect((await go(0)).total).toBe(300);
    const page = await go(20);
    expect(page.rows.map((r) => r.member.user.id)).toEqual(sorted.slice(240, 252));
    expect(service.request.mock.calls[1][3] as MemberQuery).toMatchObject({ after: { user_id: sorted[249], guild_joined_at: Date.parse(joined) } });
    expect((await go(19)).rows[11].member.user.id).toBe(sorted[239]);
    expect(service.request).toHaveBeenCalledTimes(2);
    const named = openMemberSearch(created.id, { ...filters, query: `${sorted[271]}, ${sorted[294]}`, sort: 3 }, 25, true);
    expect((await named(0, new AbortController().signal, vi.fn())).rows.map((r) => r.member.user.id)).toEqual([sorted[294], sorted[271]]);
  } finally { request("DELETE", `/guilds/${created.id}`, null, null); }
});
