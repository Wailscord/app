import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type PermissionOverwrite } from "@/discord/types";
import { Permissions as P, STAGE_MODERATOR } from "@/utils/permissions";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { can } from "../permission";
import { APP_REQUIRED, categoryOverwrites, emptyOverwrite, MANAGE_PERMISSIONS, syncedWithCategory } from "./overwritePolicy";
import { addPermissionTarget, overwriteChannel, removePermissionTarget, saveOverwrite, syncCategoryPermissions } from "./overwrites";
import { privatePanelSession } from "./privatePanelSession";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const guild = "100", actor = "101", owner = "102";
const everyone = emptyOverwrite(guild), role = emptyOverwrite("103"), member = emptyOverwrite("104", 1);
const category = { id: "200", guild_id: guild, type: ChannelType.GUILD_CATEGORY, name: "Projects" };
const room = { id: "201", guild_id: guild, type: ChannelType.GUILD_TEXT, name: "launch", parent_id: category.id };
const stage = { ...room, id: "202", type: ChannelType.GUILD_STAGE_VOICE };
const thread = { ...room, id: "203", type: ChannelType.PUBLIC_THREAD, parent_id: room.id };
const manager = { id: "105", position: 2, permissions: String(MANAGE_PERMISSIONS | P.SEND_MESSAGES | P.CONNECT) };
const challenge = { status: 403, body: { code: 60003, mfa: { ticket: "fixture", methods: [{ type: "totp" }] } } };

function ready(grants = manager.permissions, features: string[] = []) {
  emit("READY", { user: { id: actor, username: "Editor", discriminator: "0", avatar: null }, auth_session_id_hash: "fixture", session_id: "gateway",
    guilds: [{ id: guild, name: "Test", joined_at: "2026-01-01", owner_id: owner, features, channels: [room, category, stage], threads: [thread],
      roles: [{ id: guild, position: 0, permissions: "0" }, { id: role.id, position: 1, permissions: "0" }, { ...manager, permissions: grants }],
      members: [{ user_id: actor, roles: [manager.id] }, { user_id: member.id, roles: [] }] }] });
}

function review(sourceId = room.id) {
  const channel = overwriteChannel(sourceId);
  assert.isDefined(channel);
  return { sourceId, channel, session: privatePanelSession(() => true) };
}

function rules(channel: Channel, ...permission_overwrites: PermissionOverwrite[]) {
  const updated = { ...channel, permission_overwrites };
  emit("CHANNEL_UPDATE", updated);
  return updated;
}

beforeEach(() => {
  native.request.mockResolvedValue({ status: 204, body: null });
  ready();
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("a private channel keeps its non-admin editor and retries only the failed everyone PUT", async () => {
  const snapshot = review(thread.id);
  native.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 403, body: {} });
  const save = () => saveOverwrite(thread.id, everyone, { VIEW_CHANNEL: "deny" }, snapshot);
  await expect(save()).rejects.toThrow();
  expect(native.request.mock.calls).toEqual([
    ["PUT", "/channels/201/permissions/101", null, { type: 1, allow: "1024", deny: "0" }],
    ["PUT", "/channels/201/permissions/100", null, { type: 0, allow: "0", deny: "1024" }],
  ]);
  await save();
  expect(native.request.mock.calls.slice(2)).toEqual([["PUT", "/channels/201/permissions/100", null, { type: 0, allow: "0", deny: "1024" }]]);
  expect(can(MANAGE_PERMISSIONS, getChannel(room.id))).toBe(true);
  expect(getChannel(thread.id)?.permission_overwrites).toBeUndefined();
});

test("a server guide task prevents making the channel private before any grant is sent", async () => {
  ready(manager.permissions, ["COMMUNITY", "GUILD_ONBOARDING", "GUILD_SERVER_GUIDE"]);
  native.request.mockResolvedValueOnce({ status: 200, body: { guild_id: guild, enabled: true,
    new_member_actions: [{ channel_id: room.id, title: "Start", description: "Start", action_type: 0 }] } });
  await expect(saveOverwrite(room.id, everyone, { VIEW_CHANNEL: "deny" }, review())).rejects.toThrow(/private/i);
  expect(native.request.mock.calls).toEqual([["GET", "/guilds/100/new-member-welcome", null, undefined]]);
});

test("only a stage moderator can grant or remove the set, retaining unrelated allows and denies", async () => {
  await expect(addPermissionTarget(review(stage.id), role, "moderator")).rejects.toThrow();
  expect(native.request).not.toHaveBeenCalled();
  ready(String(BigInt(manager.permissions) | STAGE_MODERATOR));
  const previous = { ...role, allow: String(P.VIEW_CHANNEL), deny: String(P.SEND_MESSAGES | P.MUTE_MEMBERS) };
  rules(stage, previous);
  await addPermissionTarget(review(stage.id), role, "moderator");
  const granted = { ...role, allow: String(P.VIEW_CHANNEL | STAGE_MODERATOR), deny: String(P.SEND_MESSAGES) };
  expect(getChannel(stage.id)?.permission_overwrites).toEqual([granted]);
  await removePermissionTarget(review(stage.id), granted, "moderator");
  expect(getChannel(stage.id)?.permission_overwrites).toEqual([{ ...previous, deny: String(P.SEND_MESSAGES) }]);
  await addPermissionTarget(review(stage.id), member, "moderator");
  await removePermissionTarget(review(stage.id), { ...member, allow: String(STAGE_MODERATOR) }, "moderator");
  expect(native.request).toHaveBeenLastCalledWith("DELETE", "/channels/202/permissions/104", null, undefined);
});

test("advanced addition creates a neutral target; stale removal and removing everyone are forbidden", async () => {
  await addPermissionTarget(review(), member, "advanced");
  expect(getChannel(room.id)?.permission_overwrites).toEqual([member]);
  const snapshot = review();
  const updated = rules(room, { ...member, deny: String(P.SEND_MESSAGES) }, everyone);
  await expect(removePermissionTarget(snapshot, member, "advanced")).rejects.toThrow();
  await expect(removePermissionTarget(review(), everyone, "advanced")).rejects.toThrow();
  expect(native.request.mock.calls).toEqual([["PUT", "/channels/201/permissions/104", null, { type: 1, allow: "0", deny: "0" }]]);
  expect(getChannel(room.id)?.permission_overwrites).toEqual(updated.permission_overwrites);
});

test("category sync normalizes everyone and ordering, retaining required app permissions", () => {
  const parent = { ...category, permission_overwrites: [role, { ...member, deny: String(P.SEND_MESSAGES | P.CONNECT) }] };
  const bot = { ...member, allow: String(APP_REQUIRED), deny: String(P.CONNECT) };
  const child = { ...room, type: ChannelType.GUILD_APP, application_id: member.id, permission_overwrites: [bot, everyone, role] };
  expect(syncedWithCategory(child, parent, member.id)).toBe(true);
  expect(syncedWithCategory({ ...child, permission_overwrites: [role, member] }, parent, member.id)).toBe(false);
  expect(categoryOverwrites(parent, member.id)).toEqual([role, bot, everyone]);
});

test("category resync requires both grants and the exact reviewed parent and child, then only patches the parent of a thread", async () => {
  const child = rules(room, { ...member, deny: String(P.SEND_MESSAGES) });
  const snapshot = review(thread.id);
  const blocked = rules(category, { ...everyone, deny: String(P.MANAGE_ROLES) });
  await expect(syncCategoryPermissions(snapshot, blocked)).rejects.toThrow();
  const parent = rules(category, { ...role, allow: String(P.CONNECT) });
  await expect(syncCategoryPermissions(snapshot, category)).rejects.toThrow();
  rules(room, { ...member, allow: String(P.SEND_MESSAGES) });
  await expect(syncCategoryPermissions(snapshot, parent)).rejects.toThrow();
  rules(room, ...child.permission_overwrites);
  expect(native.request).not.toHaveBeenCalled();
  const expected = [...parent.permission_overwrites, everyone];
  native.request.mockResolvedValueOnce({ status: 200, body: { ...room, permission_overwrites: expected } });
  await syncCategoryPermissions(review(thread.id), parent);
  expect(native.request.mock.calls).toEqual([["PATCH", "/channels/201", null, { permission_overwrites: expected }]]);
  expect(getChannel(room.id)?.permission_overwrites).toEqual(expected);
  expect(getChannel(thread.id)?.permission_overwrites).toBeUndefined();
});

test("resync cannot erase a higher role's entry, copy unheld permissions, or lock the editor out", async () => {
  rules(room, { ...emptyOverwrite(manager.id), allow: String(P.VIEW_CHANNEL) });
  await expect(syncCategoryPermissions(review(), category)).rejects.toThrow();
  rules(room);
  const privileged = rules(category, { ...role, allow: String(P.MANAGE_CHANNELS) });
  await expect(syncCategoryPermissions(review(), privileged)).rejects.toThrow();
  const privateParent = rules(category, { ...everyone, deny: String(P.VIEW_CHANNEL) }, { ...emptyOverwrite(actor, 1), allow: String(P.VIEW_CHANNEL) });
  await expect(syncCategoryPermissions(review(), privateParent)).rejects.toThrow();
  expect(native.request).not.toHaveBeenCalled();
});

test("app-bot minimum grants are immutable without freezing unrelated settings", async () => {
  const app = { ...room, type: ChannelType.GUILD_APP, application_id: member.id };
  const bot = { ...member, allow: String(APP_REQUIRED) };
  rules(app, bot);
  await expect(removePermissionTarget(review(), bot, "advanced")).rejects.toThrow();
  await expect(saveOverwrite(app.id, bot, { VIEW_CHANNEL: "deny" }, review())).rejects.toThrow();
  expect(native.request).not.toHaveBeenCalled();
  ready(String(BigInt(manager.permissions) | P.SEND_POLLS));
  rules(app, bot);
  await saveOverwrite(app.id, bot, { SEND_POLLS: "deny" }, review());
  expect(getChannel(app.id)?.permission_overwrites).toEqual([{ ...bot, deny: String(P.SEND_POLLS) }]);
});

test("a re-login or grant loss during MFA cannot authorize a permission change", async () => {
  const snapshot = review();
  ready();
  await expect(addPermissionTarget(snapshot, role, "access")).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).not.toHaveBeenCalled();
  native.request.mockResolvedValueOnce(challenge);
  prompt.mockImplementationOnce((_challenge, retry) => {
    rules(room, { ...everyone, deny: String(P.MANAGE_ROLES) });
    return retry({ ticket: "fixture", mfa_type: "totp", data: "fixture" });
  });
  await expect(saveOverwrite(room.id, role, { SEND_MESSAGES: "deny" }, review())).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
  expect(getChannel(room.id)?.permission_overwrites).toEqual([{ ...everyone, deny: String(P.MANAGE_ROLES) }]);
});

test("resync rechecks the category after MFA and never replaces a newer channel update", async () => {
  const parent = rules(category, { ...role, deny: String(P.SEND_MESSAGES) });
  native.request.mockResolvedValueOnce(challenge);
  prompt.mockImplementationOnce((_challenge, retry) => {
    rules(category, { ...role, allow: String(P.SEND_MESSAGES) });
    return retry({ ticket: "fixture", mfa_type: "totp", data: "fixture" });
  });
  await expect(syncCategoryPermissions(review(), parent)).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
  rules(category, ...parent.permission_overwrites);
  native.request.mockResolvedValueOnce({ status: 200, body: { ...room, permission_overwrites: parent.permission_overwrites } });
  const request = syncCategoryPermissions(review(), parent);
  const latest = rules(room, { ...member, allow: String(P.VIEW_CHANNEL) });
  await request;
  expect(getChannel(room.id)?.permission_overwrites).toEqual(latest.permission_overwrites);
});
