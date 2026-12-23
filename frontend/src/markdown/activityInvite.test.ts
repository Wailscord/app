import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { getPath, navigate } from "@/router";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import { emit } from "@/stores/dispatcher";
import { isJoinedGuild } from "@/stores/guild";
import { getSelectedChannelId } from "@/stores/selected";
import { Permissions } from "@/utils/permissions";
import { openAcceptedActivity } from "./activityInvite";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({
  DiscordService: { request }, AppService: { setLocation: vi.fn(async () => {}) },
  NativeEvents: { onConnection: () => vi.fn() }, proxied: (value: string) => value,
}));
const app = { id: "42", name: "Orbit", flags: 0, embedded_surfaces: [0], embedded_activity_config: { supported_platforms: ["web"] } };
const target = { applicationId: app.id, channelId: "101", guildId: "100", channelType: ChannelType.GUILD_VOICE };
const channel = { id: target.channelId, type: target.channelType, name: "Arcade" };
const guild = {
  id: target.guildId, name: "Study", icon: null, owner_id: "2", joined_at: "2025-01-01T00:00:00Z",
  roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL | Permissions.USE_EMBEDDED_ACTIVITIES | Permissions.CONNECT) }],
  members: [{ user_id: "1", roles: [] }], channels: [channel, { id: "102", type: ChannelType.GUILD_TEXT }],
};
const invite = { code: "orbit", type: 0, target_type: 2, guild, channel, target_application: app, instance_id: "untrusted" };
const instance = {
  application_id: app.id, launch_id: "900", composite_instance_id: "gc:101:900",
  location: { id: "101", kind: "gc", channel_id: "101", guild_id: "100" },
  participants: [{ user_id: "2", session_id: "other" }],
};
const ready = { user: { id: "1", nsfw_allowed: false }, auth_session_id_hash: "offline", session_id: "local", guilds: [] };

beforeEach(() => {
  emit("READY", ready);
  navigate("/channels/@me");
  request.mockResolvedValue({ status: 200, body: [app] });
});
afterEach(() => {
  vi.useRealTimers();
  emit("LOGOUT", null);
  request.mockReset();
});

test("an accepted invite opens the exact room and offers the current gateway instance without joining voice", async () => {
  emit("GUILD_CREATE", guild);
  navigate("/channels/100/102");
  const opening = openAcceptedActivity(invite, target, "1", new AbortController().signal);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", instance);
  await opening;
  expect(getSelectedChannelId()).toBe("101");
  expect(useMainActivityStore.getState().launch).toMatchObject({
    accountId: "1", applicationId: "42", sessionId: "local",
    destination: { guildId: "100", channelId: "101", instanceId: "gc:101:900" },
  });
  expect(useMainActivityStore.getState().launch?.link).toEqual({});
  expect(request.mock.calls.map(([method, path]) => [method, path])).toEqual([["GET", "/applications/public"]]);
});

test.each([0, 512])("an accepted invite without a live game cannot start a legacy project activity (flags %i)", async (flags) => {
  emit("GUILD_CREATE", guild);
  request.mockResolvedValue({ status: 200, body: [{ ...app, flags, conjure_project_id: "77", embedded_surfaces: [0, 2] }] });
  await openAcceptedActivity(invite, target, "1", new AbortController().signal);
  expect(getSelectedChannelId()).toBe("101");
  const { launch } = useMainActivityStore.getState();
  if (flags) expect(launch?.destination).toEqual({ guildSource: true, guildId: "100", channelId: "101" });
  else expect(launch).toBeNull();
  expect(request).toHaveBeenCalledOnce();
});

test("the accepted payload and lurking data cannot supply a joined channel", async () => {
  emit("GUILD_CREATE", { ...guild, joined_at: null });
  const opening = openAcceptedActivity(invite, target, "1", new AbortController().signal);
  emit("GUILD_CREATE", { ...guild, channels: [] });
  expect(getPath()).toBe("/channels/@me");
  expect(request).not.toHaveBeenCalled();
  emit("CHANNEL_CREATE", { ...channel, guild_id: guild.id });
  await opening;
  expect(getPath()).toBe("/channels/100/101");
  expect(useMainActivityStore.getState().launch?.destination).toEqual({ guildId: "100", channelId: "101" });
});

test.each(["local", "elsewhere"])("participation on session %s cannot reopen a running activity", async (session_id) => {
  emit("GUILD_CREATE", guild);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, participants: [{ user_id: "1", session_id }] });
  await openAcceptedActivity(invite, target, "1", new AbortController().signal);
  expect(getPath()).toBe("/channels/100/101");
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("a channel type change during lookup cannot switch the approved voice room to a text activity", async () => {
  emit("GUILD_CREATE", guild);
  const opening = openAcceptedActivity(invite, target, "1", new AbortController().signal);
  emit("CHANNEL_UPDATE", { id: channel.id, type: ChannelType.GUILD_TEXT });
  await expect(opening).rejects.toThrow();
  expect(getPath()).toBe("/channels/@me");
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("viewing the room does not grant permission to play there", async () => {
  emit("GUILD_CREATE", { ...guild, roles: [{ id: guild.id, permissions: String(Permissions.VIEW_CHANNEL) }] });
  await openAcceptedActivity(invite, target, "1", new AbortController().signal);
  expect(getPath()).toBe("/channels/100/101");
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("a late membership opens onboarding before fetching or launching an invited activity", async () => {
  const opening = openAcceptedActivity(invite, target, "1", new AbortController().signal);
  emit("GUILD_CREATE", { ...guild, features: ["COMMUNITY", "GUILD_ONBOARDING"], members: [{ ...guild.members[0], flags: 8 }] });
  await opening;
  expect(getPath()).toBe("/channels/100/onboarding");
  expect(request).not.toHaveBeenCalled();
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("membership screening takes priority over an activity even when the channel is available", async () => {
  const opening = openAcceptedActivity(invite, target, "1", new AbortController().signal);
  emit("GUILD_CREATE", { ...guild, members: [{ ...guild.members[0], pending: true }] });
  await opening;
  expect(getPath()).toBe("/member-verification/100");
  expect(request).not.toHaveBeenCalled();
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("a manual application opens verification without claiming membership", async () => {
  const opening = openAcceptedActivity(invite, target, "1", new AbortController().signal);
  emit("GUILD_JOIN_REQUEST_CREATE", { guild_id: "100", request: { guild_id: "100", user_id: "1", application_status: "STARTED" } });
  await opening;
  expect(isJoinedGuild("100")).toBe(false);
  expect(getPath()).toBe("/member-verification/100");
  expect(request).not.toHaveBeenCalled();
});

test.each(["cancel", "navigate", "reauthenticate", "reconnect"])("%s while loading the app discards the prompt", async (reason) => {
  const controller = new AbortController();
  emit("GUILD_CREATE", guild);
  const opening = openAcceptedActivity(invite, target, "1", controller.signal);
  if (reason === "cancel") controller.abort();
  if (reason === "navigate") navigate("/channels/100/102");
  if (reason === "reauthenticate") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "changed" });
  if (reason === "reconnect") emit("CONNECTION_CLOSED", null);
  await opening.catch((error) => { expect(error.name).toBe("AbortError"); });
  expect(getPath()).toBe(reason === "navigate" ? "/channels/100/102" : "/channels/@me");
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("late channels cannot redirect the user after navigation or a bounded wait", async () => {
  vi.useFakeTimers();
  const abandoned = openAcceptedActivity(invite, target, "1", new AbortController().signal);
  navigate("/discovery/servers");
  await abandoned;
  const expired = openAcceptedActivity(invite, target, "1", new AbortController().signal);
  vi.advanceTimersByTime(15_000);
  await expect(expired).rejects.toThrow();
  emit("GUILD_CREATE", guild);
  expect(getPath()).toBe("/discovery/servers");
  expect(request).not.toHaveBeenCalled();
  expect(useMainActivityStore.getState().launch).toBeNull();
});
