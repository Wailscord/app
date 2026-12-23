import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { emit, getChannel, getChannelOverrides, getSettings, isCategoryCollapsed, isChannelMuted, isMuted, threadNotificationSetting } from "../index";
import { muteSettings, updateChannelOverrideSettings, updateGuildNotificationSettings, updateThreadSettings } from "./channels";
import { toggleCategoryCollapsed } from "./misc";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (url: string) => url }));

const saved = { guild_id: "g", version: 1, muted: false, flags: 8192, channel_overrides: [
  { channel_id: "text", flags: 2048, muted: false, message_notifications: 3 },
] };
function ready() {
  emit("READY", { user: { id: "me" }, guilds: [], user_guild_settings: { entries: [saved] } });
}

beforeEach(ready);
afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
});

test("a rejected mute restores the previous value without dropping a queued category collapse", async () => {
  request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  request.mockResolvedValueOnce({ status: 204, body: null });
  const mute = updateGuildNotificationSettings("g", muteSettings(-1));
  const collapse = toggleCategoryCollapsed("g", "category");
  expect(isMuted("g")).toBe(true);
  expect(isCategoryCollapsed("g", "category")).toBe(true);
  await expect(mute).rejects.toThrow("Denied");
  await collapse;
  expect(isMuted("g")).toBe(false);
  expect(isCategoryCollapsed("g", "category")).toBe(true);
  expect(getChannelOverrides("g").text.flags).toBe(2048);
});

test("a later settings snapshot wins while queued flag edits retain the latest opt-in and favorite bits", async () => {
  request.mockResolvedValueOnce({ status: 200, body: { ...saved, version: 2, muted: true } });
  request.mockResolvedValue({ status: 204, body: null });
  const mute = updateGuildNotificationSettings("g", muteSettings(-1));
  const channel = updateChannelOverrideSettings("g", "text", (flags) => ({ flags: flags | 512 }));
  const guild = updateGuildNotificationSettings("g", (flags) => ({ flags: flags | 4096 }));
  expect(request).toHaveBeenCalledOnce();
  emit("USER_GUILD_SETTINGS_UPDATE", { ...saved, version: 3, flags: 24576,
    channel_overrides: [{ ...saved.channel_overrides[0], flags: 6144, muted: true }],
  });
  expect(getChannelOverrides("g").text).toMatchObject({ muted: true, flags: 6656 });
  await Promise.all([mute, channel, guild]);
  expect(request.mock.calls[1][3]).toEqual({ channel_overrides: { text: { flags: 6656 } } });
  expect(request.mock.calls[2][3]).toEqual({ flags: 28672 });
  expect(getSettings("g")).toMatchObject({ version: 3, muted: false, flags: 28672 });
  expect(getChannelOverrides("g").text).toMatchObject({ muted: true, flags: 6656 });
});

test("a newer PATCH can follow a gateway update and stale versions cannot leave an optimistic edit visible", async () => {
  request.mockResolvedValueOnce({ status: 200, body: { ...saved, version: "10000000000", muted: true } });
  const mute = updateGuildNotificationSettings("g", muteSettings(-1));
  emit("USER_GUILD_SETTINGS_UPDATE", { ...saved, version: "9999999999" });
  await mute;
  expect(isMuted("g")).toBe(true);
  request.mockResolvedValueOnce({ status: 200, body: { ...saved, version: "9999999999" } });
  await updateGuildNotificationSettings("g", { muted: false });
  expect(isMuted("g")).toBe(true);
  expect(getSettings("g").version).toBe("10000000000");
});

test("a failed DM mute rolls back independently and a server snapshot cannot be applied to DMs", async () => {
  request.mockResolvedValueOnce({ status: 204, body: null });
  request.mockRejectedValueOnce(new Error("Offline"));
  const server = updateChannelOverrideSettings("g", "text", muteSettings(-1));
  const dm = updateChannelOverrideSettings(null, "dm", muteSettings(-1));
  expect(isChannelMuted(null, "dm")).toBe(true);
  await expect(dm).rejects.toThrow("Offline");
  await server;
  expect(isChannelMuted("g", "text")).toBe(true);
  expect(getChannelOverrides(null)).toEqual({});
  request.mockResolvedValueOnce({ status: 200, body: saved });
  await expect(updateChannelOverrideSettings(null, "dm", muteSettings(-1))).rejects.toThrow("different server");
  expect(getChannelOverrides(null)).toEqual({});
});

const membership = { flags: 1, join_timestamp: "2026-01-01T00:00:00Z" };

function topic(joined = true) {
  emit("THREAD_CREATE", { id: "post", type: 11, guild_id: "g", parent_id: "text", member: joined ? membership : undefined });
  const thread = getChannel("post");
  assert.isDefined(thread);
  return thread;
}

test("a bell selection joins first and applies the returned membership without modifying server overrides", async () => {
  const thread = topic(false);
  request.mockResolvedValueOnce({ status: 204, body: null });
  request.mockResolvedValueOnce({ status: 200, body: { ...membership, flags: 5 } });
  await updateThreadSettings(thread, { flags: 4 });
  expect(request.mock.calls.map(([method, path, query, body]) => [method, path, query, body])).toEqual([
    ["POST", "/channels/post/thread-members/@me", { location: ["Change Notification Settings"] }, undefined],
    ["PATCH", "/channels/post/thread-members/@me/settings", null, { flags: 4 }],
  ]);
  const updated = getChannel("post");
  assert.isDefined(updated);
  expect(threadNotificationSetting(updated)).toBe(4);
  expect(getChannelOverrides("g").post).toBeUndefined();
});

test("a failed join cannot write settings or invent a membership", async () => {
  request.mockResolvedValueOnce({ status: 403, body: { message: "No access" } });
  await expect(updateThreadSettings(topic(false), { flags: 2 })).rejects.toThrow("An error occurred");
  expect(getChannel("post")?.member).toBeUndefined();
  expect(request).toHaveBeenCalledOnce();
});

test("membership without flags stays silent until a thread notification level is selected", async () => {
  const thread = topic();
  emit("THREAD_MEMBER_UPDATE", { id: "post", join_timestamp: membership.join_timestamp });
  const partial = getChannel("post");
  assert.isDefined(partial);
  expect(threadNotificationSetting(partial)).toBe(8);
  request.mockResolvedValueOnce({ status: 204, body: null });
  await updateThreadSettings(thread, { flags: 2 });
  expect(getChannel("post")?.member?.flags).toBe(2);
});

test("thread writes preserve interaction flags, failed changes and a newer gateway mute", async () => {
  const thread = topic();
  request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  request.mockResolvedValueOnce({ status: 204, body: null });
  const rejected = updateThreadSettings(thread, muteSettings(-1));
  const level = updateThreadSettings(thread, { flags: 4 });
  await expect(rejected).rejects.toThrow("Denied");
  await level;
  expect(getChannel("post")?.member?.flags).toBe(5);
  expect(isChannelMuted("g", "post")).toBe(false);
  request.mockResolvedValueOnce({ status: 200, body: { ...membership, flags: 3 } });
  const change = updateThreadSettings(thread, { flags: 2 });
  emit("THREAD_MEMBER_UPDATE", { ...membership, id: "post", user_id: "me", flags: 9, ...muteSettings(-1) });
  await change;
  expect(getChannel("post")?.member).toMatchObject({ muted: true, flags: 9 });
});

test("a leave while saving cannot rejoin the thread or restore a stale membership", async () => {
  const thread = topic();
  request.mockResolvedValue({ status: 200, body: { ...membership, flags: 5 } });
  const change = updateThreadSettings(thread, { flags: 4 });
  const queued = updateThreadSettings(thread, { flags: 2 });
  emit("THREAD_MEMBERS_UPDATE", { id: "post", removed_member_ids: ["me"] });
  await change;
  await expect(queued).rejects.toThrow();
  expect(getChannel("post")?.member).toBeUndefined();
  expect(request).toHaveBeenCalledOnce();
});

test("an old thread queue cannot send a write after the account changes", async () => {
  const thread = topic();
  request.mockResolvedValue({ status: 204, body: null });
  const old = [updateThreadSettings(thread, { flags: 4 }), updateThreadSettings(thread, muteSettings(-1))];
  emit("LOGOUT", null);
  ready();
  const next = updateThreadSettings(topic(), { flags: 2 });
  await Promise.all(old.map((result) => expect(result).rejects.toMatchObject({ name: "AbortError" })));
  await next;
  expect(request).toHaveBeenCalledTimes(2);
  expect(getChannel("post")?.member?.flags).toBe(3);
  expect(isChannelMuted("g", "post")).toBe(false);
});

test.each(["reconnect", "logout"])("%s discards pending and queued edits even for the same account", async (event) => {
  request.mockResolvedValue({ status: 200, body: { ...saved, version: 5, muted: true } });
  const mute = updateGuildNotificationSettings("g", muteSettings(-1));
  const collapse = toggleCategoryCollapsed("g", "category");
  if (event === "logout") {
    emit("LOGOUT", null);
    ready();
  } else emit("READY", { user: { id: "me" }, guilds: [], user_guild_settings: { partial: true, entries: [] } });
  await expect(mute).rejects.toMatchObject({ name: "AbortError" });
  await expect(collapse).rejects.toMatchObject({ name: "AbortError" });
  expect(request).toHaveBeenCalledOnce();
  expect(isMuted("g")).toBe(false);
  expect(isCategoryCollapsed("g", "category")).toBe(false);
  expect(getChannelOverrides("g").text.flags).toBe(2048);
});
