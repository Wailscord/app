import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit, getChannelOverrides, getChannelTree, isChannelMuted } from "../index";
import { getPrivateSidebar, getSidebarGroups } from "../sidebar";
import { setChannelPinned } from "./pins";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (url: string) => url }));

const channels = [
  { id: "10", type: 1, recipient_ids: ["2"], last_message_id: "200" },
  { id: "11", type: 3, recipient_ids: ["2", "3"], last_message_id: "100" },
  { id: "12", type: 1, recipient_ids: ["4"], is_message_request: true },
  { id: "13", type: 1, recipient_ids: ["5"], flags: 32 },
  { id: "14", type: 1, recipient_ids: ["6"], flags: 1 << 26 },
];
const dms = () => getPrivateSidebar().channels.map((c) => c.id);
const groups = () => getSidebarGroups("20").map((g) => [g.pinned ? "pinned" : g.category?.id, g.channels.map((c) => c.id)]);
const saved = { guild_id: null, version: "10000000000", channel_overrides: [{ channel_id: "11", flags: 512, muted: true }] };

function reconnect(id: string, entries: unknown[]) {
  emit("READY", { user: { id }, guilds: [], private_channels: channels, user_guild_settings: { partial: true, entries } });
}

beforeEach(() => {
  request.mockReset().mockResolvedValue({ status: 204, body: null });
  emit("READY", {
    user: { id: "1" }, private_channels: channels, user_guild_settings: { entries: [saved] },
    guilds: [{ id: "20", owner_id: "1", name: "Studio", channels: [
      { id: "21", type: 4, name: "Main" }, { id: "22", type: 0, parent_id: "21", name: "text" },
      { id: "23", type: 2, name: "voice" },
    ], threads: [{ id: "24", type: 11, parent_id: "22" }] }],
  });
});
afterEach(() => { emit("LOGOUT", null); });

test("private pins preserve notifications and sort by activity inside each section", async () => {
  expect(dms()).toEqual(["10", "11"]);
  await setChannelPinned("11", true);
  expect(request).toHaveBeenCalledWith("PATCH", "/users/@me/guilds/@me/settings", null, {
    channel_overrides: { "11": { flags: 2560 } },
  });
  expect(dms()).toEqual(["11", "10"]);
  await setChannelPinned("10", true);
  expect(dms()).toEqual(["10", "11"]);
  emit("CHANNEL_UPDATE", { id: "11", last_message_id: "300" });
  expect(dms()).toEqual(["11", "10"]);
  await setChannelPinned("11", false);
  expect(dms()).toEqual(["10", "11"]);
  expect(getChannelOverrides(null)["11"].flags).toBe(512);
  expect(isChannelMuted(null, "11")).toBe(true);
});

test("only listed conversations appear in pinned DMs, including after a lazy load", async () => {
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: null, channel_overrides: ["12", "13", "14", "15"].map((channel_id) => ({ channel_id, flags: 2048 })) });
  expect(dms()).toEqual(["10", "11"]);
  expect(getPrivateSidebar().requests.map((c) => c.id)).toEqual(["13", "12"]);
  for (const id of ["12", "13", "14", "15"]) await setChannelPinned(id, false);
  expect(request).not.toHaveBeenCalled();
  emit("READY_SUPPLEMENTAL", { lazy_private_channels: [{ id: "15", type: 1, recipient_ids: ["7"] }] });
  expect(dms()).toEqual(["15", "10", "11"]);
  emit("CHANNEL_UPDATE", { id: "15", flags: 1 << 26 });
  expect(dms()).toEqual(["10", "11"]);
  emit("CHANNEL_DELETE", { id: "10" });
  expect(dms()).toEqual(["11"]);
});

test("partial reconnects retain omitted settings but clear omitted overrides on newer entries", async () => {
  await setChannelPinned("11", true);
  reconnect("1", [{ guild_id: null, version: "9999999999" }]);
  expect(dms()).toEqual(["11", "10"]);
  reconnect("1", []);
  expect(dms()).toEqual(["11", "10"]);
  reconnect("1", [{ guild_id: null, version: "10000000001" }]);
  expect(dms()).toEqual(["10", "11"]);
  expect(isChannelMuted(null, "11")).toBe(false);
});

test("account switches discard saved, optimistic and queued pins even with the same channel IDs", async () => {
  await setChannelPinned("11", true);
  const removing = setChannelPinned("11", false);
  const queued = setChannelPinned("10", true);
  reconnect("8", []);
  await Promise.all([removing, queued].map((edit) => expect(edit).rejects.toMatchObject({ name: "AbortError" })));
  expect(request).toHaveBeenCalledTimes(2);
  expect(getChannelOverrides(null)).toEqual({});
  expect(dms()).toEqual(["10", "11"]);
});

test("server pins preserve category membership, voice ordering and opt-in after unpinning", async () => {
  await setChannelPinned("21", true);
  await setChannelPinned("24", true);
  expect(request).not.toHaveBeenCalled();
  await setChannelPinned("23", true);
  await setChannelPinned("22", true);
  expect(groups()).toEqual([["pinned", ["22", "23"]], ["21", []]]);
  expect(getChannelTree("20")[1].channels.map((c) => c.id)).toEqual(["22"]);
  request.mockRejectedValueOnce(new Error("Offline"));
  const unpin = setChannelPinned("22", false);
  expect(groups()).toEqual([["pinned", ["23"]], ["21", ["22"]]]);
  await expect(unpin).rejects.toThrow("Offline");
  expect(groups()).toEqual([["pinned", ["22", "23"]], ["21", []]]);
  await setChannelPinned("22", false);
  expect(getChannelOverrides("20")["22"].flags).toBe(4096);
  expect(groups()).toEqual([["pinned", ["23"]], ["21", ["22"]]]);
});
