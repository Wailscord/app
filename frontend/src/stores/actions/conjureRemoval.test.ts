import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { canInstallApp } from "./appInstall";
import { prepareAppRemoval, type RemovalSource } from "./conjureRemoval";
import { fetchGuildIntegrations, type AppIntegration } from "./guildIntegrations";

const native = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (s: string) => s }));
const actor = { id: "9", username: "Tester", discriminator: "0", avatar: null };
const project = "900";
const guildId = "50";
const variant = murmurhash3("2026-07-vibegrations-guild"), user = murmurhash3("2026-07-vibegrations-user");
const permissions = Permissions.VIEW_CHANNEL | Permissions.MANAGE_GUILD | Permissions.MANAGE_CHANNELS;
function installation(id: string, appId: string, name: string): AppIntegration {
  const bot = { id: appId, username: name, bot: true, global_name: null, discriminator: "1234", avatar: null };
  return { id, type: "discord", application: { id: appId, name, bot }, scopes: ["bot"] };
}
const main = installation("70", "101", "Clock"), preview = installation("71", "102", "Clock (Preview)");
const lookalike = installation("72", "103", "Clock Tools");
const rows = [main, preview, lookalike];
const apps = new Map(rows.map((row) => [row.application.id, row]));
const room: Channel = { id: "51", name: "time", type: ChannelType.GUILD_APP, application_id: "101", guild_id: guildId };
const second = { ...room, id: "52", name: "zones" };
const kept = { ...room, id: "53", name: "alarm", permission_overwrites: [{ id: actor.id, type: 1, allow: "0", deny: String(Permissions.MANAGE_CHANNELS) }] };
function ready(bucket = 1, enabled = 0, channels: unknown[] = [room, second], mask = permissions, peerRole = "11") {
  emit("READY", { user: actor, session_id: "session", auth_session_id_hash: "hash", users: rows.map((r) => r.application.bot),
    apex_experiments: { assignments: { 1: { [actor.id]: { assignments: [[variant, 0, 8], [user, enabled]] } } } },
    guilds: [{ id: guildId, name: "Server", experiments: { assignments: [[variant, bucket]] }, joined_at: "2024-01-01",
      owner_id: "10", features: [], roles: [{ id: guildId, position: 0, permissions: "0" }, { id: "11", position: 1, permissions: "0" },
        { id: "13", position: 2, permissions: String(mask) }],
      members: [{ user_id: actor.id, roles: ["13"] }, ...rows.map((r) => ({ user_id: r.application.id, roles: [r === preview ? peerRole : "11"] }))],
      channels }] });
}
const live = () => true;
const source = (row = main): RemovalSource => ({ kind: "integration", row, apps });
const channel: RemovalSource = { kind: "channel", channel: room };
const single = { channels: false, preview: false, rest: false };
const writes = () => native.request.mock.calls.filter(([method]) => method !== "GET");
const removal = async (target: RemovalSource) => {
  const plan = await prepareAppRemoval(guildId, target, live);
  if (!plan) throw new Error("Project classified as a regular app");
  return plan;
};

beforeEach(() => {
  ready();
  native.request.mockImplementation(async (method: string, path: string, query) => {
    if (path === "/applications/public") return { status: 200, body: rows.filter((r) => query.application_ids.includes(r.application.id)).map((r) =>
      ({ ...r.application, conjure_project_id: r === lookalike ? "901" : project })) };
    if (path === "/guilds/50/integrations") return { status: 200, body: rows };
    return { status: method === "GET" ? 404 : 204 };
  });
});
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test.each([[0, 1, false], [1, 0, true], [2, 0, false], [2, 1, true]])("project listing treatment %i and user %i", async (guild, client, expected) => {
  ready(guild, client);
  const result = await fetchGuildIntegrations(guildId, live);
  expect(result.apps.get("101")?.application.conjure_project_id).toBe(expected ? project : undefined);
  const card = { id: "101", name: "Clock", install_params: { scopes: ["bot"] } };
  expect(canInstallApp(card)).toBe(!expected);
  expect(canInstallApp({ ...card, id: "104" })).toBe(true);
  expect(native.request.mock.calls.some(([, path]) => path === "/applications/public")).toBe(expected);
});

test("server hydration limits each request to 50 IDs and ignores unrequested results", async () => {
  const many = Array.from({ length: 51 }, (_, n) => installation(String(n + 50), String(101 + n), `App ${n}`));
  native.request.mockResolvedValueOnce({ status: 200, body: many });
  native.request.mockResolvedValueOnce({ status: 200, body: [{ ...many[50].application, conjure_project_id: project }] });
  const result = await fetchGuildIntegrations(guildId, live);
  expect(native.request.mock.calls.slice(1).map(([, , query]) => query.application_ids.length)).toEqual([50, 1]);
  expect(result.apps.get("151")?.application.conjure_project_id).toBeUndefined();
  expect(canInstallApp({ id: "151", name: "App 50", install_params: { scopes: ["bot"] } })).toBe(true);
});

test("hidden app channels never leak into names or a bulk removal", async () => {
  ready(1, 0, [room, { ...kept, permission_overwrites: [{ id: actor.id, type: 1, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }] }]);
  const plan = await removal(source());
  expect(plan.channels).toEqual([]);
  expect(plan.kept).toEqual([]);
  await expect(plan.submit({ ...single, channels: true })).rejects.toMatchObject({ name: "AbortError" });
  expect(writes()).toEqual([]);
});

test("unpublish names only the verified project peer and separates protected channels", async () => {
  ready(0, 0, [room, kept, { ...room, id: "54", application_id: "103", name: "unrelated" }]);
  const plan = await removal(source());
  expect(plan.channels.map((c) => c.name)).toEqual(["time"]);
  expect(plan.kept.map((c) => c.name)).toEqual(["alarm"]);
  expect(plan.preview).toEqual({ name: "Clock (Preview)", removable: true });
  await plan.submit({ ...single, channels: true });
  expect(writes()).toEqual([["POST", "/conjure/projects/900/unpublish", null,
    { guild_id: guildId, delete_channels: true, also_remove_preview_bot: false }]]);
});

test("unpublishing can keep channels and remove both bots", async () => {
  await (await removal(source())).submit({ ...single, preview: true });
  expect(writes()).toEqual([["POST", "/conjure/projects/900/unpublish", null,
    { guild_id: guildId, delete_channels: false, also_remove_preview_bot: true }]]);
});

test("preview removal never unpublishes the live project from settings or the kick prompt", async () => {
  const plan = await removal(source(preview));
  expect(plan.isPreview).toBe(true);
  await plan.submit(single);
  await (await removal({ kind: "kick", botId: "102", canKick: live })).submit(single);
  expect(writes()).toEqual([["DELETE", "/guilds/50/integrations/71", null, undefined], ["DELETE", "/guilds/50/members/102", null, undefined]]);
});

test("app channel deletion has separate channel-only and whole-project requests", async () => {
  const plan = await removal(channel);
  expect(plan.canRemoveRest).toBe(true);
  await plan.submit({ ...single, rest: true });
  await (await removal(channel)).submit(single);
  expect(writes()).toEqual([["POST", "/conjure/projects/900/unpublish", null, { guild_id: guildId, also_remove_preview_bot: true }],
    ["DELETE", "/channels/51", null, undefined]]);
});

test("channel-only managers, protected siblings and higher preview roles block combined deletion", async () => {
  for (const [rooms, mask, peer] of [[[room], permissions & ~Permissions.MANAGE_GUILD, "11"], [[room, kept], permissions, "11"],
    [[room], permissions, "13"]] as const) {
    ready(1, 1, [...rooms], mask, peer);
    const plan = await removal(channel);
    expect(plan.canRemoveRest).toBe(false);
    await expect(plan.submit({ ...single, rest: true })).rejects.toMatchObject({ name: "AbortError" });
  }
  await expect((await removal(source())).submit({ ...single, preview: true })).rejects.toMatchObject({ name: "AbortError" });
  expect(writes()).toEqual([]);
});

test("the app plan expires if a channel is replaced, permission changes, or the actor signs in again", async () => {
  for (const change of [() => emit("CHANNEL_UPDATE", { ...second, application_id: "103" }),
    () => emit("CHANNEL_UPDATE", { ...kept, id: second.id, name: second.name }), () => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" })]) {
    ready();
    const plan = await removal(source());
    change();
    await expect(plan.submit({ ...single, channels: true })).rejects.toMatchObject({ name: "AbortError" });
  }
  expect(writes()).toEqual([]);
});

test("an old kick dialog cannot unpublish after a role demotion or account switch", async () => {
  let allowed = true;
  const plan = await removal({ kind: "kick", botId: "101", canKick: () => allowed });
  allowed = false;
  await expect(plan.submit(single)).rejects.toMatchObject({ name: "AbortError" });
  const next = await removal(source());
  ready();
  await expect(next.submit(single)).rejects.toMatchObject({ name: "AbortError" });
  expect(writes()).toEqual([]);
});

test("an ambiguous, absent or malformed public identity never falls through to plain deletion", async () => {
  for (const body of [[], [main.application, main.application], [{ ...main.application, conjure_project_id: "../other" }]]) {
    native.request.mockResolvedValueOnce({ status: 200, body });
    await expect(prepareAppRemoval(guildId, source(), live)).rejects.toBeInstanceOf(Error);
  }
  native.request.mockResolvedValueOnce({ status: 200, body: [main.application] });
  expect(await prepareAppRemoval(guildId, source(), live)).toBeNull();
  expect(writes()).toEqual([]);
});

test("removing a project from its own menu unpublishes the live app", async () => {
  const plan = await removal({ kind: "project", applicationId: "101" });
  expect(plan.isPreview).toBe(false);
  await plan.submit({ ...single, channels: true });
  expect(writes()).toEqual([["POST", "/conjure/projects/900/unpublish", null,
    { guild_id: guildId, delete_channels: true, also_remove_preview_bot: false }]]);
});
