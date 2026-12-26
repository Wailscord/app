import { setImmediate } from "node:timers/promises";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, sendMessage } from "@/stores/actions/messages";
import { joinInvite } from "@/stores/actions/guilds";
import { joinPreviewedGuild, previewDiscoveredGuild, previewForwardedMessage, previewGameCommunity, stopLeftPreviews, stopLurkingGuild } from "@/stores/actions/lurking";
import { emit } from "@/stores/dispatcher";
import { getGuild, getGuilds, isJoinedGuild, isLurkingGuild } from "@/stores/guild";
import { getChannel } from "@/stores/channel";
import { can } from "@/stores/permission";
import { canTrackUnreads } from "@/stores/readState";
import { useGameCommunityStore } from "@/stores/gameCommunities";
import { useLurkingStore } from "@/stores/lurking";
import { fetchScreening, submitScreening, useScreeningStore } from "@/stores/actions/memberScreening";
import { getPath, navigate } from "@/router";
import { Permissions } from "@/utils/permissions";
import { useContributions } from "@/extensions/registry";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), sessionId: vi.fn(), sendMessage: vi.fn(), resolveInvite: vi.fn(), acceptInvite: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: { setLocation: vi.fn(async () => {}) }, proxied: (value: string) => value }));
const game = { id: "10", name: "Offline Game" };
const channel = { id: "101", guild_id: "100", name: "general", type: 0 as const, position: 0, permission_overwrites: [] };
const guild = { id: "100", name: "Offline Community", icon: null, owner_id: "9", features: ["DISCOVERABLE", "PREVIEW_ENABLED"], joined_at: null,
  roles: [{ id: "100", name: "@everyone", permissions: String(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY | Permissions.SEND_MESSAGES), color: 0, hoist: false, position: 0, managed: false, mentionable: false }], emojis: [], channels: [channel] };
function ready(id = "1") { emit("READY", { user: { id, username: "Viewer" }, session_id: `session-${id}`, guilds: [] }); }
function preview() { emit("GUILD_CREATE", guild); }
beforeEach(() => { ready(); navigate("/channels/@me"); });
afterEach(() => { emit("LOGOUT", {}); vi.resetAllMocks(); useContributions.setState({ modals: [] }); });

test("native preview enters server channels without membership, send permission or unread tracking", async () => {
  service.requestWithOptions.mockImplementationOnce(async () => { preview(); return { status: 200, body: { id: guild.id } }; });
  await previewGameCommunity(guild.id, game, "offline-view");
  expect(getPath()).toBe("/channels/100/101");
  expect(isLurkingGuild(guild.id)).toBe(true);
  expect(isJoinedGuild(guild.id)).toBe(false);
  expect(getGuilds()).toEqual([]);
  expect(can(Permissions.READ_MESSAGE_HISTORY, getChannel(channel.id))).toBe(true);
  expect(can(Permissions.SEND_MESSAGES, getChannel(channel.id))).toBe(false);
  expect(canTrackUnreads(channel.id)).toBe(false);
  expect(useGameCommunityStore.getState().pendingReturn).toMatchObject({ gameId: game.id, channelId: channel.id, tab: "communities" });
  expect(service.requestWithOptions).toHaveBeenCalledWith("PUT", "/guilds/100/members/@me", {
    lurker: ["true"], session_id: ["session-1"], location: ["Game Profile Communities"], recommendation_load_id: ["offline-view"],
  }, {}, { context: { source: "Game Profile Communities" }, captcha: undefined });
  await expect(api("POST", `/channels/${channel.id}/messages`, { content: "not a member" })).rejects.toMatchObject({ status: 403 });
  await expect(sendMessage(channel.id, "not a member")).rejects.toMatchObject({ status: 403 });
  await expect(api("PATCH", `/guilds/${guild.id}/members/@me`, { nick: "not a member" })).rejects.toMatchObject({ status: 403 });
  expect(service.sendMessage).not.toHaveBeenCalled();
  emit("CONNECTION_CLOSED", null);
  expect(useGameCommunityStore.getState().pendingReturn).toBeNull();
});

test("Discover previews wait for the gateway and never attach a game return or join source", async () => {
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: { id: guild.id } });
  const first = previewDiscoveredGuild(guild.id, "discovery-load");
  const second = previewDiscoveredGuild(guild.id, "another-load");
  await setImmediate();
  expect(service.requestWithOptions).toHaveBeenCalledTimes(1);
  expect(service.requestWithOptions).toHaveBeenCalledWith("PUT", "/guilds/100/members/@me", {
    lurker: ["true"], session_id: ["session-1"], location: ["Guild Discovery"], recommendation_load_id: ["discovery-load"],
  }, {}, { context: {}, captcha: undefined });
  expect(getPath()).toBe("/channels/@me");
  expect(useLurkingStore.getState().pending.has(guild.id)).toBe(true);
  preview();
  await Promise.all([first, second]);
  expect(getPath()).toBe("/channels/100/101");
  expect(isLurkingGuild(guild.id)).toBe(true);
  expect(isJoinedGuild(guild.id)).toBe(false);
  expect(useLurkingStore.getState().pending.has(guild.id)).toBe(false);
  expect(useGameCommunityStore.getState().pendingReturn).toBeNull();
  navigate("/channels/@me");
  await previewDiscoveredGuild(guild.id, "resume");
  expect(getPath()).toBe("/channels/100/101");
  expect(service.requestWithOptions).toHaveBeenCalledTimes(1);
});

test("a forward previews only after a click and jumps directly to the referenced message", async () => {
  await previewForwardedMessage(guild.id, channel.id, "500", () => false);
  await previewForwardedMessage(guild.id, "../1", "500", () => true);
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: { id: guild.id } });
  const jump = previewForwardedMessage(guild.id, channel.id, "500", () => true);
  await setImmediate();
  expect(getPath()).toBe("/channels/@me");
  expect(service.requestWithOptions.mock.calls).toEqual([["PUT", "/guilds/100/members/@me", {
    lurker: ["true"], session_id: ["session-1"],
  }, {}, { context: {}, captcha: undefined }]]);
  preview();
  await jump;
  expect(getPath()).toBe("/channels/100/101/500");
  expect(isLurkingGuild(guild.id)).toBe(true);
  expect(isJoinedGuild(guild.id)).toBe(false);
  expect(can(Permissions.SEND_MESSAGES, getChannel(channel.id))).toBe(false);
});

test.each(["hidden", "denied"])("a %s forward cannot redirect after a gateway wait and releases its unused preview", async (reason) => {
  let visible = true;
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: { id: guild.id } });
  service.request.mockResolvedValueOnce({ status: 204 });
  const jump = previewForwardedMessage(guild.id, channel.id, "500", () => visible);
  await setImmediate();
  if (reason === "hidden") { visible = false; preview(); }
  else emit("GUILD_CREATE", { ...guild, channels: [{ ...channel, permission_overwrites: [
    { type: 0, id: guild.id, allow: "0", deny: String(Permissions.READ_MESSAGE_HISTORY) },
  ] }] });
  await jump;
  expect(getPath()).toBe("/channels/@me");
  expect(service.request).toHaveBeenCalledExactlyOnceWith("DELETE", "/users/@me/guilds/100", null, { lurking: true });
  expect(getGuild(guild.id)).toBeUndefined();
});

test("a profile preview does not attribute a card recommendation or accept a malformed guild ID", async () => {
  await expect(previewDiscoveredGuild("../1")).rejects.toThrow();
  service.requestWithOptions.mockImplementationOnce(async () => { preview(); return { status: 200, body: { id: guild.id } }; });
  await previewDiscoveredGuild(guild.id);
  expect(service.requestWithOptions.mock.calls).toEqual([["PUT", "/guilds/100/members/@me", {
    lurker: ["true"], session_id: ["session-1"],
  }, {}, { context: {}, captcha: undefined }]]);
  expect(isLurkingGuild(guild.id)).toBe(true);
});

test("a Discover gateway wait cannot claim a replacement session's preview", async () => {
  service.requestWithOptions.mockResolvedValue({ status: 200, body: { id: guild.id } });
  const stale = previewDiscoveredGuild(guild.id, "old");
  await setImmediate();
  ready("2");
  const current = previewDiscoveredGuild(guild.id, "new");
  await expect(stale).rejects.toMatchObject({ name: "AbortError" });
  expect(getPath()).toBe("/channels/@me");
  expect(useLurkingStore.getState().pending.has(guild.id)).toBe(true);
  preview();
  await current;
  expect(getPath()).toBe("/channels/100/101");
  expect(service.requestWithOptions.mock.calls[1][2].session_id).toEqual(["session-2"]);
  expect(useGameCommunityStore.getState().pendingReturn).toBeNull();
});

test("Discover does not replace screening with a channel when the preview arrived first", async () => {
  service.requestWithOptions.mockImplementationOnce(async () => {
    preview();
    return { status: 200, body: { id: guild.id, show_verification_form: true } };
  });
  await previewDiscoveredGuild(guild.id, "discovery-load");
  expect(getPath()).toBe("/member-verification/100");
  expect(isJoinedGuild(guild.id)).toBe(false);
  expect(useGameCommunityStore.getState().pendingReturn).toBeNull();
});

test("a server-requested form before GUILD_CREATE authorizes only this visit and never fakes an application", async () => {
  const route = `/member-verification/${guild.id}`;
  navigate(route);
  expect(getPath()).toBe("/channels/@me");
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: { id: guild.id, show_verification_form: true } });
  await previewDiscoveredGuild(guild.id, "discovery-load");
  expect(getPath()).toBe(route);
  expect(getGuild(guild.id)).toBeUndefined();
  expect(useScreeningStore.getState().requests.has(guild.id)).toBe(false);
  await expect(fetchScreening("200", "1")).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: { guild, version: "v1", form_fields: [] } });
  const form = await fetchScreening(guild.id, "1");
  expect(service.request).toHaveBeenCalledWith("GET", `/guilds/${guild.id}/member-verification`, { with_guild: ["true"] }, undefined);
  expect(useScreeningStore.getState().guilds.get(guild.id)?.name).toBe(guild.name);
  navigate("/discovery/servers");
  await expect(submitScreening(guild.id, "1", form)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
  navigate(route);
  expect(getPath()).toBe("/channels/@me");
});

test("an early verification prompt transfers to real application status only after accepted submission", async () => {
  emit("USER_UPDATE", { id: "1", email: "viewer@example.invalid", verified: true });
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: { id: guild.id, show_verification_form: true } });
  await previewDiscoveredGuild(guild.id, "discovery-load");
  service.request.mockResolvedValueOnce({ status: 200, body: { guild, version: "v1", form_fields: [] } });
  const form = await fetchScreening(guild.id, "1");
  service.request.mockResolvedValueOnce({ status: 200, body: { guild_id: guild.id, user_id: "1", application_status: "SUBMITTED", join_request_id: "500" } });
  await submitScreening(guild.id, "1", form);
  expect(useScreeningStore.getState().requests.get(guild.id)).toEqual({ state: "SUBMITTED", id: "500" });
  expect(isJoinedGuild(guild.id)).toBe(false);
  emit("GUILD_JOIN_REQUEST_DELETE", { guild_id: guild.id, user_id: "1", id: "500" });
  await expect(fetchScreening(guild.id, "1")).rejects.toThrow();
  ready("2");
  await expect(fetchScreening(guild.id, "2")).rejects.toThrow();
});

test("a guest is not a lurker and retains the native guest permission mask", () => {
  emit("GUILD_CREATE", { ...guild, members: [{ user: { id: "1" }, roles: [], joined_at: null, flags: 16 }] });
  expect(isLurkingGuild(guild.id)).toBe(false);
  expect(isJoinedGuild(guild.id)).toBe(false);
  expect(can(Permissions.SEND_MESSAGES, getChannel(channel.id))).toBe(true);
});

test("an existing joined server navigates without a new join request", async () => {
  emit("GUILD_CREATE", { ...guild, joined_at: "2026-01-01T00:00:00.000Z" });
  await previewGameCommunity(guild.id, game, "offline-view");
  expect(getPath()).toBe("/channels/100/101");
  expect(isJoinedGuild(guild.id)).toBe(true);
  navigate("/channels/@me");
  await previewDiscoveredGuild(guild.id, "discovery-load");
  expect(getPath()).toBe("/channels/100/101");
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("accepting a preview waits for genuine gateway membership before enabling writes", async () => {
  preview();
  let finish!: (value: unknown) => void;
  service.requestWithOptions.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const joining = joinPreviewedGuild(guild.id);
  finish({ status: 200, body: { id: guild.id } });
  await Promise.resolve();
  expect(isJoinedGuild(guild.id)).toBe(false);
  expect(can(Permissions.SEND_MESSAGES, getChannel(channel.id))).toBe(false);
  emit("GUILD_CREATE", { ...guild, joined_at: "2026-12-01T00:00:00.000Z", members: [{ user: { id: "1" }, roles: [], joined_at: "2026-12-01T00:00:00.000Z", pending: false }] });
  await joining;
  expect(isJoinedGuild(guild.id)).toBe(true);
  expect(getGuilds().map((value) => value.id)).toEqual([guild.id]);
  expect(can(Permissions.SEND_MESSAGES, getChannel(channel.id))).toBe(true);
});

test("capacity errors do not navigate or manufacture membership", async () => {
  service.requestWithOptions.mockResolvedValueOnce({ status: 400, body: { code: 30001, message: "Offline server limit reached" } });
  await expect(previewGameCommunity(guild.id, game, "offline-view")).rejects.toMatchObject({ code: 30001 });
  expect(getGuild(guild.id)).toBeUndefined();
  expect(getPath()).toBe("/channels/@me");
  expect(useGameCommunityStore.getState().pendingReturn).toBeNull();
  expect(useLurkingStore.getState().pending.size).toBe(0);
});

test.each(["same-account READY", "other-account READY", "connection close"])("a late native join cannot cross %s", async (change) => {
  let finish!: (value: unknown) => void;
  service.requestWithOptions.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const loading = previewGameCommunity(guild.id, game, "offline-view");
  if (change === "connection close") emit("CONNECTION_CLOSED", {});
  else ready(change === "same-account READY" ? "1" : "2");
  finish({ status: 200, body: { id: guild.id } });
  await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  expect(getPath()).toBe("/channels/@me");
  expect(getGuild(guild.id)).toBeUndefined();
  expect(useGameCommunityStore.getState().pendingReturn).toBeNull();
});

test("leaving a preview retains it on failure and never leaves a joined server", async () => {
  preview();
  service.request.mockResolvedValueOnce({ status: 503, body: { message: "Offline leave failed" } });
  await expect(stopLurkingGuild(guild.id)).rejects.toThrow("Offline leave failed");
  expect(isLurkingGuild(guild.id)).toBe(true);
  service.request.mockResolvedValueOnce({ status: 204, body: null });
  await stopLurkingGuild(guild.id);
  expect(getGuild(guild.id)).toBeUndefined();
  emit("GUILD_CREATE", { ...guild, joined_at: "2026-01-01T00:00:00.000Z" });
  await stopLurkingGuild(guild.id);
  expect(getGuilds().map((value) => value.id)).toEqual([guild.id]);
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("moving on ends only the previews this window opened", async () => {
  service.requestWithOptions.mockImplementationOnce(async () => { preview(); return { status: 200, body: { id: guild.id } }; });
  await previewDiscoveredGuild(guild.id);
  emit("GUILD_CREATE", { ...guild, id: "200", name: "Previewed by an agent", channels: [{ ...channel, id: "201", guild_id: "200" }] });
  await stopLeftPreviews();
  expect(service.request).not.toHaveBeenCalled();
  navigate("/channels/@me");
  service.request.mockResolvedValueOnce({ status: 503, body: { message: "Offline leave failed" } });
  await expect(stopLeftPreviews()).rejects.toThrow("Offline leave failed");
  service.request.mockResolvedValue({ status: 204, body: null });
  await stopLeftPreviews();
  await stopLeftPreviews();
  expect(service.request.mock.calls).toEqual(Array(2).fill(["DELETE", "/users/@me/guilds/100", null, { lurking: true }]));
  expect(isLurkingGuild("200")).toBe(true);
  navigate("/channels/200/201");
  await stopLeftPreviews();
  navigate("/channels/@me");
  await stopLeftPreviews();
  expect(isLurkingGuild("200")).toBe(false);
});

test("manual approval navigates to the real application without promoting preview membership", async () => {
  preview();
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: { id: guild.id, show_verification_form: true,
    join_request: { guild_id: guild.id, user_id: "1", join_request_id: "900", application_status: "STARTED" } } });
  await joinPreviewedGuild(guild.id);
  expect(getPath()).toBe("/member-verification/100");
  expect(isJoinedGuild(guild.id)).toBe(false);
  expect(useScreeningStore.getState().requests.get(guild.id)?.state).toBe("STARTED");
});

test("rules-only verification uses genuine pending membership without fabricating a join request", async () => {
  preview();
  service.requestWithOptions.mockImplementationOnce(async () => {
    emit("GUILD_CREATE", { ...guild, joined_at: "2026-12-01T00:00:00.000Z",
      members: [{ user: { id: "1" }, roles: [], joined_at: "2026-12-01T00:00:00.000Z", pending: true }] });
    return { status: 200, body: { id: guild.id, show_verification_form: true } };
  });
  await joinPreviewedGuild(guild.id);
  expect(getPath()).toBe("/member-verification/100");
  expect(isJoinedGuild(guild.id)).toBe(true);
  expect(useScreeningStore.getState().requests.has(guild.id)).toBe(false);
  expect(can(Permissions.SEND_MESSAGES, getChannel(channel.id))).toBe(false);
});

test("leaving a preview does not withdraw its separately submitted application", async () => {
  preview();
  emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id: guild.id, request: {
    guild_id: guild.id, user_id: "1", join_request_id: "900", application_status: "SUBMITTED",
  } });
  service.request.mockResolvedValueOnce({ status: 204, body: null });
  await stopLurkingGuild(guild.id);
  expect(getGuild(guild.id)).toBeUndefined();
  expect(useScreeningStore.getState().requests.get(guild.id)).toMatchObject({ state: "SUBMITTED", id: "900" });
});

test("captcha waiting is canceled by a new READY and never replays to the replacement session", async () => {
  service.requestWithOptions.mockResolvedValueOnce({ status: 400, body: { captcha_key: ["captcha-required"], captcha_service: "hcaptcha", captcha_sitekey: "offline-sitekey" } });
  const opened = new Promise<void>((resolve) => {
    const off = useContributions.subscribe((state) => { if (state.modals.length) { off(); resolve(); } });
  });
  const pending = previewGameCommunity(guild.id, game, "offline-view");
  await opened;
  ready();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(service.requestWithOptions).toHaveBeenCalledTimes(1);
  expect(useContributions.getState().modals).toEqual([]);
  expect(getGuilds()).toEqual([]);
});

test("joining through an invite retains the expected guild", async () => {
  const invite = { code: "offline", guild: { id: guild.id, name: guild.name, icon: null } };
  service.resolveInvite.mockResolvedValue({ status: 200, body: invite });
  service.acceptInvite.mockResolvedValueOnce({ status: 200, body: invite });
  await joinInvite("offline", guild.id);
  expect(getGuilds()).toEqual([]);
  service.resolveInvite.mockResolvedValueOnce({ status: 200, body: { ...invite, guild: { ...invite.guild, id: "200" } } });
  await expect(joinInvite("offline", guild.id)).rejects.toThrow();
  expect(service.acceptInvite).toHaveBeenCalledTimes(1);
});
