import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { channelPath, navigate } from "@/router";
import { Permissions as P } from "@/utils/permissions";
import { openModView, useModView } from "@/views/guilds/modView/state";
import { useUIState } from "@/views/uiState";
import { emit, getMember, getUser } from "../index";
import { memberGrants, openMemberReview } from "./modView";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({
  DiscordService: { request },
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));
const guildId = "100", userId = "2";
const me = { id: "1", username: "mod", nsfw_allowed: false };
const author = { id: userId, username: "member" };
const owner = { id: "3", username: "owner" };
const base = P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY;
const role = (id: string, bits: bigint) => ({ id, name: id, permissions: String(bits), position: id === guildId ? 0 : 1 });
function ready(permission = P.MANAGE_GUILD | P.VIEW_AUDIT_LOG) {
  emit("READY", { user: me, users: [author, owner], session_id: "review", auth_session_id_hash: "review", guilds: [{
    id: guildId, name: "Server", owner_id: owner.id, features: [],
    roles: [role(guildId, base), role("101", permission), role("102", P.KICK_MEMBERS | P.VIEW_CHANNEL), role("103", P.ADMINISTRATOR)],
    members: [{ user: me, roles: ["101"] }, { user: author, roles: ["102"] }, { user: owner, roles: [] }],
    channels: [{ id: "104", type: ChannelType.GUILD_TEXT }, { id: "105", type: ChannelType.GUILD_TEXT, nsfw: true },
      { id: "106", type: ChannelType.GUILD_TEXT, permission_overwrites: [{ id: guildId, type: 0, allow: "0", deny: String(P.READ_MESSAGE_HISTORY) }] }],
  }, { id: "200", name: "Other", owner_id: owner.id, roles: [role("200", base)], members: [{ user: me, roles: [] }],
    channels: [{ id: "201", type: ChannelType.GUILD_TEXT }] }] });
}
const review = () => openMemberReview(guildId, userId, () => true);
const hit = { id: "900", channel_id: "104", guild_id: guildId, author, hit: true };
const page = { total_results: 1, messages: [[hit]] };
const tabs = { messages: page, links: { total_results: 0, messages: [] }, media: { total_results: 0, results: [] } };
const entry = { id: "903", action_type: 24, user_id: me.id, target_id: userId, reason: "Update nickname" };
const ok = (body: unknown) => ({ body, status: 200 });
const history = (target = review()) => target.history("messages", 0, 25, new AbortController().signal);

beforeEach(() => { request.mockReset(); ready(); });
afterEach(() => { emit("LOGOUT", null); });

test("Mod View needs a moderation grant even for the audit reader, but not a community server", async () => {
  for (const permission of [P.VIEW_AUDIT_LOG, P.MANAGE_MESSAGES, P.MANAGE_CHANNELS, 0n]) {
    ready(permission);
    expect(review).toThrow(/panel was closed/);
  }
  for (const permission of [P.MANAGE_NICKNAMES, P.KICK_MEMBERS, P.MANAGE_ROLES, P.BAN_MEMBERS, P.MODERATE_MEMBERS]) {
    ready(permission);
    const target = review();
    await expect(target.logs()).rejects.toMatchObject({ name: "AbortError" });
    await expect(target.source(true)).rejects.toMatchObject({ name: "AbortError" });
  }
  expect(request).not.toHaveBeenCalled();
});

test("every effective grant names the actual roles, including everyone, administrator and owner", () => {
  const grants = memberGrants(guildId, userId);
  expect(grants.get("VIEW_CHANNEL")?.roles.map((r) => r.id)).toEqual(["102", guildId]);
  expect(grants.get("KICK_MEMBERS")).toMatchObject({ elevated: true, moderator: true, roles: [{ id: "102" }] });
  expect(grants.has("BAN_MEMBERS")).toBe(false);
  expect(memberGrants(guildId, owner.id).get("BAN_MEMBERS")).toMatchObject({ owner: true, roles: [] });
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user: author, roles: ["103"] });
  expect(memberGrants(guildId, userId).get("BAN_MEMBERS")).toMatchObject({ owner: false, roles: [{ id: "103" }] });
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user: author, roles: ["102"], pending: true });
  expect(memberGrants(guildId, userId).has("KICK_MEMBERS")).toBe(false);
  emit("GUILD_MEMBER_REMOVE", { guild_id: guildId, user: author });
  expect(memberGrants(guildId, userId).size).toBe(0);
});

test("activity tabs are exact per-author searches; contextual messages and unseen users stay out of stores", async () => {
  request.mockResolvedValueOnce(ok({ tabs })).mockResolvedValueOnce(ok({ total_results: 40, messages: [[
    { ...hit, id: "899", author: { id: "4", username: "context" }, hit: false }, { ...hit, author: { ...author, username: "changed" } },
  ]] }));
  const target = review();
  expect(await target.counts()).toEqual({ messages: 1, links: 0, media: 0 });
  const tab = { author_id: [userId], limit: 1, cursor: null };
  expect(request).toHaveBeenCalledWith("POST", "/guilds/100/messages/search/tabs", null, {
    include_nsfw: false, track_exact_total_hits: true, tabs: {
      messages: tab, links: { ...tab, has: ["link"] }, media: { ...tab, attachment_extension: expect.arrayContaining(["jpg", "mp4", "ogg"]) },
    },
  });
  const result = await target.history("links", 25, 25, new AbortController().signal);
  expect(result).toMatchObject({ status: "ok", total: 40, hits: [{ id: hit.id, author: { id: userId } }] });
  expect(request.mock.calls[1][2]).toEqual({ author_id: [userId], has: ["link"], offset: ["25"], limit: ["25"], include_nsfw: ["false"] });
  expect(getUser("4")).toBeUndefined();
  expect(getUser(userId)?.username).toBe(author.username);
});

test("neither counts nor history disclose foreign, restricted, unreadable, or unrelated activity", async () => {
  for (const patch of [{ channel_id: "105" }, { channel_id: "106" }, { channel_id: "201", guild_id: "200" },
    { channel_id: "999" }, { guild_id: "200" }, { author: owner }, { hit: false }]) {
    const invalid = { ...page, messages: [[{ ...hit, ...patch }]] };
    request.mockResolvedValueOnce(ok(invalid)).mockResolvedValueOnce(ok({ tabs: { ...tabs, messages: invalid } }));
    await expect(history()).rejects.toThrow("outside member review");
    await expect(review().counts()).rejects.toThrow("outside member review");
  }
  request.mockResolvedValueOnce({ status: 202, body: { retry_after: 2 } });
  await expect(history()).resolves.toEqual({ status: "indexing", delay: 2000 });
});

test("audit and invite responses must belong to this member, and hidden codes never enter the member cache", async () => {
  const session = review();
  const logs = (entries: unknown[]) => ok({ audit_log_entries: entries, users: [me, author] });
  request.mockResolvedValueOnce(logs([entry]));
  expect(await session.logs()).toMatchObject({ entries: [{ user_id: me.id, target_id: userId, reason: entry.reason }] });
  expect(request.mock.calls[0].slice(0, 3)).toEqual(["GET", "/guilds/100/audit-logs", { target_id: [userId], limit: ["50"] }]);
  for (const entries of [[{ ...entry, target_id: owner.id }], [entry, entry], [{ ...entry, id: "bad" }]]) {
    request.mockResolvedValueOnce(logs(entries));
    await expect(session.logs()).rejects.toThrow();
  }
  const source = { user_id: userId, source_invite_code: "hidden", inviter_id: owner.id };
  request.mockResolvedValueOnce(ok([source])).mockResolvedValueOnce(ok([{ ...source, user_id: owner.id }]));
  expect(await session.source(false)).toEqual({ join_source_type: 5, inviter_id: owner.id });
  await expect(session.source(true)).rejects.toThrow("Invalid join method");
  expect(getMember(guildId, userId)).not.toHaveProperty("source_invite_code");
});

test("a route switch or another sidebar closes the review and rejects its late results", async () => {
  for (const action of [() => navigate(channelPath("200", "201")), () => useUIState.getState().toggleMemberList(),
    () => openModView(guildId, owner.id), () => emit("CONNECTION_CLOSED", {})]) {
    navigate(channelPath(guildId, "104"));
    openModView(guildId, userId);
    const target = useModView.getState().target;
    if (!target) throw new Error("Review not opened");
    request.mockResolvedValueOnce(ok(page));
    const pending = history(target.review);
    action();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(useModView.getState().target?.review.userId).not.toBe(userId);
  }
});

test("in-flight reads stop on guild, moderator, individual section or login revocation", async () => {
  for (const reason of ["guild", "roles", "sections", "login"]) {
    ready();
    const session = review();
    request.mockResolvedValueOnce(ok({ audit_log_entries: [entry], users: [] })).mockResolvedValueOnce(ok([{ user_id: userId, source_invite_code: "stale" }]));
    const audit = session.logs(), source = session.source(true);
    if (reason === "guild") emit("GUILD_DELETE", { id: guildId, unavailable: true });
    if (reason === "roles") emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user: me, roles: [] });
    if (reason === "sections") emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: role("101", P.KICK_MEMBERS) });
    if (reason === "login") ready();
    await expect(audit).rejects.toMatchObject({ name: "AbortError" });
    await expect(source).rejects.toThrow();
  }
});
