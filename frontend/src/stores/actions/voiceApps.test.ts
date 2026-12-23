import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { getChannel } from "../channel";
import { dispatch, emit } from "../dispatcher";
import { saveChannel } from "./guilds";
import { loadVoiceApps } from "./voiceApps";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (s: string) => s }));

const actor = { id: "9", username: "Tester", discriminator: "0", avatar: null };
const guildId = "50";
const room = { id: "51", guild_id: guildId, type: ChannelType.GUILD_VOICE, name: "Garden", application_id: "77", bitrate: 80000 };
const manage = Permissions.VIEW_CHANNEL | Permissions.MANAGE_CHANNELS;
const rollout = murmurhash3("2026-07-vibegrations-guild");
const shared = { id: "project", owner_user_id: "10", name: "Sketch", guild_id: guildId, application_id: "101",
  preview_application_id: "102", flags: 1, has_full_access: true };
const owned = { id: "mine", owner_user_id: actor.id, name: "Art", application_id: "103" };
const active = () => true;
const writes = () => native.request.mock.calls.filter(([method]) => method !== "GET");

function ready(grants = manage, bucket = 1, features: string[] = []) {
  emit("READY", { user: actor, session_id: "session", auth_session_id_hash: "hash",
    apex_experiments: { assignments: { 1: { [actor.id]: { assignments: [[rollout, 0, 8]] } } } },
    guilds: [{ id: guildId, owner_id: "10", name: "Server", joined_at: "2024-01-01", features, experiments: { assignments: [[rollout, bucket]] },
      roles: [{ id: guildId, position: 0, permissions: String(grants) }], members: [{ user_id: actor.id, roles: [] }],
      channels: [room, { ...room, id: "52", type: ChannelType.GUILD_STAGE_VOICE }, { ...room, id: "53" }] }] });
}

function list(guild: unknown[] = [shared], mine: unknown[] = [owned], surfaces = [2]) {
  native.request.mockImplementation((method, path, query, body) => {
    if (path === "/conjure/users/@me/projects") return { status: 200, body: mine };
    if (path === "/conjure/projects" && query?.guild_id?.[0] === guildId) return { status: 200, body: guild };
    if (path === "/applications/public") return { status: 200, body: query.application_ids.map((id: string) => ({
      id, name: id === "77" ? "Retired" : `App ${id}`, icon: "abc", embedded_surfaces: id === "101" ? surfaces : [2],
    })) };
    if (method === "PATCH" && path === "/channels/51") return { status: 200, body: { ...room, ...body } };
    return { status: 404 };
  });
}

beforeEach(() => { ready(); list(); });
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("only eligible live apps appear, even if a preview or an unavailable current app advertises voice support", async () => {
  list([shared, { ...shared, application_id: "104", flags: 2 }, { ...shared, application_id: "105", has_full_access: false },
    { ...shared, application_id: "106", guild_id: "60", preview_guild_id: guildId }, { ...shared, application_id: null }],
  [owned, { ...owned, id: "other", application_id: "107", guild_id: "60" }, { ...owned, id: "preview", application_id: "108",
    name: "Board", guild_id: "60", preview_guild_id: guildId }, { ...owned, id: "collision", application_id: "102" }]);
  const choices = await loadVoiceApps(guildId, room.id, active);
  expect(choices.rows.map(row => row.id)).toEqual(["103", "108", "101"]);
  expect(choices.current?.name).toBe("Retired");
  for (const id of ["77", "102", "104", "105", "106", "107"]) expect(choices.select(id)).toBeUndefined();
  list([shared], [], [0, 1]);
  expect((await loadVoiceApps(guildId, room.id, active)).rows).toEqual([]);
  expect(writes()).toEqual([]);
});

test("selecting and explicitly clearing round-trip with other edits, without bot permission grants", async () => {
  const choices = await loadVoiceApps(guildId, room.id, active);
  const voiceApp = choices.select(shared.application_id);
  assert.isDefined(voiceApp);
  expect(writes()).toEqual([]);
  await saveChannel(room.id, { voiceApp, user_limit: 4 });
  expect(getChannel(room.id)).toMatchObject({ name: "Garden", user_limit: 4, application_id: "101", bitrate: 80000 });
  list([], []);
  const unavailable = await loadVoiceApps(guildId, room.id, active);
  await saveChannel(room.id, { voiceApp: unavailable.select(null) });
  expect(writes()).toEqual([["PATCH", "/channels/51", null, { application_id: "101", user_limit: 4 }],
    ["PATCH", "/channels/51", null, { application_id: null }]]);
  expect(getChannel(room.id)?.application_id).toBeUndefined();
  expect(getChannel(room.id)?.user_limit).toBe(4);
});

test("non-managers, Stage, internal servers and untreated users cannot read projects", async () => {
  await expect(loadVoiceApps(guildId, "52", active)).rejects.toThrow();
  for (const grants of [Permissions.VIEW_CHANNEL, Permissions.MANAGE_CHANNELS]) {
    ready(grants);
    await expect(loadVoiceApps(guildId, room.id, active)).rejects.toThrow();
  }
  ready(manage, 1, ["INTERNAL_EMPLOYEE_ONLY"]);
  await expect(loadVoiceApps(guildId, room.id, active)).rejects.toThrow();
  ready(manage, 2);
  await expect(loadVoiceApps(guildId, room.id, active)).rejects.toThrow();
  expect(native.request).not.toHaveBeenCalled();
});

test("rechecks sharing, publication, surface and picker lifetime before saving", async () => {
  let mounted = true;
  const voiceApp = (await loadVoiceApps(guildId, room.id, () => mounted)).select("101");
  assert.isDefined(voiceApp);
  await expect(saveChannel("53", { voiceApp })).rejects.toThrow();
  for (const projects of [[], [{ ...shared, has_full_access: false }], [{ ...shared, id: "replacement" }], [{ ...shared, application_id: "102" }]]) {
    list(projects);
    await expect(saveChannel(room.id, { voiceApp })).rejects.toThrow();
  }
  list([shared], [], [1]);
  await expect(saveChannel(room.id, { voiceApp })).rejects.toThrow();
  list();
  mounted = false;
  await expect(saveChannel(room.id, { voiceApp })).rejects.toThrow();
  expect(writes()).toEqual([]);
});

test("a stale clear cannot remove a new assignment or survive loss of access", async () => {
  for (const revoke of [() => emit("CHANNEL_UPDATE", { ...room, application_id: "91" }), () => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" }),
    () => emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [{ id: actor.id, type: 1, deny: String(Permissions.MANAGE_CHANNELS), allow: "0" }] })]) {
    ready();
    const voiceApp = (await loadVoiceApps(guildId, room.id, active)).select(null);
    assert.isDefined(voiceApp);
    revoke();
    await expect(saveChannel(room.id, { voiceApp })).rejects.toThrow();
  }
  expect(writes()).toEqual([]);
});

test("removing the project during a verification prompt prevents replay", async () => {
  const voiceApp = (await loadVoiceApps(guildId, room.id, active)).select("101");
  assert.isDefined(voiceApp);
  const handle = native.request.getMockImplementation();
  native.request.mockImplementation((method, ...rest) => method === "PATCH" ? { status: 401,
    body: { code: 60003, mfa: { ticket: "session", methods: [{ type: "totp" }] } } } : handle?.(method, ...rest));
  prompt.mockImplementationOnce(async (challenge, verify) => {
    dispatch({ t: "CONJURING_PROJECT_UPDATE", s: 1, d: { project_id: shared.id, removed: true } });
    return verify({ ticket: challenge.ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(saveChannel(room.id, { voiceApp })).rejects.toMatchObject({ name: "AbortError" });
  expect(prompt).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
});
