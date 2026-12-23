import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type PermissionOverwrite } from "@/discord/types";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions as P } from "@/utils/permissions";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { can, computePermissions } from "../permission";
import { createGuildChannel, deleteChannel } from "./channels";
import { createGuild } from "./guilds";
import { overwriteChannel, saveOverwrite } from "./overwrites";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service }));

const guild = "100";
const room = { id: "200", type: ChannelType.GUILD_TEXT, guild_id: guild };
const thread = { id: "201", type: ChannelType.PUBLIC_THREAD, guild_id: guild, parent_id: room.id };
const everyone = { id: guild, type: 0 } as const;
const role = { id: "101", type: 0 } as const;
const member = { id: "301", type: 1 } as const;
const manager = { id: "102", position: 2, permissions: String(P.MANAGE_ROLES) };

beforeEach(() => {
  service.request.mockReset().mockResolvedValue({ status: 204, body: null });
  emit("READY", { user: ME, guilds: [{ id: guild, owner_id: "304", channels: [room], threads: [thread], roles: [
    { id: guild, position: 0, permissions: String(P.VIEW_CHANNEL | P.SEND_MESSAGES | P.PIN_MESSAGES | P.CONNECT) },
    { id: role.id, position: 1, permissions: "0" }, manager, { id: "103", position: 3, permissions: "0" },
    { id: "104", position: 1, permissions: "0", managed: true },
  ], members: [
    { user_id: ME.id, roles: [manager.id] }, { user_id: member.id, roles: [role.id] },
    { user_id: "302", roles: [manager.id] }, { user_id: "303", roles: ["103"] }, { user_id: "304", roles: [] },
  ] }] });
});
afterEach(() => { emit("READY", { user: ME, guilds: [] }); });

test("Manage Roles alone edits the parent of a thread, preserving unexposed bits and other targets", async () => {
  const high = 1n << 61n;
  const other = { ...member, allow: "0", deny: "1024" };
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [other, { ...role, allow: String(high | P.SEND_MESSAGES), deny: "8192" }] });
  await saveOverwrite(thread.id, role, { SEND_MESSAGES: "deny", PIN_MESSAGES: "allow" });
  const allow = String(high | P.PIN_MESSAGES);
  expect(service.request).toHaveBeenCalledWith("PUT", "/channels/200/permissions/101", null, { type: 0, allow, deny: "10240" });
  expect(getChannel(room.id)?.permission_overwrites).toEqual([other, { ...role, allow, deny: "10240" }]);
  expect(getChannel(thread.id)?.permission_overwrites).toBeUndefined();
  await saveOverwrite(thread.id, role, { SEND_MESSAGES: "neutral" });
  expect(getChannel(room.id)?.permission_overwrites).toEqual([other, { ...role, allow, deny: "8192" }]);
  await expect(saveOverwrite(room.id, role, null)).rejects.toThrow(/permission/i);
});

test("publisher grants inherit through a thread, not voice chat, and cannot be changed after revocation", async () => {
  const hash = murmurhash3("2026-03_guild_official_messages");
  const voice = { ...room, id: "202", type: ChannelType.GUILD_VOICE };
  const stage = { ...voice, id: "203", type: ChannelType.GUILD_STAGE_VOICE };
  const bit = P.MANAGE_OFFICIAL_MESSAGES;
  const grant = { MANAGE_OFFICIAL_MESSAGES: "allow" } as const;
  emit("READY", { user: ME, apex_experiments: { assignments: { 1: { [ME.id]: { assignments: [[hash, 1, 1]] } } } },
    guilds: [{ id: guild, owner_id: ME.id, features: ["VERIFIED"], channels: [room, voice, stage], threads: [thread],
      roles: [{ id: guild, position: 0, permissions: String(P.VIEW_CHANNEL) }, { ...role, position: 1, permissions: "0" }],
      members: [{ user_id: ME.id, roles: [] }, { user_id: member.id, roles: [role.id] }] }] });
  for (const channel of [stage, voice]) {
    await expect(saveOverwrite(channel.id, role, grant)).rejects.toThrow(/permission/i);
    await expect(saveOverwrite(channel.id, role, { PIN_MESSAGES: "allow" })).rejects.toThrow(/permission/i);
  }
  expect(service.request).not.toHaveBeenCalled();
  await saveOverwrite(thread.id, role, grant);
  expect(service.request).toHaveBeenLastCalledWith("PUT", "/channels/200/permissions/101", null, { type: 0, allow: String(bit), deny: "0" });
  expect(computePermissions(thread, member.id) & bit).toBe(bit);
  await saveOverwrite(room.id, member, { MANAGE_OFFICIAL_MESSAGES: "deny" });
  expect(computePermissions(thread, member.id) & bit).toBe(0n);
  emit("GUILD_UPDATE", { id: guild, features: [] });
  await expect(saveOverwrite(room.id, role, { MANAGE_OFFICIAL_MESSAGES: "neutral" })).rejects.toThrow(/permission/i);
  await saveOverwrite(room.id, role, { PIN_MESSAGES: "allow" });
  expect(getChannel(room.id)?.permission_overwrites).toContainEqual({ ...role, allow: String(bit | P.PIN_MESSAGES), deny: "0" });
});

test("only Community categories can change Stage requests and an existing Stage cannot be given ordinary voice permissions", async () => {
  const category = { ...room, id: "202", type: ChannelType.GUILD_CATEGORY };
  const stage = { ...room, id: "203", type: ChannelType.GUILD_STAGE_VOICE };
  emit("CHANNEL_CREATE", category);
  emit("CHANNEL_CREATE", stage);
  emit("GUILD_UPDATE", { id: guild, owner_id: ME.id, features: [], max_stage_video_channel_users: 0 });
  const request = { REQUEST_TO_SPEAK: "allow" } as const;
  await expect(saveOverwrite(category.id, role, request)).rejects.toThrow(/permission/i);
  emit("GUILD_UPDATE", { id: guild, features: ["COMMUNITY"] });
  for (const flag of ["REQUEST_TO_SPEAK", "MANAGE_WEBHOOKS", "SPEAK", "STREAM", "USE_VAD", "USE_EMBEDDED_ACTIVITIES", "DEAFEN_MEMBERS"]) {
    await expect(saveOverwrite(stage.id, role, { [flag]: "allow" })).rejects.toThrow(/permission/i);
  }
  expect(service.request).not.toHaveBeenCalled();
  await saveOverwrite(category.id, role, request);
  emit("GUILD_UPDATE", { id: guild, features: [], max_stage_video_channel_users: 50 });
  await expect(saveOverwrite(category.id, role, { REQUEST_TO_SPEAK: "neutral" })).rejects.toThrow(/permission/i);
  await saveOverwrite(category.id, role, { MOVE_MEMBERS: "deny" });
  expect(getChannel(category.id)?.permission_overwrites).toEqual([{ ...role, allow: String(P.REQUEST_TO_SPEAK), deny: String(P.MOVE_MEMBERS) }]);
  await saveOverwrite(stage.id, role, { STREAM: "allow", MENTION_EVERYONE: "deny" });
  emit("GUILD_UPDATE", { id: guild, max_stage_video_channel_users: 0 });
  await expect(saveOverwrite(stage.id, role, { STREAM: "deny" })).rejects.toThrow(/permission/i);
  await saveOverwrite(stage.id, role, { CONNECT: "allow" });
  expect(getChannel(stage.id)?.permission_overwrites).toEqual([{ ...role, allow: String(P.STREAM | P.CONNECT), deny: String(P.MENTION_EVERYONE) }]);
});

test("thread voice needs a guild assignment and soundmoji only adds external sounds to text chat", async () => {
  const voice = murmurhash3("2022-07_voice_in_threads");
  const sound = murmurhash3("2026-03-soundmoji-rendering");
  const forum = { ...room, id: "204", type: ChannelType.GUILD_FORUM };
  const news = { ...room, id: "205", type: ChannelType.GUILD_ANNOUNCEMENT };
  emit("READY", { user: ME, apex_experiments: { assignments: { 1: { [ME.id]: { assignments: [[voice, 0, 8], [sound, 1]] } } } },
    guilds: [{ id: guild, owner_id: ME.id, channels: [room, news, forum], threads: [thread], experiments: { assignments: [[voice, 1]] },
      roles: [{ id: guild, position: 0, permissions: String(P.VIEW_CHANNEL) }, { ...role, position: 1, permissions: "0" }],
      members: [{ user_id: ME.id, roles: [] }] }] });
  await saveOverwrite(thread.id, role, { CONNECT: "allow" });
  await saveOverwrite(forum.id, role, { STREAM: "deny" });
  await expect(saveOverwrite(news.id, role, { CONNECT: "allow" })).rejects.toThrow(/permission/i);
  await saveOverwrite(news.id, role, { USE_EXTERNAL_SOUNDS: "allow" });
  expect(getChannel(news.id)?.permission_overwrites).toEqual([{ ...role, allow: String(P.USE_EXTERNAL_SOUNDS), deny: "0" }]);
  expect(getChannel(room.id)?.permission_overwrites).toEqual([{ ...role, allow: String(P.CONNECT), deny: "0" }]);
  expect(getChannel(forum.id)?.permission_overwrites).toEqual([{ ...role, allow: "0", deny: String(P.STREAM) }]);
});

test("member overrides take precedence over a role, and removal restores the role rule", async () => {
  await saveOverwrite(room.id, role, { SEND_MESSAGES: "deny" });
  await saveOverwrite(room.id, member, { SEND_MESSAGES: "allow" });
  const allowed = getChannel(room.id);
  assert.isDefined(allowed);
  expect(computePermissions(allowed, member.id) & P.SEND_MESSAGES).toBe(P.SEND_MESSAGES);
  expect(getChannel(room.id)?.permission_overwrites?.find((o) => o.id === member.id)).toMatchObject({ type: 1, allow: "2048" });
  await saveOverwrite(room.id, member, null);
  const denied = getChannel(room.id);
  assert.isDefined(denied);
  expect(computePermissions(denied, member.id) & P.SEND_MESSAGES).toBe(0n);
  expect(service.request).toHaveBeenLastCalledWith("DELETE", "/channels/200/permissions/301", null, undefined);
  expect(getChannel(room.id)?.permission_overwrites).toEqual([{ ...role, allow: "0", deny: "2048" }]);
});

test("does not write to peers, higher roles, integrations, unknown targets, self or owner", async () => {
  for (const id of ["102", "103", "104", "999"]) {
    await expect(saveOverwrite(room.id, { type: 0, id }, { SEND_MESSAGES: "deny" })).rejects.toThrow(/permission/i);
  }
  for (const id of [ME.id, "302", "303", "304", "999"]) {
    await expect(saveOverwrite(room.id, { type: 1, id }, { SEND_MESSAGES: "deny" })).rejects.toThrow(/permission/i);
  }
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild, user_id: member.id, roles: [manager.id] });
  await expect(saveOverwrite(room.id, member, { SEND_MESSAGES: "deny" })).rejects.toThrow(/permission/i);
  expect(service.request).not.toHaveBeenCalled();
});

test("does not grant unavailable bits, accept voice flags in text, or lock the editor out", async () => {
  for (const flag of ["ADMINISTRATOR", "MANAGE_CHANNELS", "CONNECT"]) {
    await expect(saveOverwrite(room.id, role, { [flag]: "allow" })).rejects.toThrow(/permission/i);
  }
  await expect(saveOverwrite(room.id, everyone, { VIEW_CHANNEL: "deny" })).rejects.toThrow(/access/i);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild, user_id: ME.id, roles: [manager.id, role.id] });
  await expect(saveOverwrite(room.id, role, { MANAGE_ROLES: "deny" })).rejects.toThrow(/access/i);
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [{ ...everyone, deny: String(P.MANAGE_ROLES), allow: "0" }] });
  await expect(saveOverwrite(room.id, role, { SEND_MESSAGES: "deny" })).rejects.toThrow(/permission/i);
  expect(service.request).not.toHaveBeenCalled();
});

test("a stale permission selector cannot reauthorize an edit after the channel changes", async () => {
  const previous = getChannel(room.id);
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [{ ...everyone, deny: String(P.MANAGE_ROLES), allow: "0" }] });
  can(P.MANAGE_ROLES, previous);
  await expect(saveOverwrite(room.id, member, { SEND_MESSAGES: "allow" })).rejects.toThrow(/permission/i);
  expect(service.request).not.toHaveBeenCalled();
});

test("stale or unavailable channels cannot be modified, including through a thread", async () => {
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [{ ...everyone, deny: "1024", allow: "0" }] });
  expect(overwriteChannel(thread.id)).toBeUndefined();
  emit("CHANNEL_DELETE", room);
  await expect(saveOverwrite(thread.id, member, { SEND_MESSAGES: "deny" })).rejects.toThrow();
  await expect(saveOverwrite(room.id, member, { SEND_MESSAGES: "deny" })).rejects.toThrow();
  emit("CHANNEL_CREATE", room);
  emit("GUILD_DELETE", { id: guild, unavailable: true });
  await expect(saveOverwrite(room.id, everyone, { SEND_MESSAGES: "deny" })).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("deletion checks the current channel or thread permission again after opening confirmation", async () => {
  emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: { ...manager, permissions: String(P.MANAGE_CHANNELS) } });
  expect(can(P.MANAGE_CHANNELS, getChannel(room.id))).toBe(true);
  await expect(deleteChannel(thread.id)).rejects.toThrow(/permission/i);
  emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: manager });
  await expect(deleteChannel(room.id)).rejects.toThrow(/permission/i);
  expect(service.request).not.toHaveBeenCalled();
  emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: { ...manager, permissions: String(P.MANAGE_THREADS) } });
  await deleteChannel(thread.id);
  expect(service.request).toHaveBeenCalledWith("DELETE", "/channels/201", null, undefined);
});

test("a failed request and a delayed response cannot replace newer gateway state", async () => {
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(saveOverwrite(room.id, role, { SEND_MESSAGES: "allow" })).rejects.toThrow("Denied");
  expect(getChannel(room.id)?.permission_overwrites).toBeUndefined();
  const saving = saveOverwrite(room.id, role, { SEND_MESSAGES: "allow" });
  const newer = [{ ...role, allow: "0", deny: "2048" }];
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: newer });
  await saving;
  expect(getChannel(room.id)?.permission_overwrites).toEqual(newer);
});

test("mock category edits propagate only to synced channels, with a matching DELETE and validation", async () => {
  service.request.mockImplementation(request);
  const created = await createGuild("Studio");
  try {
    const category = await createGuildChannel(created.id, "Rooms", ChannelType.GUILD_CATEGORY);
    const synced = await createGuildChannel(created.id, "public", ChannelType.GUILD_TEXT, category.id);
    const custom = await createGuildChannel(created.id, "private", ChannelType.GUILD_TEXT, category.id, true);
    const target = { type: 0, id: created.id } as const;
    function rules(id: string): PermissionOverwrite[] | undefined {
      return (request("GET", `/channels/${id}`, null, null).body as Channel).permission_overwrites;
    }
    await saveOverwrite(category.id, target, { SEND_MESSAGES: "deny" });
    expect(rules(synced.id)).toEqual([{ ...target, deny: "2048", allow: "0" }]);
    expect(rules(custom.id)).toEqual([{ ...target, deny: "1024", allow: "0" }]);
    await saveOverwrite(category.id, target, null);
    expect(rules(synced.id)).toEqual([]);
    expect(rules(custom.id)).toEqual([{ ...target, deny: "1024", allow: "0" }]);
    expect(request("PUT", `/channels/${synced.id}/permissions/${created.id}`, null, { type: 0, allow: "1", deny: "1" }).status).toBe(400);
    expect(request("PUT", `/channels/${G.lounge.ch.general}/permissions/${G.lounge.id}`, null, { type: 0, allow: "0", deny: "1024" }).status).toBe(403);
  } finally {
    request("DELETE", `/guilds/${created.id}`, null, null);
  }
});
