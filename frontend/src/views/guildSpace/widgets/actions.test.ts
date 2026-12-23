import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { ME } from "@/platform/mock/fixtures/users";
import { getChannel, getGuild } from "@/stores";
import { emit } from "@/stores/dispatcher";
import { Permissions as P } from "@/utils/permissions";
import { gameIsRestricted } from "@/discord/games";
import { fetchWidgetGames, saveLeaderboardNotifications, saveWhiteboardRoles } from "./actions";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: { request: service.request } }));
const guildId = "100";
const channel = { id: "200", type: ChannelType.GUILD_TEXT, guild_id: guildId };
function ready(permissions = P.MANAGE_GUILD | P.MANAGE_ROLES | P.VIEW_CHANNEL) {
  emit("READY", { user: ME, guilds: [{ id: guildId, name: "Server", owner_id: "other", features: [], channels: [channel], system_channel_id: channel.id, system_channel_flags: 1025,
    roles: [{ id: guildId, position: 0, permissions: String(permissions) }, { id: "role", position: 1, permissions: "0" }], members: [{ user_id: ME.id, roles: [] }] }] });
}
beforeEach(() => { service.request.mockReset(); ready(); });
afterEach(() => { emit("READY", { user: ME, guilds: [] }); });

test("saving Whiteboard roles writes the hidden channel and preserves unrelated permission state", async () => {
  const member = { id: "person", type: 1, allow: "8192", deny: "1024" };
  emit("CHANNEL_UPDATE", { ...channel, permission_overwrites: [{ id: guildId, type: 0, allow: "32", deny: "64" }, member] });
  const expected = [{ id: guildId, type: 0, allow: "32", deny: "549755813952" }, member, { id: "role", type: 0, allow: "549755813888", deny: "0" }];
  service.request.mockResolvedValue({ status: 200, body: { ...channel, permission_overwrites: expected } });
  await saveWhiteboardRoles(channel.id, ["role"]);
  expect(service.request).toHaveBeenCalledWith("PATCH", "/channels/200", null, { permission_overwrites: expected });
  expect(getChannel(channel.id)?.permission_overwrites).toEqual(expected);
});

test("permission loss, deleted roles and missing channels reject Whiteboard edits before a write", async () => {
  ready(P.VIEW_CHANNEL);
  await expect(saveWhiteboardRoles(channel.id, ["role"])).rejects.toThrow(/permission/i);
  ready();
  await expect(saveWhiteboardRoles(channel.id, ["deleted"])).rejects.toThrow(/role/i);
  await expect(saveWhiteboardRoles("missing", [])).rejects.toThrow(/permission/i);
  expect(service.request).not.toHaveBeenCalled();
});

test("failed Whiteboard writes leave saved permission state unchanged", async () => {
  const before = [{ id: guildId, type: 0 as const, allow: "1024", deny: "0" }];
  emit("CHANNEL_UPDATE", { ...channel, permission_overwrites: before });
  service.request.mockResolvedValue({ status: 403, body: { message: "Permission changed" } });
  await expect(saveWhiteboardRoles(channel.id, ["role"])).rejects.toThrow("Permission changed");
  expect(getChannel(channel.id)?.permission_overwrites).toEqual(before);
});

test("notification settings save immediately without changing unrelated guild flags", async () => {
  emit("GUILD_UPDATE", { id: guildId, system_channel_flags: 1_099_511_628_801 });
  service.request.mockResolvedValue({ status: 200, body: { id: guildId, system_channel_flags: 1_099_511_627_777 } });
  await saveLeaderboardNotifications(guildId, true);
  expect(service.request).toHaveBeenCalledWith("PATCH", "/guilds/100", null, { system_channel_flags: 1_099_511_627_777 });
  expect(getGuild(guildId)?.system_channel_flags).toBe(1_099_511_627_777);
});

test("leaderboard settings require both a system channel and Manage Server", async () => {
  ready(P.VIEW_CHANNEL);
  await expect(saveLeaderboardNotifications(guildId, true)).rejects.toThrow(/required/i);
  ready();
  emit("GUILD_UPDATE", { id: guildId, system_channel_id: null });
  await expect(saveLeaderboardNotifications(guildId, false)).rejects.toThrow(/required/i);
  expect(service.request).not.toHaveBeenCalled();
});

test("account replacement prevents an old permission request from mutating the new session", async () => {
  service.request.mockImplementation(() => Promise.resolve().then(() => {
    emit("READY", { user: { ...ME, id: "new-account" }, guilds: [] });
    return { status: 200, body: { ...channel, permission_overwrites: [] } };
  }));
  const saved = saveWhiteboardRoles(channel.id, ["role"]);
  await expect(saved).rejects.toMatchObject({ name: "AbortError" });
  expect(getChannel(channel.id)).toBeUndefined();
});

test("game lookups follow canonical game links and never substitute application IDs", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [{ id: "app", name: "Game", type: 1, linked_games: [{ id: "canonical", application: { type: 5 } }] }, { id: "unlinked", name: "Unknown", type: 1 }] });
  service.request.mockResolvedValueOnce({ status: 200, body: [{ id: "canonical", name: "Canonical game", description: "Details" }] });
  const games = await fetchWidgetGames(["app", "unlinked"]);
  expect(service.request).toHaveBeenLastCalledWith("GET", "/games", { game_ids: ["canonical"] }, undefined);
  expect(games.get("app")?.game?.name).toBe("Canonical game");
  expect(games.get("unlinked")?.game).toBeUndefined();
});

test("restricted game details respect mature classification", () => {
  expect(gameIsRestricted({ id: "game", name: "Game", content_classification: { discord_classifications: "8" } }, false)).toBe(true);
  expect(gameIsRestricted({ id: "game", name: "Game", content_classification: { agency_ratings: { esrb: { rating: 5 } } } }, false)).toBe(true);
  expect(gameIsRestricted({ id: "game", name: "Game", content_classification: { developer_age_restricted: true } }, true)).toBe(false);
});
