import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { loadChannelApps, type AppChannelTarget } from "./appChannels";
import { createGuildChannel } from "./channels";
import { saveChannel } from "./guilds";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
const actor = { id: "9", username: "Tester", discriminator: "0", avatar: null };
const guildId = "50";
const room = { id: "55", name: "original", guild_id: guildId, type: ChannelType.GUILD_APP, application_id: "77" };
const category = { id: "56", name: "games", type: ChannelType.GUILD_CATEGORY, guild_id: guildId };
const edit = { guildId, channelId: room.id, editing: true };
const create = { guildId, channelId: category.id, editing: false };
const app = { id: "60", name: "Board Games", icon: "abc", description: "private fields" };
const supported = { application: app, status: { supported: true } };
const options = { status: 200, body: { items: [
  { application: { id: "77", name: "Widgets" }, status: { supported: false, reason: 2 } },
  supported,
  { application: { id: "58", name: "Arcade" }, status: { supported: false, reason: 1 } },
  { application: { id: "59", name: "Aim" }, status: { supported: true } },
] } };
const manage = Permissions.VIEW_CHANNEL | Permissions.MANAGE_CHANNELS;
const grants = manage | Permissions.MANAGE_ROLES | Permissions.SEND_MESSAGES | Permissions.EMBED_LINKS | Permissions.ATTACH_FILES |
  Permissions.READ_MESSAGE_HISTORY | Permissions.ADD_REACTIONS | Permissions.USE_EXTERNAL_EMOJIS;
function ready(mask = grants, bucket = 1) {
  const hash = murmurhash3("2026-07-app-channels");
  emit("READY", { user: actor, session_id: "session", auth_session_id_hash: "hash",
    apex_experiments: { assignments: { 1: { [actor.id]: { assignments: [[hash, 0, 8]] } } } },
    guilds: [{ id: guildId, name: "Server", joined_at: "2024-01-01", owner_id: "10", features: [], experiments: { assignments: [[hash, bucket]] },
      roles: [{ id: guildId, position: 0, permissions: "0" }, { id: "13", position: 1, permissions: String(mask) }],
      members: [{ user_id: actor.id, roles: ["13"] }], channels: [room, category, { ...room, id: "57", type: ChannelType.GUILD_TEXT }] }] });
}
const active = () => true;
async function choice(target: AppChannelTarget = edit, mounted = active) {
  native.request.mockResolvedValueOnce(options);
  const selected = (await loadChannelApps(target, mounted)).select(app.id);
  if (!selected) throw new Error("Missing app choice");
  return selected;
}
function loseRoles() {
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [{ id: actor.id, type: 1, allow: "0", deny: String(Permissions.MANAGE_ROLES) }] });
}
const list = ["GET", "/guilds/50/embedded-applications", { surface: ["1"], channel_id: [room.id] }, undefined];
beforeEach(() => ready());
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("lists only this surface, sorts by support then name, and keeps blocked rows explanatory", async () => {
  native.request.mockResolvedValueOnce(options);
  const { rows, select } = await loadChannelApps(edit, active);
  expect(native.request.mock.calls).toEqual([list]);
  expect(rows.map(row => [row.name, row.reason])).toEqual([["Aim", undefined], ["Board Games", undefined], ["Arcade", "V4y5nG"], ["Widgets", "iUWcU/"]]);
  expect(rows[1]).not.toHaveProperty("description");
  for (const id of ["58", "77", "12"]) expect(select(id)).toBeUndefined();
});

test("existing channels can change app even outside the creation rollout, without dropping other edits", async () => {
  ready(grants, 0);
  const application = await choice();
  const updated = { ...room, application_id: app.id, name: "games" };
  native.request.mockResolvedValueOnce(options).mockImplementationOnce(() => {
    emit("CHANNEL_UPDATE", updated);
    return { status: 200, body: updated };
  });
  await saveChannel(room.id, { application, name: updated.name });
  expect(native.request.mock.calls).toEqual([list, list, ["PATCH", "/channels/55", null, { application_id: app.id, name: "games" }]]);
  expect(getChannel(room.id)).toMatchObject(updated);
});

test("ordinary channel management allows renaming, not listing or assigning apps without bot permissions", async () => {
  for (const bit of [Permissions.MANAGE_ROLES, Permissions.EMBED_LINKS, Permissions.ADD_REACTIONS, Permissions.USE_EXTERNAL_EMOJIS,
    Permissions.SEND_MESSAGES, Permissions.ATTACH_FILES, Permissions.READ_MESSAGE_HISTORY, Permissions.MANAGE_CHANNELS, Permissions.VIEW_CHANNEL]) {
    ready(grants & ~bit);
    await expect(loadChannelApps(edit, active)).rejects.toMatchObject({ name: "AbortError" });
  }
  ready(manage);
  native.request.mockResolvedValueOnce({ status: 200, body: { ...room, name: "games" } });
  await saveChannel(room.id, { name: "games" });
  expect(native.request.mock.calls).toEqual([["PATCH", "/channels/55", null, { name: "games" }]]);
});

test("rejects invalid targets, absent rollout and non-app reuse before contacting the service", async () => {
  for (const target of [{ ...edit, guildId: "51" }, { ...edit, channelId: "57" }, { ...create, channelId: room.id }]) {
    await expect(loadChannelApps(target, active)).rejects.toThrow();
  }
  ready(grants, 0);
  await expect(loadChannelApps(create, active)).rejects.toThrow();
  await expect(createGuildChannel(guildId, "games", ChannelType.GUILD_APP)).rejects.toThrow();
  expect(native.request).not.toHaveBeenCalled();
  const application = await choice();
  await expect(createGuildChannel(guildId, "games", ChannelType.GUILD_TEXT, null, false, application)).rejects.toThrow();
  await expect(createGuildChannel(guildId, "games", ChannelType.GUILD_APP, null, false, application)).rejects.toThrow();
  await expect(saveChannel("57", { name: "rename", application })).rejects.toThrow();
  expect(native.request.mock.calls).toEqual([list]);
});

test("creates a private category child for a supported app with explicit overwrites", async () => {
  const application = await choice(create);
  const created = { ...room, id: "90", name: "games", parent_id: category.id, application_id: app.id };
  native.request.mockResolvedValueOnce(options).mockResolvedValueOnce({ status: 201, body: created });
  await expect(createGuildChannel(guildId, "games", ChannelType.GUILD_APP, category.id, true, application)).resolves.toMatchObject(created);
  const query = ["GET", list[1], { channel_id: [category.id], surface: ["1"] }, undefined];
  expect(native.request.mock.calls).toEqual([query, query, ["POST", "/guilds/50/channels", null, {
    name: "games", type: 21, parent_id: category.id, application_id: app.id,
    permission_overwrites: [{ id: guildId, type: 0, allow: "0", deny: String(Permissions.VIEW_CHANNEL) },
      { id: actor.id, type: 1, allow: String(Permissions.VIEW_CHANNEL), deny: "0" }],
  }]]);
  expect(getChannel(created.id)).toMatchObject(created);
});

test("root creation needs only channel management but cannot reuse a category choice or add private access", async () => {
  ready(manage);
  const application = await choice({ ...create, channelId: null });
  await expect(createGuildChannel(guildId, "games", ChannelType.GUILD_APP, category.id, false, application)).rejects.toThrow();
  await expect(createGuildChannel(guildId, "games", ChannelType.GUILD_APP, null, true, application)).rejects.toThrow();
  const created = { ...room, id: "90", name: "games", application_id: app.id };
  native.request.mockResolvedValueOnce(options).mockResolvedValueOnce({ status: 201, body: created });
  await createGuildChannel(guildId, "games", ChannelType.GUILD_APP, null, false, application);
  const query = ["GET", list[1], { surface: ["1"] }, undefined];
  expect(native.request.mock.calls).toEqual([query, query, ["POST", "/guilds/50/channels", null, { name: "games", type: 21, application_id: app.id, permission_overwrites: [] }]]);
});

test("a successful response without creation status cannot insert an app channel", async () => {
  const application = await choice(create);
  native.request.mockResolvedValueOnce(options).mockResolvedValueOnce({ status: 200, body: {
    ...room, id: "90", parent_id: category.id, application_id: app.id,
  } });
  await expect(createGuildChannel(guildId, "games", ChannelType.GUILD_APP, category.id, false, application)).rejects.toThrow();
  expect(getChannel("90")).toBeUndefined();
});

test("cloning rechecks the existing app on the creation surface and never substitutes another app", async () => {
  native.request.mockResolvedValueOnce(options);
  await expect(createGuildChannel(guildId, "games", ChannelType.GUILD_APP, null, false, undefined, { clone: room })).rejects.toThrow();
  expect(native.request.mock.calls).toEqual([["GET", list[1], { surface: ["1"] }, undefined]]);
  const supportedRoom = { ...room, application_id: app.id };
  emit("CHANNEL_UPDATE", supportedRoom);
  native.request.mockResolvedValueOnce(options).mockImplementationOnce(() => {
    emit("CHANNEL_UPDATE", room);
    return options;
  });
  await expect(createGuildChannel(guildId, "games", ChannelType.GUILD_APP, null, false, undefined, { clone: supportedRoom })).rejects.toThrow();
  expect(native.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test("permission loss, reassignment, panel exit and same-user reauthentication during review cancel the write", async () => {
  let mounted = true;
  for (const revoke of [loseRoles, () => emit("CHANNEL_UPDATE", { ...room, application_id: "91" }), () => { mounted = false; },
    () => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" }), () => ready()]) {
    mounted = true;
    ready();
    native.request.mockClear();
    const application = await choice(edit, () => mounted);
    native.request.mockImplementationOnce(() => { revoke(); return options; });
    await expect(saveChannel(room.id, { application })).rejects.toThrow();
    expect(native.request.mock.calls).toEqual([list, list]);
  }
});

test("never commits stale support, renamed apps, ambiguous status or a failed fetch", async () => {
  const application = await choice();
  for (const items of [[], [supported, supported], [{ ...supported, status: { supported: false } }],
    [{ ...supported, application: { ...app, name: "Replacement" } }]]) {
    native.request.mockResolvedValueOnce({ status: 200, body: { items } });
    await expect(saveChannel(room.id, { application })).rejects.toThrow();
  }
  native.request.mockResolvedValueOnce({ status: 403, body: { code: 50013 } });
  await expect(saveChannel(room.id, { application })).rejects.toThrow();
  expect(native.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test("never overwrites another gateway assignment with a late or misdirected response", async () => {
  const application = await choice();
  native.request.mockResolvedValueOnce(options).mockResolvedValueOnce({ status: 200, body: { ...room, id: "57", application_id: app.id } });
  await expect(saveChannel(room.id, { application })).rejects.toThrow();
  expect(getChannel("57")?.type).toBe(ChannelType.GUILD_TEXT);
  native.request.mockResolvedValueOnce(options).mockImplementationOnce(() => {
    emit("CHANNEL_UPDATE", { ...room, application_id: "91" });
    return { status: 200, body: { ...room, application_id: app.id } };
  });
  await expect(saveChannel(room.id, { application })).rejects.toThrow();
  expect(getChannel(room.id)?.application_id).toBe("91");
});

test("reassignment while a step-up prompt is open blocks the retry, even to the selected ID", async () => {
  const application = await choice();
  native.request.mockResolvedValueOnce(options).mockResolvedValueOnce({ status: 401,
    body: { code: 60003, mfa: { ticket: "session", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (challenge, verify) => {
    emit("CHANNEL_UPDATE", { ...room, application_id: app.id });
    return verify({ ticket: challenge.ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(saveChannel(room.id, { application })).rejects.toMatchObject({ name: "AbortError" });
  expect(prompt).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
});
