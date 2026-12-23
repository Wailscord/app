import { ChannelType, type Channel } from "@/discord/types";
import type { GuildWebhook } from "@/stores/actions/guildWebhooks";
import { hasPermission, Permissions as P } from "@/utils/permissions";
import { createNonce } from "@/utils/snowflake";
import { dispatch } from "../emitter";
import { G } from "../fixtures/guilds";
import { ME, U } from "../fixtures/users";
import { saveImage } from "../media";
import { channelPermissions, guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { sf } from "../util";
import { fail, noContent, notFound, ok, type Handler, type Route } from "./core";

const sessions = new WeakMap<MockState, Map<string, GuildWebhook>>();
const types = new Set<number>([ChannelType.GUILD_TEXT, ChannelType.GUILD_ANNOUNCEMENT, ChannelType.GUILD_FORUM,
  ChannelType.GUILD_MEDIA, ChannelType.GUILD_VOICE, ChannelType.GUILD_STAGE_VOICE, ChannelType.GUILD_APP]);

function webhooks(state: MockState) {
  const existing = sessions.get(state);
  if (existing) return existing;
  const rows = new Map<string, GuildWebhook>();
  if (new URLSearchParams(globalThis.location?.search).get("webhooks") !== "empty") {
    const { lounge, homelab } = G;
    const created = Date.UTC(2025, 6, 8);
    const fixtures: GuildWebhook[] = [
      { id: sf(created, 1), type: 1, guild_id: lounge.id, channel_id: lounge.ch.general, name: "Release Notes", avatar: null, user: U.nova },
      { id: sf(created, 2), type: 1, guild_id: lounge.id, channel_id: lounge.ch.botspam, name: "Pingu", avatar: null, application_id: U.pingu.id, user: U.pingu },
      { id: sf(created, 3), type: 1, guild_id: homelab.id, channel_id: homelab.ch.alerts, name: "Uptime Monitor", avatar: null, user: U.otto },
      { id: sf(created, 4), type: 2, guild_id: homelab.id, channel_id: homelab.ch.hardware,
        name: "Wailscord Lounge #announcements", avatar: null, user: U.otto,
        source_guild: { id: lounge.id, name: lounge.properties.name }, source_channel: { id: lounge.ch.announcements, name: "announcements" } },
      { id: sf(created, 5), type: 2, guild_id: lounge.id, channel_id: lounge.ch.events, name: "Cozy Cafe #news", avatar: null,
        source_guild: { id: G.cafe.id, name: G.cafe.properties.name }, source_channel: { id: sf(created, 6), name: "news" } },
    ];
    for (const row of fixtures) rows.set(row.id, row);
  }
  sessions.set(state, rows);
  return rows;
}

function changed(row: GuildWebhook) {
  dispatch("WEBHOOKS_UPDATE", { guild_id: row.guild_id, channel_id: row.channel_id });
}

function remove(state: MockState, row: GuildWebhook) {
  webhooks(state).delete(row.id);
  if (row.avatar) saveImage(`/avatars/${row.id}/`, row.avatar, null);
  changed(row);
}

export function removeApplicationWebhooks(state: MockState, guildId: string, applicationId: string) {
  for (const row of webhooks(state).values()) {
    if (row.guild_id === guildId && row.application_id === applicationId) remove(state, row);
  }
}

const list: Handler = ({ params: [guildId] }, state) => {
  const guild = visibleGuild(guildId);
  if (!guild || !hasPermission(guildPermissions(guild), P.MANAGE_WEBHOOKS)) return fail(403, 50013, "Missing Permissions");
  const permissions = channelPermissions(state);
  const results: GuildWebhook[] = [];
  for (const row of webhooks(state).values()) {
    const channel = state.channels.get(row.channel_id);
    if (row.guild_id === guildId && channel?.guild_id === guildId && hasPermission(permissions(channel), P.VIEW_CHANNEL | P.MANAGE_WEBHOOKS)) results.push(row);
  }
  return ok(results);
};

const listChannel: Handler = ({ params: [channelId] }, state) => {
  const channel = state.channels.get(channelId);
  if (!channel?.guild_id || !types.has(channel.type)) return notFound("Channel");
  if (!hasPermission(channelPermissions(state)(channel), P.VIEW_CHANNEL | P.MANAGE_WEBHOOKS)) return fail(403, 50013, "Missing Permissions");
  const results: GuildWebhook[] = [];
  for (const row of webhooks(state).values()) {
    if (row.guild_id === channel.guild_id && row.channel_id === channelId) results.push(row);
  }
  return ok(results);
};

function checkCapacity(rows: Map<string, GuildWebhook>, channelId: string, except?: string, sourceId?: string) {
  let count = 0;
  for (const row of rows.values()) {
    if (row.id === except || row.channel_id !== channelId) continue;
    if (sourceId && row.source_channel?.id === sourceId) return fail(400, 50035, "Channel already followed");
    count++;
  }
  if (count >= 15) return fail(400, 30007, "Maximum number of webhooks reached");
}

export function addFollower(state: MockState, source: Channel, target: Channel) {
  const guild = state.guildOf.get(source.id);
  if (!target.guild_id || !guild || !source.name) return notFound("Channel");
  const rows = webhooks(state);
  const error = checkCapacity(rows, target.id, undefined, source.id);
  if (error) return error;
  const row: GuildWebhook = {
    id: createNonce(), guild_id: target.guild_id, channel_id: target.id, type: 2, avatar: null,
    name: `${guild.properties.name} #${source.name}`.slice(0, 80), user: { username: ME.username, discriminator: ME.discriminator },
    source_channel: { id: source.id, name: source.name }, source_guild: { id: guild.id, name: guild.properties.name },
  };
  rows.set(row.id, row);
  changed(row);
  return ok({ channel_id: source.id, webhook_id: row.id });
}

const write: Handler = ({ method, params: [id], body }, state) => {
  const rows = webhooks(state);
  const existing = method === "POST" ? undefined : rows.get(id);
  if (!existing && method !== "POST") return fail(404, 10015, "Unknown Webhook");
  const source = state.channels.get(existing?.channel_id ?? id);
  if (!source?.guild_id || (existing && source.guild_id !== existing.guild_id)) return notFound("Channel");
  const permissions = channelPermissions(state);
  const required = P.VIEW_CHANNEL | P.MANAGE_WEBHOOKS;
  if (!hasPermission(permissions(source), required)) return fail(403, 50013, "Missing Permissions");
  if (method === "DELETE" && existing) {
    remove(state, existing);
    return noContent();
  }
  const channelId = existing && body.channel_id !== undefined ? body.channel_id : source.id;
  const target = typeof channelId === "string" && state.channels.get(channelId);
  if (!target || target.guild_id !== source.guild_id || !types.has(target.type) ||
    (existing?.type === 2 && target.id !== source.id && target.type !== ChannelType.GUILD_TEXT)) {
    return fail(400, 50024, "Invalid channel");
  }
  if (!hasPermission(permissions(target), required)) return fail(403, 50013, "Missing Permissions");
  const name = body.name === undefined ? existing?.name : body.name;
  if (typeof name !== "string" || !name.trim() || name.length > 80 || /discord|clyde/i.test(name)) return fail(400, 50035, "Invalid name");
  const error = checkCapacity(rows, target.id, existing?.id, existing?.source_channel?.id);
  if (error) return error;
  const row: GuildWebhook = existing ? { ...existing, name, channel_id: target.id } : {
    id: createNonce(), name, type: 1, avatar: null, channel_id: target.id, guild_id: source.guild_id,
    user: { username: ME.username, discriminator: ME.discriminator },
  };
  if (body.avatar !== undefined) {
    if (row.type === 2 || (body.avatar !== null && (typeof body.avatar !== "string" || !/^data:image\/(?:png|jpeg|webp|gif);base64,/.test(body.avatar)))) {
      return fail(400, 50035, "Invalid avatar");
    }
    row.avatar = saveImage(`/avatars/${row.id}/`, row.avatar, body.avatar);
  }
  rows.set(row.id, row);
  if (existing && existing.channel_id !== row.channel_id) changed(existing);
  changed(row);
  return ok(row);
};

export const guildWebhookRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/webhooks$/, handler: list },
  { method: "GET", pattern: /^\/channels\/(\d+)\/webhooks$/, handler: listChannel },
  { method: "POST", pattern: /^\/channels\/(\d+)\/webhooks$/, handler: write },
  { method: "PATCH", pattern: /^\/webhooks\/(\d+)$/, handler: write },
  { method: "DELETE", pattern: /^\/webhooks\/(\d+)$/, handler: write },
];
