import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { GAME_INVITES } from "../forum";
import { getGuild } from "../guild";
import { canCloneChannel, channelCreationLifetime, channelWebContent, navigateAfterCreation, supportsCreation } from "./channelCreation";
import { channelInviteGames, storeChannelApplications } from "./channelCreationChoices";
import { createGuildChannel } from "./channels";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const guildId = "50";
const actor = { id: "9", username: "Tester", discriminator: "0", avatar: null };
const manage = Permissions.MANAGE_CHANNELS | Permissions.MANAGE_ROLES | Permissions.CONNECT | STAGE_MODERATOR;
const view = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY;
const team = { type: 0, id: "13" } as const;
const friend = { type: 1, id: "11" } as const;
const everyone = { type: 0, id: guildId } as const;
const category: Channel = { id: "51", name: "Projects", type: ChannelType.GUILD_CATEGORY, guild_id: guildId };
const source: Channel = {
  id: "52", name: "source", type: ChannelType.GUILD_VOICE, guild_id: guildId, parent_id: category.id, user_limit: 5,
  bitrate: 96000, flags: (1 << 24) | (1 << 21), permission_overwrites: [{ ...team, allow: "1024", deny: "0" }],
  topic: "not copied", rtc_region: "us-east", nsfw: true,
};
const rollout = ["2026-06-game-invites-channel", "2026-10-pinot-admin", "2026-10-pinot-channel-discoverable", "2026-07-app-channels"];
const active = () => true;
function ready(features: string[] = [], mask = manage, enabled: string[] = [], clone = source) {
  const hashes = enabled.map(name => murmurhash3(name));
  emit("READY", { user: actor, session_id: "session", auth_session_id_hash: "hash",
    apex_experiments: { assignments: { 1: { [actor.id]: { assignments: hashes.map(hash => [hash, 0, 8]) } } } },
    guilds: [{ id: guildId, name: "Server", joined_at: "2024-01-01", owner_id: "10", features,
      experiments: { assignments: hashes.map(hash => [hash, 1]) }, channels: [category, clone],
      roles: [{ id: guildId, position: 0, permissions: String(view) }, { id: team.id, position: 1, permissions: String(mask) }],
      members: [{ user_id: actor.id, roles: [team.id] }, { user_id: friend.id, roles: [] }] }] });
  const guild = getGuild(guildId);
  if (!guild) throw new Error("Missing guild");
  return guild;
}
function accept() {
  service.request.mockImplementationOnce((_method, _url, _query, body) => ({ status: 201, body: { ...body, id: "90", guild_id: guildId } }));
}
function challenge(change: () => void) {
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "session", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (request, verify) => {
    change();
    return verify({ ticket: request.ticket, mfa_type: "totp", data: "123456" });
  });
}
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("announcement, stage and media eligibility are independent of ordinary forum access", () => {
  const guild = ready();
  expect(supportsCreation(guild, ChannelType.GUILD_FORUM)).toBe(true);
  expect(supportsCreation(guild, ChannelType.GUILD_FORUM, true)).toBe(false);
  expect(supportsCreation(guild, ChannelType.GUILD_APP)).toBe(false);
  expect(supportsCreation(guild, ChannelType.GUILD_STORE)).toBe(false);
  const community = ready(["COMMUNITY"], Permissions.MANAGE_CHANNELS);
  expect(supportsCreation(community, ChannelType.GUILD_ANNOUNCEMENT)).toBe(false);
  expect(supportsCreation(community, ChannelType.GUILD_STAGE_VOICE)).toBe(false);
  expect(supportsCreation(community, ChannelType.GUILD_MEDIA)).toBe(false);
  expect(supportsCreation(ready(["CREATOR_MONETIZABLE"]), ChannelType.GUILD_MEDIA)).toBe(false);
  expect(supportsCreation(ready(["COMMUNITY", "CREATOR_MONETIZABLE_PROVISIONAL"]), ChannelType.GUILD_MEDIA)).toBe(true);
  expect(supportsCreation(ready(["INTERNAL_EMPLOYEE_ONLY"]), ChannelType.GUILD_MEDIA)).toBe(true);
  expect(navigateAfterCreation(ChannelType.GUILD_STAGE_VOICE)).toBe(false);
  expect(navigateAfterCreation(ChannelType.GUILD_VOICE)).toBe(false);
  expect(navigateAfterCreation(ChannelType.GUILD_STORE)).toBe(false);
  expect(navigateAfterCreation(ChannelType.GUILD_CATEGORY)).toBe(false);
  expect(navigateAfterCreation(ChannelType.GUILD_MEDIA)).toBe(true);
});

test("private categories grant both voice and text access without duplicating a selected creator role", async () => {
  ready();
  accept();
  const access = String(Permissions.CONNECT | Permissions.VIEW_CHANNEL);
  const created = await createGuildChannel(guildId, "The Studio", ChannelType.GUILD_CATEGORY, null, true, undefined, { targets: [team, friend] });
  expect(created.permission_overwrites).toEqual([
    { ...everyone, deny: access, allow: "0" }, { ...team, deny: "0", allow: access }, { ...friend, deny: "0", allow: access },
  ]);
  for (const target of [everyone, { type: 1, id: actor.id } as const, { type: 1, id: "404" } as const]) {
    await expect(createGuildChannel(guildId, "denied", ChannelType.GUILD_TEXT, null, true, undefined, { targets: [target] })).rejects.toThrow();
  }
  expect(service.request).toHaveBeenCalledOnce();
});

test("announcements deny default sending, stages only grant moderator permissions", async () => {
  ready(["NEWS"]);
  accept();
  const news = await createGuildChannel(guildId, "updates", ChannelType.GUILD_ANNOUNCEMENT);
  expect(news.permission_overwrites).toEqual([{ ...everyone, allow: "0", deny: String(Permissions.SEND_MESSAGES) }]);
  ready(["COMMUNITY"]);
  accept();
  const stage = await createGuildChannel(guildId, "Talk", ChannelType.GUILD_STAGE_VOICE, null, false, undefined, { targets: [friend] });
  expect(stage.permission_overwrites).toEqual([{ ...friend, allow: String(STAGE_MODERATOR), deny: "0" }]);
  await expect(createGuildChannel(guildId, "Talk", ChannelType.GUILD_STAGE_VOICE, null, false, undefined, { targets: [team] })).rejects.toThrow();
  await expect(createGuildChannel(guildId, "Talk", ChannelType.GUILD_STAGE_VOICE, null, true)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("duplicate copies only voice settings, access, parent and web exclusions", async () => {
  ready();
  expect(canCloneChannel(source)).toBe(true);
  accept();
  await createGuildChannel(guildId, "Another room", ChannelType.GUILD_VOICE, category.id, false, undefined, { clone: source });
  expect(service.request).toHaveBeenCalledWith("POST", "/guilds/50/channels", null, {
    name: "Another room", type: 2, parent_id: category.id, permission_overwrites: source.permission_overwrites,
    bitrate: 96000, user_limit: 5, flags: 1 << 24,
  });
  const defaults = { ...source, bitrate: 64000, user_limit: 0, flags: GAME_INVITES };
  ready([], manage, [], defaults);
  accept();
  await createGuildChannel(guildId, "Room", ChannelType.GUILD_VOICE, category.id, false, undefined, { clone: defaults });
  expect(service.request.mock.calls[1][3]).toEqual({ name: "Room", type: 2, parent_id: category.id, permission_overwrites: source.permission_overwrites });
});

test("source, recipients, permissions and session must still be current at the MFA retry", async () => {
  for (const revoke of [() => emit("CHANNEL_DELETE", source), () => emit("CHANNEL_UPDATE", { ...source, permission_overwrites: [] }),
    () => emit("CHANNEL_UPDATE", { ...category, permission_overwrites: [{ ...everyone, allow: "0", deny: String(Permissions.MANAGE_CHANNELS) }] }),
    () => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" })]) {
    ready();
    challenge(revoke);
    await expect(createGuildChannel(guildId, "new", ChannelType.GUILD_VOICE, category.id, false, undefined, { clone: source })).rejects.toThrow();
  }
  ready();
  challenge(() => emit("GUILD_MEMBER_REMOVE", { guild_id: guildId, user: { id: friend.id } }));
  await expect(createGuildChannel(guildId, "new", ChannelType.GUILD_TEXT, null, true, undefined, { targets: [friend] })).rejects.toThrow();
  expect(prompt).toHaveBeenCalledTimes(5);
  expect(service.requestWithOptions).not.toHaveBeenCalled();
});

test("a previous modal cannot write after reconnect, or accept a misdirected response", async () => {
  ready();
  const mounted = channelCreationLifetime();
  ready();
  await expect(createGuildChannel(guildId, "general", ChannelType.GUILD_TEXT, null, false, undefined, { mounted })).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValueOnce({ status: 201, body: { id: "90", guild_id: "60", type: 0 } });
  await expect(createGuildChannel(guildId, "general", ChannelType.GUILD_TEXT)).rejects.toThrow();
  expect(getChannel("90")).toBeUndefined();
});

test("LFG uses default autocomplete and sends a game forum with the fixed tag and selected exclusions", async () => {
  ready([], manage | Permissions.MANAGE_GUILD, rollout);
  service.request.mockResolvedValueOnce({ status: 200, body: [{ id: "78", name: "Game" }] });
  const [game] = await channelInviteGames(guildId, null, "game", active);
  expect(service.request.mock.calls[0]).toEqual(["GET", "/games/autocomplete", { q: ["game"], filter_group: ["default"] }, undefined]);
  accept();
  await createGuildChannel(guildId, "playing", ChannelType.GUILD_FORUM, null, false, undefined, { gameId: game.id, contentFlags: 1 << 25 });
  expect(service.request.mock.calls[1][3]).toEqual({ type: 15, name: "playing", game_id: "78", available_tags: [{ name: "No Mic" }],
    flags: GAME_INVITES | (1 << 25), permission_overwrites: [] });
  ready([], manage, rollout);
  await expect(createGuildChannel(guildId, "playing", ChannelType.GUILD_FORUM, null, false, undefined, { contentFlags: 1 << 25 })).rejects.toThrow();
  ready();
  await expect(createGuildChannel(guildId, "playing", ChannelType.GUILD_FORUM, null, false, undefined, { gameId: game.id })).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("web content honors private parents, announcement exceptions and server-wide settings", () => {
  const guild = ready(["NEWS", "SWP_CHANNEL_MESSAGES_DISABLED"], manage | Permissions.MANAGE_GUILD, rollout);
  const privateParent = { ...category, permission_overwrites: [{ ...everyone, allow: "0", deny: String(Permissions.READ_MESSAGE_HISTORY) }] };
  expect(channelWebContent(guild, privateParent, ChannelType.GUILD_TEXT, false)).toMatchObject({ hidden: true, writable: false });
  expect(channelWebContent(guild, privateParent, ChannelType.GUILD_ANNOUNCEMENT, false)).toMatchObject({ hidden: false, writable: true,
    options: [0, 3 << 24], server: 1 << 25 });
  expect(channelWebContent(guild, undefined, ChannelType.GUILD_APP, false)).toBeUndefined();
  expect(channelWebContent(ready([], manage, [rollout[1]]), undefined, ChannelType.GUILD_TEXT, false)).toBeUndefined();
});

test("store SKUs and branches stay bound to the selected application and guild", async () => {
  ready(["COMMERCE"]);
  service.request.mockResolvedValueOnce({ status: 200, body: [{ id: "60", name: "Game", guild_id: guildId }] })
    .mockResolvedValueOnce({ status: 200, body: [{ id: "61", application_id: "60", name: "Full" }, { id: "62", application_id: "65", name: "Wrong" }] })
    .mockResolvedValueOnce({ status: 200, body: [{ id: "63", name: "Beta" }] });
  const apps = await storeChannelApplications(guildId, null, active);
  const products = await apps.load("60");
  expect(() => products.select("62", null)).toThrow();
  expect(() => products.select("61", "60")).toThrow();
  const store = products.select("61", "63");
  await expect(createGuildChannel(guildId, "Shop", ChannelType.GUILD_STORE, category.id, false, undefined, { store })).rejects.toThrow();
  accept();
  await createGuildChannel(guildId, "Shop", ChannelType.GUILD_STORE, null, false, undefined, { store });
  expect(service.request.mock.calls.map(call => call[1])).toEqual(["/guilds/50/applications", "/applications/60/skus", "/applications/60/branches", "/guilds/50/channels"]);
  expect(service.request.mock.calls[3][3]).toEqual({ name: "Shop", type: 6, sku_id: "61", branch_id: "63", permission_overwrites: [] });
});
