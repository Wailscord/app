import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { launcherCommandAllowed } from "@/discord/launcherCommands";
import { ChannelType } from "@/discord/types";
import { channelPath, getRoute, navigate } from "@/router";
import { Permissions as P } from "@/utils/permissions";
import { launcherAccess } from "@/views/composer/launcherCommands";
import { moderationRights } from "@/views/profile/perms";
import { canReadHistory, channelBarrier, isChannelListed } from "../channelAccess";
import { emit, getChannel, getGuild, getMember } from "../index";
import { canViewCommunity } from "../guildPages";
import { beginGuildSpaceEdit, canEditGuildSpace, guildSpaceEntry } from "../guildSpace";
import { can, computePermissions, previewableRoles } from "../permission";
import { getRolePreview } from "../rolePreview";
import { sendMessage } from "./messages";
import { previewNewcomer, previewShop, startRolePreview, stopRolePreview, togglePreviewRole } from "./rolePreview";
import { getRoleAccess, saveRole } from "./roles";

const service = vi.hoisted(() => ({ sendMessage: vi.fn(), request: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

const guild = "100", actor = "1", other = "2";
const manage = P.MANAGE_GUILD | P.MANAGE_ROLES;
const read = P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY;
const chat = P.SEND_MESSAGES | P.USE_APPLICATION_COMMANDS;
const role = (id: string, position: number, bits = 0n) => ({
  id, name: id, permissions: String(bits), position, managed: false, color: 0, hoist: false, mentionable: false,
});
const overwrite = (id: string, allow: bigint, deny = 0n) => ({ id, type: id === actor ? 1 : 0, allow: String(allow), deny: String(deny) });
const text = (id: string, ...permission_overwrites: ReturnType<typeof overwrite>[]) => ({ id, name: id, type: ChannelType.GUILD_TEXT, permission_overwrites });
function channel(id: string) {
  const value = getChannel(id);
  assert(value);
  return value;
}
function ready(bits = manage | chat | P.MANAGE_THREADS, owner = false, base = read) {
  emit("READY", { user: { id: actor, username: "me" }, auth_session_id_hash: "preview", session_id: "preview", guilds: [{
    id: guild, name: "Server", owner_id: owner ? actor : "3", features: [],
    roles: [role(guild, 0, base), role("101", 1, chat), role("102", 2, P.BAN_MEMBERS), role("103", 3, P.ADMINISTRATOR),
      role("109", 4), role("110", 4, bits), role("111", 4), role("112", 5)],
    members: [{ user_id: actor, roles: ["110"] }, { user_id: other, roles: ["102"] }],
    channels: [text("120"), text("121", overwrite(guild, 0n, P.VIEW_CHANNEL), overwrite("110", P.VIEW_CHANNEL), overwrite("102", P.VIEW_CHANNEL)),
      text("122", overwrite(guild, 0n, P.VIEW_CHANNEL), overwrite("102", P.VIEW_CHANNEL)),
      text("123", overwrite("102", 0n, P.READ_MESSAGE_HISTORY), overwrite("101", P.READ_MESSAGE_HISTORY)),
      text("124", overwrite(actor, 0n, P.SEND_MESSAGES)), text("125", overwrite(actor, P.SEND_MESSAGES))],
    threads: [{ id: "130", type: ChannelType.PRIVATE_THREAD, parent_id: "120" }],
  }, { id: "200", name: "Other", owner_id: actor, roles: [role("200", 0)], members: [{ user_id: actor, roles: [] }], channels: [text("201")] }],
  private_channels: [{ id: "310", type: ChannelType.DM, recipient_ids: [other] }] });
  navigate(channelPath(guild, "120"));
}

beforeEach(() => { vi.clearAllMocks(); ready(); });
afterEach(() => { emit("LOGOUT", null); });

test("seller preview limits simulated roles to tiers and exits the store on permission loss", () => {
  ready(P.ADMINISTRATOR);
  emit("GUILD_UPDATE", { id: guild, features: ["ROLE_SUBSCRIPTIONS_ENABLED", "CREATOR_MONETIZABLE"] });
  emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: { ...role("101", 1, chat), tags: { subscription_listing_id: "77" } } });
  expect(previewShop(guild, { section: "subscriptions", settings: {}, products: [],
    roles: { groups: [], settings: {}, trials: [], subscriptions: [], restrictions: [] } })).toBe(true);
  expect(getRoute()).toEqual({ name: "role-subscriptions", guildId: guild });
  togglePreviewRole(guild, "102");
  togglePreviewRole(guild, "101");
  expect(getRolePreview(guild)?.roleIds).toEqual(["101"]);
  expect(getMember(guild, actor)?.roles).toEqual(["110"]);
  emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: role("110", 4, manage) });
  expect(getRolePreview(guild)).toBeUndefined();
  expect(getRoute()).toMatchObject({ name: "channel", guildId: guild });
  expect(service.request).not.toHaveBeenCalled();
});

test("newcomer preview intersects roles, scopes default channels and never changes the member", () => {
  const selected = new Set(["101", "112"]);
  const newcomer = { channelIds: new Set(["120", "121", "122"]) };
  expect(previewNewcomer(guild, selected, newcomer)).toBe(false);
  emit("GUILD_UPDATE", { id: guild, features: ["COMMUNITY"] });
  expect(previewNewcomer(guild, selected, { ...newcomer, guide: { guild_id: "200", enabled: true } })).toBe(false);
  expect(previewNewcomer(guild, selected, newcomer)).toBe(true);
  expect(getRolePreview(guild)?.roleIds).toEqual(["101"]);
  expect(getMember(guild, actor)?.roles).toEqual(["110"]);
  expect(isChannelListed(channel("120"))).toBe(true);
  expect(isChannelListed(channel("121"))).toBe(false);
  expect(isChannelListed(channel("122"))).toBe(false);
  expect(isChannelListed(channel("125"))).toBe(false);
  expect(service.request).not.toHaveBeenCalled();
  stopRolePreview(guild);
  expect(isChannelListed(channel("125"))).toBe(true);
});
test("an unpublished guide exists only during newcomer preview, not ordinary role preview or after permission loss", () => {
  emit("GUILD_UPDATE", { id: guild, features: ["COMMUNITY"] });
  const options = { channelIds: new Set<string>(), guide: { guild_id: guild, enabled: false } };
  expect(startRolePreview(guild, guild)).toBe(true);
  expect(canViewCommunity(guild, "@home")).toBe(false);
  stopRolePreview(guild);
  expect(previewNewcomer(guild, new Set(), options)).toBe(true);
  expect(canViewCommunity(guild, "@home")).toBe(true);
  expect(canViewCommunity(guild, "customize-community")).toBe(false);
  expect(canViewCommunity(guild, "channel-browser")).toBe(false);
  emit("GUILD_UPDATE", { id: guild, features: [] });
  expect(getRolePreview(guild)).toBeUndefined();
  expect(canViewCommunity(guild, "@home")).toBe(false);
});

test("requires both real grants and applies descending rank and ascending snowflake ties", () => {
  expect(previewableRoles(guild).map((r) => r.id)).toEqual(["110", "111", "103", "102", "101", guild]);
  for (const id of ["109", "112", "999"]) expect(startRolePreview(guild, id)).toBe(false);
  expect(startRolePreview(guild, "110")).toBe(true);
  for (const mask of [P.MANAGE_ROLES, P.MANAGE_GUILD]) {
    ready(mask);
    expect(startRolePreview(guild, guild)).toBe(false);
  }
  ready(0n, true);
  expect(startRolePreview(guild, "112")).toBe(true);
  expect(can(P.MANAGE_GUILD, getGuild(guild))).toBe(false);
  expect(moderationRights(guild, other)).toMatchObject({ isOwner: false, myTopRole: 5, ban: false });
  emit("GUILD_UPDATE", { id: guild, mfa_level: 1 });
  expect(getRolePreview(guild)).toBeUndefined();
  expect(startRolePreview(guild, guild)).toBe(false);
});

test("only the viewer changes, and neither an allow nor simulated administrator can unlock a channel", () => {
  const member = getMember(guild, actor);
  const server = getGuild(guild);
  assert(server);
  const actual = computePermissions(server);
  const theirs = computePermissions(server, other);
  expect(startRolePreview(guild, "102")).toBe(true);
  expect(isChannelListed(channel("121"))).toBe(true);
  expect(isChannelListed(channel("122"))).toBe(false);
  expect(can(P.BAN_MEMBERS, getGuild(guild))).toBe(false);
  expect(canReadHistory(channel("123"))).toBe(false);
  expect(canReadHistory(channel("130"))).toBe(false);
  togglePreviewRole(guild, "101");
  expect(canReadHistory(channel("123"))).toBe(true);
  expect(can(P.SEND_MESSAGES, channel("124"))).toBe(false);
  expect(can(P.SEND_MESSAGES, channel("120"))).toBe(true);
  togglePreviewRole(guild, "103");
  expect(computePermissions(server)).toBe(actual);
  expect(getRoleAccess(guild)?.canEdit(role("103", 3))).toBe(false);
  expect(getRoleAccess(guild)?.canEdit(role("101", 1))).toBe(true);
  expect(channelBarrier(channel("122"), guild)).toBe("denied");
  expect(computePermissions(server, other)).toBe(theirs);
  expect(getMember(guild, actor)).toBe(member);
  expect(member?.roles).toEqual(["110"]);
  expect(can(P.ADMINISTRATOR, channel("201"))).toBe(true);
  expect(channelBarrier(channel("310"), null)).toBeUndefined();
});

test("changing roles moves off a hidden channel, keeps member overwrites, and rejects stale sends and role edits", async () => {
  navigate(channelPath(guild, "121"));
  startRolePreview(guild, "102");
  expect(getRoute()).toMatchObject({ channelId: "121" });
  togglePreviewRole(guild, "102");
  togglePreviewRole(guild, guild);
  togglePreviewRole(guild, "109");
  expect(getRoute()).toMatchObject({ channelId: "120" });
  expect(getRolePreview(guild)?.roleIds).toEqual([]);
  expect(can(P.SEND_MESSAGES, channel("125"))).toBe(true);
  expect(can(P.SEND_MESSAGES, channel("120"))).toBe(false);
  await expect(sendMessage("120", "stale draft")).rejects.toMatchObject({ status: 403 });
  await expect(saveRole(guild, "101", { name: "No" })).rejects.toThrow();
  expect(service.sendMessage).not.toHaveBeenCalled();
  expect(service.request).not.toHaveBeenCalled();
  stopRolePreview(guild);
  expect(can(P.SEND_MESSAGES, channel("120"))).toBe(true);
  expect(isChannelListed(channel("121"))).toBe(true);
  expect(canReadHistory(channel("130"))).toBe(true);
});

test("an empty server does not show the previous channel, and disable restores its landing page", () => {
  ready(0n, true, 0n);
  startRolePreview(guild, guild);
  expect(getRoute()).toMatchObject({ guildId: guild, channelId: null });
  stopRolePreview(guild);
  expect(getRoute()).toMatchObject({ guildId: guild, channelId: "120" });
});

test("a command must pass the real user's overrides and the simulated roles without personal overrides", () => {
  const app = { id: "200", name: "Paint", icon: null };
  const root = { application_id: app.id, id: "201", type: 1, version: "2", integration_types: [0], name: "test", description: "Test", default_member_permissions: "0" };
  const allowed = (roles: Record<string, boolean>, user?: boolean) => {
    const access = launcherAccess("120");
    assert(access);
    return launcherCommandAllowed({ ...root, permissions: { roles, user } }, app, access, true, false);
  };
  expect(allowed({}, true)).toBe(true);
  startRolePreview(guild, "101");
  expect(allowed({}, true)).toBe(false);
  expect(allowed({ 101: true })).toBe(false);
  expect(allowed({ 101: true }, false)).toBe(false);
  expect(allowed({ 110: true, 101: true })).toBe(true);
  ready(P.ADMINISTRATOR);
  startRolePreview(guild, "101");
  expect(allowed({ 101: true })).toBe(true);
  expect(allowed({ 110: true })).toBe(false);
});

test("a hidden management draft survives unrelated gateway updates but not real revocation", () => {
  const entry = guildSpaceEntry(guild);
  entry.space = { guild_id: guild, channel_id: "120", header: { custom_banner_hash: null }, widgets: [] };
  beginGuildSpaceEdit(guild);
  const draft = entry.draft;
  assert(draft);
  startRolePreview(guild, guild);
  expect(canEditGuildSpace(guild)).toBe(false);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild, user_id: other, roles: [] });
  expect(entry.draft).toBe(draft);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild, user_id: actor, roles: [] });
  expect(entry.draft).toBeUndefined();
});

test("losing an overwrite while viewing roles takes the viewer back to an accessible channel", () => {
  startRolePreview(guild, "102");
  navigate(channelPath(guild, "121"));
  emit("CHANNEL_UPDATE", { id: "121", guild_id: guild, permission_overwrites: [overwrite(guild, 0n, P.VIEW_CHANNEL), overwrite("110", P.VIEW_CHANNEL)] });
  expect(getRoute()).toMatchObject({ guildId: guild, channelId: "120" });
  expect(getRolePreview(guild)?.roleIds).toEqual(["102"]);
});

test("rank changes and deleted roles shrink the selection, and losing membership or session ends preview", () => {
  startRolePreview(guild, "101");
  togglePreviewRole(guild, "102");
  emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: role("102", 6) });
  expect(getRolePreview(guild)?.roleIds).toEqual(["101"]);
  emit("GUILD_ROLE_DELETE", { guild_id: guild, role_id: "101" });
  expect(getRolePreview(guild)?.roleIds).toEqual([]);
  expect(can(P.SEND_MESSAGES, channel("120"))).toBe(false);
  for (const [type, data] of [
    ["GUILD_MEMBER_UPDATE", { guild_id: guild, user_id: actor, roles: [] }],
    ["GUILD_MEMBER_REMOVE", { guild_id: guild, user: { id: actor } }],
    ["GUILD_DELETE", { id: guild, unavailable: true }],
    ["AUTH_SESSION_CHANGE", { auth_session_id_hash: "next" }],
    ["CONNECTION_CLOSED", {}], ["LOGOUT", null],
  ] as const) {
    ready();
    expect(startRolePreview(guild, "102")).toBe(true);
    emit(type, data);
    expect(getRolePreview(guild), type).toBeUndefined();
  }
});
