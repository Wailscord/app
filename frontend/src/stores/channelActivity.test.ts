import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { WHITEBOARD_APPLICATION_ID } from "@/discord/embeddedActivities";
import { ChannelType, RelationshipType } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions as P } from "@/utils/permissions";
import { appChannelTarget, channelActivityTarget, supportsActivityDM, useAppChannelProfileUser, useChannelActivity, voiceAppTarget } from "./channelActivity";
import { emit } from "./dispatcher";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({
  DiscordService: { request }, NativeEvents: { onConnection: () => vi.fn() }, proxied: (url: string) => url,
}));

const app = { id: "42", name: "Orbit", flags: 0, embedded_surfaces: [0], embedded_activity_config: { supported_platforms: ["web"] } };
const guild = {
  id: "100", owner_id: "2", afk_channel_id: "105",
  roles: [{ id: "100", permissions: String(P.VIEW_CHANNEL | P.USE_EMBEDDED_ACTIVITIES | P.CONNECT) }],
  members: [{ user_id: "1", roles: [] }],
  channels: [
    { id: "101", type: ChannelType.GUILD_TEXT, parent_id: "102" },
    { id: "102", type: ChannelType.GUILD_CATEGORY },
    { id: "103", type: ChannelType.GUILD_SPACE },
    { id: "104", type: ChannelType.GUILD_VOICE, user_limit: 1 },
    { id: "105", type: ChannelType.GUILD_VOICE },
    { id: "106", type: ChannelType.GUILD_STAGE_VOICE },
    { id: "107", type: ChannelType.GUILD_ANNOUNCEMENT },
  ],
};
const ready = {
  user: { id: "1", nsfw_allowed: false }, users: [{ id: "2" }, { id: "3" }], session_id: "local", guilds: [guild],
  private_channels: [
    { id: "201", type: ChannelType.DM, recipient_ids: ["2"] },
    { id: "202", type: ChannelType.GROUP_DM, recipient_ids: ["2", "3"] },
  ],
};
const instance = {
  application_id: app.id, launch_id: "900", composite_instance_id: "gc:101:900",
  location: { id: "101", kind: "gc", channel_id: "101", guild_id: "100" },
  participants: [{ user_id: "2", session_id: "other" }],
};

beforeEach(() => emit("READY", ready));
afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
});

test("channel play uses MAIN and web, but not the contextless bit, and follows the current age and gateway session", () => {
  expect(channelActivityTarget(app, "101")).toEqual({ guildId: "100", channelId: "101" });
  expect(channelActivityTarget(app, "103")).toEqual({ guildId: "100", channelId: "103" });
  expect(channelActivityTarget({ ...app, id: WHITEBOARD_APPLICATION_ID }, "103")).toBeUndefined();
  for (const id of ["102", "105", "106", "107", "999"]) expect(channelActivityTarget(app, id)).toBeUndefined();
  expect(channelActivityTarget({ ...app, embedded_surfaces: [5] }, "101")).toBeUndefined();
  expect(channelActivityTarget({ ...app, embedded_activity_config: { supported_platforms: ["ios"] } }, "101")).toBeUndefined();
  const adult = { ...app, content_classification: { developer_age_restricted: true } };
  expect(channelActivityTarget(adult, "101")).toBeUndefined();
  emit("USER_UPDATE", { id: "1", nsfw_allowed: true });
  expect(channelActivityTarget(adult, "101")?.channelId).toBe("101");
  emit("CONNECTION_CLOSED", null);
  expect(channelActivityTarget(app, "101")).toBeUndefined();
});

test.each([1, 2])("project surface %i excludes a shared start without hiding an explicit join or MAIN source", (surface) => {
  const dual = { ...app, embedded_surfaces: [0, surface] };
  expect(channelActivityTarget(dual, "101")?.channelId).toBe("101");
  const project = { ...dual, conjure_project_id: "77" };
  expect(channelActivityTarget(project, "101")).toBeUndefined();
  expect(channelActivityTarget(project, "201")).toBeUndefined();
  expect(channelActivityTarget({ ...project, flags_new: "512" }, "101")?.channelId).toBe("101");
  emit("CONJURING_PROJECT_UPDATE", { project_id: "p", project: { id: "p", preview_application_id: app.id } });
  expect(channelActivityTarget(dual, "101")).toBeUndefined();
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", instance);
  expect(channelActivityTarget(project, "101")?.instanceId).toBe(instance.composite_instance_id);
});

test("a removed member or a hidden, inaccessible or non-category parent cannot grant a start", () => {
  for (const deny of [P.VIEW_CHANNEL, P.USE_EMBEDDED_ACTIVITIES]) {
    emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "1", type: 1, deny: String(deny), allow: "0" }] });
    expect(channelActivityTarget(app, "101")).toBeUndefined();
  }
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [], parent_id: "103" });
  expect(channelActivityTarget(app, "101")).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: "101", parent_id: "102" });
  emit("CHANNEL_UPDATE", { id: "102", flags: 1 << 21 });
  expect(channelActivityTarget(app, "101")).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: "102", flags: 0 });
  expect(channelActivityTarget(app, "101")?.channelId).toBe("101");
  emit("GUILD_MEMBER_REMOVE", { guild_id: "100", user: { id: "1" } });
  expect(channelActivityTarget(app, "101")).toBeUndefined();
});

const roomApp = { ...app, bot: { id: "43" }, embedded_surfaces: [1] };
const room = { id: "108", type: ChannelType.GUILD_APP, application_id: "42", parent_id: "102", guild_id: "100" };

test("an app profile review uses cached server members and the app's bot, never unrelated people or remote lookups", () => {
  function Target({ id }: { id: string }) {
    return useAppChannelProfileUser(roomApp, guild.id, id)?.username ?? "unavailable";
  }
  const review = (id: string) => renderToStaticMarkup(createElement(Target, { id }));
  const alice = { id: "2", username: "Alice" };
  const member = { guild_id: guild.id, user: alice, roles: [] };
  emit("READY", { ...ready, users: [alice, { id: "43", username: "Orbit", bot: true }, { id: "44", username: "Other", bot: true }] });
  expect(review("43")).toBe("Orbit");
  for (const id of ["2", "44", "999"]) expect(review(id)).toBe("unavailable");
  emit("GUILD_MEMBER_ADD", { ...member, guild_id: "200" });
  expect(review("2")).toBe("unavailable");
  emit("GUILD_MEMBER_ADD", member);
  expect(review("2")).toBe("Alice");
  emit("GUILD_MEMBER_UPDATE", { ...member, pending: true });
  expect(review("2")).toBe("unavailable");
  emit("GUILD_MEMBER_UPDATE", { ...member, pending: false });
  expect(review("2")).toBe("Alice");
  emit("GUILD_MEMBER_REMOVE", member);
  expect(review("2")).toBe("unavailable");
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "43" });
  expect(review("43")).toBe("unavailable");
  emit("GUILD_MEMBER_ADD", member);
  emit("RELATIONSHIP_ADD", { id: "2", type: RelationshipType.BLOCKED });
  expect(review("2")).toBe("unavailable");
  expect(request).not.toHaveBeenCalled();
});

test("an app channel is a dedicated viewable frame, not an activity join target", () => {
  emit("CHANNEL_CREATE", { ...room, permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(P.USE_EMBEDDED_ACTIVITIES) }] });
  expect(appChannelTarget(roomApp, room.id)).toEqual({ appChannel: true, guildId: "100", channelId: room.id });
  expect(channelActivityTarget({ ...app, embedded_surfaces: [0, 1] }, room.id)).toBeUndefined();
  expect(appChannelTarget(app, room.id)).toBeUndefined();
  expect(appChannelTarget(roomApp, "101")).toBeUndefined();
  expect(appChannelTarget({ ...roomApp, content_classification: { developer_age_restricted: true } }, room.id)).toBeUndefined();
  emit("CHANNEL_UPDATE", { ...room, application_id: "41" });
  expect(appChannelTarget(roomApp, room.id)).toBeUndefined();
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [{ id: "1", type: 1, allow: "0", deny: String(P.VIEW_CHANNEL) }] });
  expect(appChannelTarget(roomApp, room.id)).toBeUndefined();
});

test.each(["blocked", "ignored", "spoiler", "guest", "removed", "logout"])("app-channel launch is revoked on %s", (reason) => {
  emit("CHANNEL_CREATE", room);
  expect(appChannelTarget(roomApp, room.id)?.appChannel).toBe(true);
  if (reason === "blocked") emit("RELATIONSHIP_ADD", { id: roomApp.bot.id, type: RelationshipType.BLOCKED });
  if (reason === "ignored") emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: roomApp.id });
  if (reason === "spoiler") emit("CHANNEL_UPDATE", { id: room.parent_id, flags: 1 << 21 });
  if (reason === "guest") emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user: { id: "1" }, roles: [], flags: 16 });
  if (reason === "removed") emit("GUILD_MEMBER_REMOVE", { guild_id: "100", user: { id: "1" } });
  if (reason === "logout") emit("LOGOUT", null);
  expect(appChannelTarget(roomApp, room.id)).toBeUndefined();
});

const voiceProject = { ...roomApp, embedded_surfaces: [2] };
const call = { guild_id: "100", channel_id: "104", user_id: "1", session_id: "local" };
function assignVoiceApp(bucket: number, user: number, features: string[] = []) {
  const project = murmurhash3("2026-07-vibegrations-guild"), personal = murmurhash3("2026-07-vibegrations-user");
  emit("READY", { ...ready, guilds: [{ ...guild, features, experiments: { assignments: [[project, bucket]] } }],
    apex_experiments: { assignments: { 1: { "1": { assignments: [[project, 0, 8], [personal, user]] } } } } });
  emit("CHANNEL_UPDATE", { id: "104", application_id: "42" });
  emit("VOICE_STATE_UPDATE", call);
}

test("only assigned voice surfaces in the current rollout can see the local call", () => {
  for (const [bucket, user, allowed] of [[0, 1, false], [1, 0, true], [2, 0, false], [2, 1, true]] as const) {
    assignVoiceApp(bucket, user);
    expect(!!voiceAppTarget(voiceProject, "104", "call")).toBe(allowed);
  }
  expect(voiceAppTarget(voiceProject, "104", "call")).toEqual({ guildId: "100", channelId: "104", voiceCallId: "call" });
  expect(voiceAppTarget(voiceProject, "104", "")).toBeUndefined();
  expect(voiceAppTarget(roomApp, "104", "call")).toBeUndefined();
  expect(voiceAppTarget(app, "104", "call")).toBeUndefined();
  expect(channelActivityTarget(voiceProject, "104")).toBeUndefined();
  expect(appChannelTarget(voiceProject, "104")).toBeUndefined();
  assignVoiceApp(1, 1, ["INTERNAL_EMPLOYEE_ONLY"]);
  expect(voiceAppTarget(voiceProject, "104", "call")).toBeUndefined();
});

test.each(["leave", "device", "assignment", "disconnect", "guest", "blocked", "hidden", "connect"])("assigned voice app loses access on %s", (change) => {
  assignVoiceApp(1, 0);
  const target = () => voiceAppTarget(voiceProject, "104", "call");
  const deny = (mask: bigint) => emit("CHANNEL_UPDATE", { id: "104", permission_overwrites: [{ id: "1", type: 1, deny: String(mask), allow: "0" }] });
  deny(P.USE_EMBEDDED_ACTIVITIES);
  expect(target()?.voiceCallId).toBe("call");
  if (change === "leave") emit("VOICE_STATE_UPDATE", { ...call, channel_id: null });
  if (change === "device") emit("VOICE_STATE_UPDATE", { ...call, session_id: "other" });
  if (change === "assignment") emit("CHANNEL_UPDATE", { id: "104", application_id: "45" });
  if (change === "disconnect") emit("CONNECTION_CLOSED", null);
  if (change === "guest") emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user: { id: "1" }, roles: [], flags: 16 });
  if (change === "blocked") emit("RELATIONSHIP_ADD", { id: "43", type: RelationshipType.BLOCKED });
  if (change === "hidden") deny(P.VIEW_CHANNEL);
  if (change === "connect") deny(P.CONNECT);
  expect(target()).toBeUndefined();
});

test("voice capacity applies before call entry, not to the connected local occupant; CONNECT is always required", () => {
  const voice = { guild_id: "100", channel_id: "104", user_id: "1", session_id: "elsewhere" };
  expect(channelActivityTarget(app, "104")?.channelId).toBe("104");
  emit("VOICE_STATE_UPDATE", voice);
  expect(channelActivityTarget(app, "104")).toBeUndefined();
  emit("VOICE_STATE_UPDATE", { ...voice, session_id: "local" });
  expect(channelActivityTarget(app, "104")?.channelId).toBe("104");
  emit("CHANNEL_UPDATE", { id: "104", permission_overwrites: [{ id: "100", type: 0, deny: String(P.CONNECT), allow: "0" }] });
  expect(channelActivityTarget(app, "104")).toBeUndefined();
});

test("private play requires a visible conversation and all recipients to be available", () => {
  expect(channelActivityTarget(app, "201")).toEqual({ channelId: "201" });
  expect(channelActivityTarget(app, "202")).toEqual({ channelId: "202" });
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "3" });
  expect(channelActivityTarget(app, "202")).toBeUndefined();
  for (const patch of [{ is_message_request: true }, { is_spam: true }, { flags: 1 << 26 }, { recipient_ids: ["99"] }]) {
    emit("CHANNEL_CREATE", { ...ready.private_channels[0], ...patch });
    expect(channelActivityTarget(app, "201")).toBeUndefined();
  }
  emit("CHANNEL_CREATE", ready.private_channels[0]);
  emit("RELATIONSHIP_ADD", { id: "2", type: RelationshipType.BLOCKED });
  expect(channelActivityTarget(app, "201")).toBeUndefined();
});

test("an instance is joined by composite ID; the current participant keeps the target but another device cannot relaunch", () => {
  function Action() {
    const { target, joined } = useChannelActivity(app, "101");
    return !target ? "Unavailable" : joined ? "Playing" : target.instanceId ? "Join" : "Start";
  }
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", instance);
  expect(renderToStaticMarkup(createElement(Action))).toBe("Join");
  expect(channelActivityTarget(app, "103")).toEqual({ guildId: "100", channelId: "103" });
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, participants: [{ user_id: "1", session_id: "elsewhere" }] });
  expect(channelActivityTarget(app, "101")).toBeUndefined();
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, participants: [{ user_id: "1", session_id: "local" }] });
  expect(channelActivityTarget(app, "101")?.instanceId).toBe(instance.composite_instance_id);
  expect(renderToStaticMarkup(createElement(Action))).toBe("Playing");
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { application_id: app.id, location: instance.location });
  expect(renderToStaticMarkup(createElement(Action))).toBe("Start");
});

test("unloaded, restricted or mismatched activity snapshots cannot fall through to a fresh launch", () => {
  const filter = murmurhash3("2026-06-content-classification-embedded-activity-filter");
  const dm = { ...instance, location: { id: "201", channel_id: "201", kind: "pc" }, composite_instance_id: "pc:201:900" };
  emit("READY", { ...ready, cached_dm_activities: [dm], apex_experiments: { assignments: { 1: { "1": { assignments: [[filter, 1]] } } } } });
  expect(channelActivityTarget(app, "201")).toBeUndefined();
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...dm, content_classification: { loaded: true, data: { discord_classifications: 8 } } });
  expect(channelActivityTarget(app, "201")).toBeUndefined();
  const allowed = { ...dm, content_classification: { loaded: true, data: {} } };
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", allowed);
  expect(channelActivityTarget(app, "201")).toEqual({ channelId: "201", instanceId: "pc:201:900" });
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...allowed, location: { ...dm.location, guild_id: "100", kind: "gc" } });
  expect(channelActivityTarget(app, "201")).toBeUndefined();
});

const command = { application_id: app.id, type: 4, integration_types: [1], contexts: [1] };
const index = { applications: [{ id: app.id, bot_id: "4" }], application_commands: [command] };

test("Play in DM matches a single explicit global primary command and the verified app's bot", async () => {
  request.mockResolvedValueOnce({ status: 200, body: index });
  expect(await supportsActivityDM(WHITEBOARD_APPLICATION_ID, "4")).toBe(false);
  expect(await supportsActivityDM(app.id, "4")).toBe(true);
  expect(await supportsActivityDM(app.id, "5")).toBe(false);
  expect(request.mock.calls).toEqual([["GET", "/applications/42/application-command-index", null, undefined]]);
  emit("APPLICATION_COMMAND_INDEX_APPLICATION_STALE", {});
  request.mockResolvedValueOnce({ status: 200, body: { ...index, application_commands: [
    { ...command, application_id: "99" }, { ...command, guild_id: "100" }, { ...command, type: 1 },
    { ...command, contexts: [2] }, { ...command, integration_types: [0] }, { ...command, contexts: undefined, dm_permission: true },
  ] } });
  expect(await supportsActivityDM(app.id, "4")).toBe(false);
});

test("the secondary DM route must match the installed primary, not an unrelated or obsolete command", async () => {
  const primary = { ...command, name: "play", description: "", id: "1000", version: "10", handler: 2, contexts: [0, 1] };
  request.mockResolvedValue({ status: 200, body: { ...index, application_commands: [primary] } });
  for (const other of [{ integration_types: [0] }, { contexts: [0] }, { nsfw: true }, { guild_id: "100" }, { application_id: "99" }]) {
    expect(await supportsActivityDM(app.id, "4", { ...primary, ...other })).toBe(false);
  }
  expect(request).not.toHaveBeenCalled();
  expect(await supportsActivityDM(app.id, "4", primary)).toBe(true);
  for (const other of [{ id: "1001" }, { version: "11" }, { handler: 1 }]) {
    expect(await supportsActivityDM(app.id, "4", { ...primary, ...other })).toBe(false);
  }
  emit("APPLICATION_COMMAND_INDEX_APPLICATION_STALE", {});
  request.mockResolvedValueOnce({ status: 200, body: { ...index, application_commands: [primary, { ...primary, id: "1001" }] } });
  expect(await supportsActivityDM(app.id, "4", primary)).toBe(false);
});

test("known human, system, self and newly blocked recipients cannot open a bot DM", async () => {
  emit("READY", { ...ready, users: [...ready.users, { id: "5", bot: true, system: true }] });
  request.mockResolvedValue({ status: 200, body: { ...index, applications: [{ id: app.id }] } });
  for (const id of ["1", "2", "5"]) expect(await supportsActivityDM(app.id, id)).toBe(false);
  expect(request).not.toHaveBeenCalled();
  const pending = supportsActivityDM(app.id, "4");
  emit("RELATIONSHIP_ADD", { id: "4", type: RelationshipType.BLOCKED, user: { id: "4", bot: true } });
  expect(await pending).toBe(false);
});

test("an index without bot metadata can confirm a public bot but cannot survive revocation", async () => {
  request.mockResolvedValue({ status: 200, body: { ...index, applications: [{ id: app.id }] } });
  expect(await supportsActivityDM(app.id, "4")).toBe(true);
  const stale = supportsActivityDM(app.id, "4");
  emit("USER_APPLICATION_REMOVE", { application_id: app.id });
  expect(await stale).toBe(false);
});
