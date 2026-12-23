import { afterEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { useCommandRevision, type CommandIndex } from "@/stores/actions/composer";
import { fetchAuthorizations } from "@/stores/actions/connections";
import { emit } from "@/stores/dispatcher";
import { Permissions } from "@/utils/permissions";
import { idFromTimestamp } from "@/utils/snowflake";
import { installedGroups, installedSelection, launcherAccess, launcherIndexes, launcherStartLabel, onDemandCommands, profileCommands, resolveMention } from "./launcherCommands";
import { commandScore, launcherSearch, recentApps } from "./launcherData";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, NativeEvents: { onConnection: () => vi.fn() }, AppService: {}, proxied: (url: string) => url }));

const app = { id: "200", name: "Pixel", icon: null, integration_types_config: { 1: { oauth2_install_params: { scopes: ["applications.commands"] } } } };
const root = { id: "20", application_id: app.id, name: "world", description: "Start a world", type: 1, version: "2", integration_types: [1], contexts: [0, 2] };
const access = { channel: { id: "51", guild_id: "52", type: ChannelType.GUILD_TEXT }, userId: "53", roleIds: [], nsfwAllowed: false,
  grants: Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.USE_APPLICATION_COMMANDS };
const installed = { applications: [app], application_commands: [root] };
const blank = { applications: [], application_commands: [] };

function ready(grants = access.grants) {
  emit("READY", { user: { id: "53", nsfw_allowed: true }, users: [{ id: "2" }, { id: "3", bot: true }, { id: "4", system: true }],
    session_id: "local", guilds: [{ id: "52", name: "Garden", owner_id: "2", roles: [{ id: "52", permissions: String(grants) }, { id: "40", permissions: "0" }],
      members: [{ user_id: "53", roles: ["40"] }], channels: [{ id: "51", type: ChannelType.GUILD_TEXT }] }],
    private_channels: [
      { id: "101", type: ChannelType.DM, recipient_ids: ["2"] }, { id: "102", type: ChannelType.DM, recipient_ids: ["3"] },
      { id: "103", type: ChannelType.GROUP_DM, recipient_ids: ["2", "3"] }, { id: "104", type: ChannelType.DM, recipient_ids: ["4"] },
      { id: "105", type: ChannelType.DM, recipient_ids: ["2"], is_message_request: true },
    ] });
}

afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
});

function requireAccess(id: string) {
  const current = launcherAccess(id);
  if (!current) throw new Error(`Expected access to ${id}`);
  return current;
}

test("a selection loses authority when its role, channel write access, or command revision changes", () => {
  ready();
  const context = { applications: [app], application_commands: [{ ...root, integration_types: [0], default_member_permissions: "0", permissions: { roles: { 40: true } } }] };
  const indexes = { context, user: blank, revision: useCommandRevision.getState() };
  const command = resolveMention(indexes, requireAccess("51"), root.id, "world");
  expect(command?.available?.()).toBe(true);
  const member = { guild_id: "52", user: { id: "53" } };
  emit("GUILD_MEMBER_UPDATE", { ...member, roles: [] });
  expect(command?.available?.()).toBe(false);
  emit("GUILD_MEMBER_UPDATE", { ...member, roles: ["40"] });
  expect(command?.available?.()).toBe(true);
  emit("CHANNEL_UPDATE", { id: "51", permission_overwrites: [{ id: "53", type: 1, allow: "0", deny: String(Permissions.SEND_MESSAGES) }] });
  expect(command?.available?.()).toBe(false);
  emit("CHANNEL_UPDATE", { id: "51", permission_overwrites: [] });
  expect(command?.available?.()).toBe(true);
  emit("APPLICATION_COMMAND_PERMISSIONS_UPDATE", { guild_id: "52", id: root.id });
  expect(command?.available?.()).toBe(false);
  emit("GUILD_MEMBER_REMOVE", member);
  expect(launcherAccess("51")).toBeUndefined();
});

test("only a bot DM or eligible guild loads a context index; hidden and blocked conversations cannot launch", async () => {
  ready(access.grants & ~Permissions.USE_APPLICATION_COMMANDS);
  request.mockImplementation(async (_method, path) => ({ status: 200, body: path.startsWith("/users/") ? installed : blank }));
  const personal = await launcherIndexes("51");
  expect(installedGroups(personal, requireAccess("51")).get(app.id)?.commands[0]?.available?.()).toBe(true);
  const dm = await launcherIndexes("101");
  const selected = resolveMention(dm, requireAccess("101"), root.id, root.name);
  expect(selected?.available?.()).toBe(true);
  await launcherIndexes("103");
  await launcherIndexes("102");
  expect(request.mock.calls.map((call) => call[1])).toEqual(["/users/@me/application-command-index", "/channels/102/application-command-index"]);
  emit("RELATIONSHIP_ADD", { id: "2", type: 2, user: { id: "2" } });
  expect(selected?.available?.()).toBe(false);
  for (const id of ["101", "104", "105"]) await expect(launcherIndexes(id)).rejects.toMatchObject({ name: "AbortError" });
  expect(request).toHaveBeenCalledTimes(2);
});

test("recents ignore superseded command grants even when Discord returns them last", async () => {
  ready();
  request.mockResolvedValueOnce({ status: 200, body: [
    { id: "11", application: app, scopes: ["identify"] },
    { id: "10", application: app, scopes: ["applications.commands"] },
    { id: "12", application: { id: "300", name: "Sketch" }, scopes: ["applications.commands"] },
  ] });
  const { recent } = recentApps(new Map(), await fetchAuthorizations(), new Map(), Date.UTC(2026, 1, 1));
  expect(recent.map((entry) => entry.id)).toEqual(["300"]);
});

test("mixed installs never lend another command their authority and prefer an installed personal copy", () => {
  const denied = { ...root, integration_types: [0, 1], permissions: { user: false } };
  const context = { applications: [app], application_commands: [denied] };
  const personal = { ...root, version: "3", integration_types: [0, 1] };
  const commands = (user: CommandIndex) => installedGroups({ context, user, revision: 1 }, access).get(app.id)?.commands;
  expect(commands({ applications: [app], application_commands: [] })).toEqual([]);
  expect(commands({ applications: [app], application_commands: [{ ...root, id: "21", integration_types: [0] }] })).toEqual([]);
  expect(commands({ applications: [app], application_commands: [personal] })?.map((row) => row.root)).toEqual([personal]);
});

test("start buttons prefer the localized primary command without title-casing the rest of the name", () => {
  const primary = { ...root, type: 4, name: "open_my_RPG" };
  expect(launcherStartLabel(primary)).toBe("Open my RPG");
  expect(launcherStartLabel({ ...primary, name_localized: "ouvrir_mon_RPG" })).toBe("Ouvrir mon RPG");
  expect(launcherStartLabel({ ...primary, name_localized: "___" })).toBe("");
});

test("the launcher keeps the eligible personal primary, not a second root with different destinations", () => {
  const primary = { ...root, type: 4, name: "launch", contexts: [0, 1] };
  const guildOnly = { ...primary, id: "22", integration_types: [0], contexts: [0] };
  const context = { applications: [app], application_commands: [guildOnly] };
  const selected = (contexts: number[]) => installedGroups({ context, revision: 1,
    user: { applications: [app], application_commands: [{ ...primary, contexts }] } }, access).get(app.id)?.primary;
  expect(selected([0, 1])).toEqual(primary);
  expect(selected([1])).toBe(guildOnly);
});

test("profile IDs rank only available top-level chat commands from the correct bot, even in an adult channel", () => {
  const guild = { ...root, integration_types: [0] };
  const context = { applications: [{ ...app, bot_id: "77" }], application_commands: [
    guild, { ...guild, id: "21", name: "sky", name_localized: "cielo", description_localized: "Mirar" },
    { ...guild, id: "22", name: "private", permissions: { user: false } }, { ...guild, id: "23", name: "adult", nsfw: true },
    { ...guild, id: "24", name: "tools", options: [{ name: "info", type: 1, description: "More" }] },
    { ...guild, id: "25", name: "launch", type: 4 }, { ...guild, id: "26", name: "hidden", contexts: [2] },
  ] };
  const names = ["21", "20", "22", "23", "24", "25", "26", "21", "27"];
  const query = (bot: string, user: CommandIndex = blank) => profileCommands({ context, user, revision: 1 },
    { ...access, guildNsfw: true, nsfwAllowed: true }, app.id, bot, names);
  expect(query("77").map((command) => command.displayName)).toEqual(["cielo", "world"]);
  expect(query("77")[0].description).toBe("Mirar");
  expect(query("78")).toEqual([]);
  expect(query("77", installed).map((command) => command.name)).toEqual(["world"]);
  expect(profileCommands({ user: blank, revision: 1 }, access, app.id, "77", names)).toEqual([]);
});

test("public index previews are limited to this app's usable global user commands", () => {
  const mixed = { applications: [app], application_commands: [root, { ...root, name: "admin", integration_types: [0] },
    { ...root, name: "guild", guild_id: access.channel.guild_id }, { ...root, name: "forged", application_id: "201" },
    { ...root, name: "primary", type: 4 }, { ...root, name: "adult", nsfw: true }, { ...root, name: "private", contexts: [2] }] };
  expect(onDemandCommands(mixed, app, access).map((cmd) => cmd.name)).toEqual(["world"]);
  expect(onDemandCommands({ ...mixed, applications: [] }, app, access)).toEqual([]);
});

test("authorization alone never substitutes for the installed leaf and version", () => {
  const [picked] = onDemandCommands(installed, app, access);
  const resolve = (user: CommandIndex) => installedSelection(installedGroups({ revision: 1, user }, access).get(app.id), picked);
  expect(resolve(blank)).toBeUndefined();
  expect(resolve({ ...installed, application_commands: [{ ...root, version: "3" }] })).toBeUndefined();
  expect(resolve({ ...installed, application_commands: [{ ...root, name: "renamed" }] })).toBeUndefined();
  expect(resolve({ ...installed, application_commands: [{ ...root, nsfw: true }] })).toBeUndefined();
  const fresh = { ...root, description: "New description" };
  expect(resolve({ ...installed, application_commands: [fresh] })?.root).toBe(fresh);
});

test("local search excludes disabled commands, searches nested options and deduplicates installed directory hits", () => {
  const context = { applications: [app], application_commands: [{ ...root, integration_types: [0], name: "tools", options: [
    { name: "history", type: 1, description: "History", options: [{ name: "limit", type: 4, description: "Limit" }] },
  ] }, { ...root, integration_types: [0], id: "30", name: "tools-admin", default_member_permissions: "0" }] };
  const groups = installedGroups({ context, user: blank, revision: 0 }, access);
  const data = { access, groups, commandScores: new Map(), appScores: new Map(), recent: [], server: [], testMode: undefined, loading: false, error: false, revision: 0 };
  for (const query of ["to hi", "hist", "lim", "TOOLS"]) {
    expect(launcherSearch(data, query, [], []).commands.map((row) => row.command.name)).toEqual(["tools history"]);
  }
  expect(launcherSearch(data, "pixel", [app], [app, { ...app, id: "301", name: "Pixels" }]).apps.map((row) => row.id)).toEqual([app.id, "301"]);
});

test("localized search uses both spellings and descriptions without changing the installed command identity", () => {
  const translated = { ...root, name_localized: "welt", description_localized: "Karte erstellen", options: [
    { type: 3, name: "size", name_localized: "groesse", description: "Size" },
  ] };
  const user = { applications: [{ ...app, flags_new: "1073741824" }], application_commands: [translated] };
  const groups = installedGroups({ context: blank, user, revision: 1 }, access);
  const data = { access, groups, commandScores: new Map(), appScores: new Map(), recent: [], server: [], testMode: undefined, loading: false, error: false, revision: 1 };
  for (const query of ["world", "welt", "karte", "start", "size", "groesse", "world gro", "welt si"]) {
    expect(launcherSearch(data, query, [], []).commands.map((row) => row.command.displayName)).toEqual(["welt"]);
  }
  const group = groups.get(app.id);
  expect(group?.app.flags_new).toBe("1073741824");
  const [picked] = onDemandCommands(installed, app, access);
  expect(installedSelection(group, picked)?.displayName).toBe("welt");
  expect(installedSelection(group, { ...picked, name: "welt", displayName: "welt" })).toBeUndefined();
});

test("developer search uses the Activity card, not the public copy, and only the installed commands", () => {
  const card = { id: app.id, name: "Private Draft", embedded_surfaces: [0] };
  const groups = installedGroups({ context: blank, user: installed, revision: 0 }, access);
  const data = { access, groups, commandScores: new Map(), appScores: new Map(), testMode: undefined, developers: new Map([[app.id, card]]) };
  expect(launcherSearch(data, "priv", [card], [app])).toEqual({ commands: [], apps: [card] });
  expect(launcherSearch(data, "pixel", [], [app]).apps).toEqual([]);
  expect(launcherSearch(data, "world", [card], []).commands.map((row) => row.command.name)).toEqual(["world"]);
  expect(groups.get(app.id)?.primary).toBeUndefined();
});

test("search prefers the test activity over stale directory and installed metadata without granting any commands", () => {
  const activity = { id: app.id, name: "Private activity", embedded_surfaces: [0], embedded_activity_config: { supported_platforms: ["web"] } };
  const groups = installedGroups({ context: blank, user: { applications: [app], application_commands: [] }, revision: 0 }, access);
  const data = { access, groups, commandScores: new Map(), appScores: new Map(), recent: [], server: [], loading: false, error: false, revision: 0,
    testMode: { app: activity, activity: true, authorizationGeneration: 1 } };
  expect(launcherSearch(data, "priv", [activity], [app])).toEqual({ commands: [], apps: [activity] });
  expect(launcherSearch(data, "priv", [], [app])).toEqual({ commands: [], apps: [] });
  expect(groups.get(app.id)?.primary).toBeUndefined();
});

test("a second index cannot turn an explicit command denial into an executable guild command", () => {
  const guildOnly = { ...root, integration_types: [0] };
  const groups = installedGroups({ revision: 0, context: { applications: [app], application_commands: [{ ...guildOnly, permissions: { user: false } }] },
    user: { applications: [app], application_commands: [guildOnly] } }, access);
  expect(groups.get(app.id)?.commands).toEqual([]);
});

test("newest scoped grants lead recents without changing server membership or granting a command", () => {
  const now = Date.UTC(2026, 10, 4);
  const groups = installedGroups({ context: { applications: [app], application_commands: [{ ...root, guild_id: "52", integration_types: [0] }] }, user: blank, revision: 0 }, access);
  const grant = { application: { id: "201", name: "Other" }, id: idFromTimestamp(now), connectedGame: false, scopes: ["applications.commands"] };
  const { recent, server } = recentApps(groups, [grant, { ...grant, scopes: ["identify"], application: { id: "202", name: "Login" } }],
    new Map([[app.id, { latest: now - 1, score: 900 }]]), now);
  expect(recent.map((row) => row.id)).toEqual(["201", "200"]);
  expect(server.map((row) => row.id)).toEqual(["200"]);
  expect(groups.has("201")).toBe(false);
  const command = groups.get(app.id)?.commands[0];
  if (!command) throw new Error("Missing guild command");
  expect(commandScore(new Map([["20:51", { latest: now, score: 100 }], ["20:52", { latest: now, score: 4 }]]), command)).toBe(4);
});
