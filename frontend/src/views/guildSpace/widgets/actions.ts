import { canonicalGameId, type ApplicationRecord, type GameRecord } from "@/discord/games";
import type { Channel } from "@/discord/types";
import { api } from "@/stores/actions/messages";
import { can, getChannel, getCurrentUserId, getGuild, getRoles } from "@/stores";
import { emit } from "@/stores/dispatcher";
import { Permissions } from "@/utils/permissions";
import { activityOverwrites } from "./model";

export async function saveWhiteboardRoles(channelId: string, selected: readonly string[]): Promise<void> {
  const channel = getChannel(channelId);
  if (!channel?.guild_id || !can(Permissions.MANAGE_ROLES, channel)) throw new Error("Manage Roles permission is required.");
  const available = getRoles(channel.guild_id);
  if (selected.some((id) => !available.has(id) || id === channel.guild_id)) throw new Error("A selected role is no longer available.");
  const account = getCurrentUserId();
  const permission_overwrites = activityOverwrites(channel.permission_overwrites ?? [], channel.guild_id, selected);
  const saved = await api<Channel>("PATCH", `/channels/${channel.id}`, { permission_overwrites });
  if (account !== getCurrentUserId()) return;
  if (saved.id !== channel.id || !Array.isArray(saved.permission_overwrites)) throw new Error("Discord didn’t return the updated Whiteboard permissions.");
  emit("CHANNEL_UPDATE", saved);
}

export async function saveLeaderboardNotifications(guildId: string, enabled: boolean): Promise<void> {
  const guild = getGuild(guildId);
  if (!guild?.system_channel_id || guild.system_channel_flags == null || !can(Permissions.MANAGE_GUILD, guild)) throw new Error("A system channel and Manage Server permission are required.");
  const original = BigInt(guild.system_channel_flags);
  const flags = Number(enabled ? original & ~1024n : original | 1024n);
  const saved = await api<{ id: string; system_channel_flags: number }>("PATCH", `/guilds/${guildId}`, { system_channel_flags: flags });
  if (saved.id !== guildId || typeof saved.system_channel_flags !== "number") throw new Error("Discord didn’t return the notification setting.");
  if (getGuild(guildId)) emit("GUILD_UPDATE", { id: guildId, system_channel_flags: saved.system_channel_flags });
}

export interface ResolvedGame { application: ApplicationRecord; game?: GameRecord }
export async function fetchWidgetGames(ids: readonly string[]): Promise<Map<string, ResolvedGame>> {
  if (!ids.length) return new Map();
  const unique = [...new Set(ids)];
  const applicationRequests: Promise<ApplicationRecord[]>[] = [];
  for (let index = 0; index < unique.length; index += 25) applicationRequests.push(api<ApplicationRecord[]>("GET", "/applications/public", undefined, { application_ids: unique.slice(index, index + 25) }));
  const applicationPages = await Promise.all(applicationRequests);
  if (applicationPages.some((page) => !Array.isArray(page))) throw new Error("Discord didn’t return application data.");
  const applications = applicationPages.flat();
  const canonical = new Map(applications.map((app) => [app.id, canonicalGameId(app)]));
  const gameIds = [...new Set([...canonical.values()].filter((id): id is string => id != null))];
  const gameRequests: Promise<GameRecord[]>[] = [];
  for (let index = 0; index < gameIds.length; index += 20) gameRequests.push(api<GameRecord[]>("GET", "/games", undefined, { game_ids: gameIds.slice(index, index + 20) }));
  const gamePages = await Promise.all(gameRequests);
  if (gamePages.some((page) => !Array.isArray(page))) throw new Error("Discord didn’t return game data.");
  const games = gamePages.flat();
  const byId = new Map(games.map((game) => [game.id, game]));
  return new Map(applications.map((application) => [application.id, { application, game: byId.get(canonical.get(application.id) ?? "") }]));
}
