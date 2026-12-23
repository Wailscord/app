import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { DiscordService } from "@/platform/native";
import { emit } from "../index";
import { resendSubscriptions, resetSubscriptions, subscribeChannel } from "./members";

vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: { gatewaySend: vi.fn(async () => undefined) }, proxied: (url: string) => url }));

const sent = vi.mocked(DiscordService.gatewaySend);
const guildFeatures = { typing: true, activities: true, threads: true };
const thread = (id: string, type: number = ChannelType.PUBLIC_THREAD, parent_id = "101") => ({
  id, type, guild_id: "100", parent_id, thread_metadata: { archived: false },
  member: { id, user_id: "1", flags: 0 },
});

function ready() {
  emit("READY", {
    user: { id: "1", nsfw_allowed: true },
    guilds: [{ id: "100", owner_id: "2", roles: [{ id: "100", permissions: "1024" }],
      members: [{ user: { id: "1" }, roles: [] }],
      channels: [{ id: "101", type: ChannelType.GUILD_TEXT }, { id: "102", type: ChannelType.GUILD_ANNOUNCEMENT }],
      threads: [thread("111"), thread("112", ChannelType.PRIVATE_THREAD), thread("113"), thread("114"), thread("115", ChannelType.ANNOUNCEMENT_THREAD, "102")] },
    { id: "200", owner_id: "2", roles: [{ id: "200", permissions: "1024" }], channels: [{ id: "201", type: ChannelType.GUILD_TEXT }],
      threads: [{ ...thread("211"), guild_id: "200", parent_id: "201" }] }],
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  resetSubscriptions();
  ready();
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.clearAllMocks();
});

function lastSubscriptions() {
  return sent.mock.calls.at(-1)?.[1];
}

test("public and private threads use independent lists without needing message history permission", () => {
  subscribeChannel("100", "111");
  subscribeChannel("100", "112", [[100, 199]]);
  vi.runOnlyPendingTimers();
  expect(lastSubscriptions()).toEqual({ subscriptions: { "100": { ...guildFeatures, thread_member_lists: ["112", "111"] } } });
});

test("three threads per guild retain recent selections without resending unchanged subscriptions", () => {
  for (const id of ["111", "112", "113"]) subscribeChannel("100", id);
  vi.runOnlyPendingTimers();
  expect(lastSubscriptions()).toEqual({ subscriptions: { "100": { ...guildFeatures, thread_member_lists: ["113", "112", "111"] } } });
  sent.mockClear();
  subscribeChannel("100", "111", [[100, 199]]);
  vi.runOnlyPendingTimers();
  expect(sent).not.toHaveBeenCalled();
  subscribeChannel("100", "114");
  subscribeChannel("200", "211");
  vi.runOnlyPendingTimers();
  expect(lastSubscriptions()).toEqual({ subscriptions: {
    "100": { thread_member_lists: ["114", "111", "113"] },
    "200": { ...guildFeatures, thread_member_lists: ["211"] },
  } });
});

test("ordinary channel ranges and announcement parent ranges remain separate from thread lists", () => {
  subscribeChannel("100", "101", [[0, 99], [200, 299]]);
  subscribeChannel("100", "115", [[100, 199]]);
  subscribeChannel("100", "111");
  vi.runOnlyPendingTimers();
  expect(lastSubscriptions()).toEqual({ subscriptions: { "100": { ...guildFeatures,
    channels: { "101": [[0, 99], [200, 299]], "102": [[100, 199]] }, thread_member_lists: ["111"],
  } } });
  sent.mockClear();
  subscribeChannel("100", "115", [[100, 199]]);
  subscribeChannel("100", "101", [[0, 99], [200, 299]]);
  vi.runOnlyPendingTimers();
  expect(sent).not.toHaveBeenCalled();
});

test("queued thread lists exclude archive, gated parents, foreign guilds and missing parents", () => {
  subscribeChannel("100", "111");
  emit("THREAD_UPDATE", { id: "111", thread_metadata: { archived: true } });
  emit("CHANNEL_UPDATE", { id: "101", flags: 1 << 21 });
  subscribeChannel("100", "112");
  subscribeChannel("100", "211");
  emit("THREAD_CREATE", thread("116", ChannelType.PUBLIC_THREAD, "201"));
  subscribeChannel("100", "116");
  emit("THREAD_CREATE", thread("117", ChannelType.PUBLIC_THREAD, "missing"));
  subscribeChannel("100", "117");
  subscribeChannel("100", "missing");
  vi.runOnlyPendingTimers();
  expect(lastSubscriptions()).toEqual({ subscriptions: { "100": { ...guildFeatures, thread_member_lists: [] } } });
});

test("parent scope is checked again after a thread subscription was queued", () => {
  subscribeChannel("100", "111");
  emit("THREAD_UPDATE", { id: "111", parent_id: "201" });
  vi.runOnlyPendingTimers();
  expect(lastSubscriptions()).toEqual({ subscriptions: { "100": { ...guildFeatures, thread_member_lists: [] } } });
});

test("archive and deletion unsubscribe immediately and unarchiving does not revive stale selections", () => {
  subscribeChannel("100", "111");
  subscribeChannel("100", "112");
  vi.runOnlyPendingTimers();
  sent.mockClear();
  emit("THREAD_UPDATE", { id: "111", thread_metadata: { archived: true } });
  emit("THREAD_DELETE", { id: "112", guild_id: "100", parent_id: "101" });
  vi.runOnlyPendingTimers();
  expect(lastSubscriptions()).toEqual({ subscriptions: { "100": { thread_member_lists: [] } } });
  emit("THREAD_UPDATE", { id: "111", thread_metadata: { archived: false } });
  resendSubscriptions();
  expect(lastSubscriptions()).toEqual({ subscriptions: { "100": { ...guildFeatures, thread_member_lists: [] } } });
});

test("reconnect rechecks permissions, consumes queued work and drops unavailable guilds", () => {
  subscribeChannel("100", "111");
  subscribeChannel("200", "211");
  resendSubscriptions();
  vi.runOnlyPendingTimers();
  expect(sent).toHaveBeenCalledTimes(1);
  expect(lastSubscriptions()).toEqual({ subscriptions: {
    "100": { ...guildFeatures, thread_member_lists: ["111"] },
    "200": { ...guildFeatures, thread_member_lists: ["211"] },
  } });
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: "1024" }] });
  emit("GUILD_DELETE", { id: "200", unavailable: true });
  resendSubscriptions();
  vi.runOnlyPendingTimers();
  expect(sent).toHaveBeenCalledTimes(2);
  expect(lastSubscriptions()).toEqual({ subscriptions: { "100": { ...guildFeatures, thread_member_lists: [] } } });
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [] });
  resendSubscriptions();
  expect(lastSubscriptions()).toEqual({ subscriptions: { "100": { ...guildFeatures, thread_member_lists: [] } } });
});

test("deleting a parent clears its subscribed threads", () => {
  subscribeChannel("100", "111");
  vi.runOnlyPendingTimers();
  emit("CHANNEL_DELETE", { id: "101" });
  vi.runOnlyPendingTimers();
  expect(lastSubscriptions()).toEqual({ subscriptions: { "100": { thread_member_lists: [] } } });
});

test("logout cancels pending subscriptions and a fresh login can subscribe again", () => {
  subscribeChannel("100", "111");
  emit("LOGOUT", null);
  resendSubscriptions();
  vi.runOnlyPendingTimers();
  expect(sent).not.toHaveBeenCalled();
  ready();
  subscribeChannel("100", "112");
  vi.runOnlyPendingTimers();
  expect(lastSubscriptions()).toEqual({ subscriptions: { "100": { ...guildFeatures, thread_member_lists: ["112"] } } });
  sent.mockClear();
  resetSubscriptions();
  resendSubscriptions();
  vi.runOnlyPendingTimers();
  expect(sent).not.toHaveBeenCalled();
});
