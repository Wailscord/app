import type { Channel, Guild, PermissionOverwrite, Role, User } from "@/discord/types";
import type { GuildTemplate } from "@/stores/actions/guildTemplates";
import { hasPermission, Permissions } from "@/utils/permissions";
import type { APIResponse } from "../../types";
import { on } from "../emitter";
import { G, GUILDS, type GuildFixture } from "../fixtures/guilds";
import { ME, U } from "../fixtures/users";
import { channelPermissions, guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { iso, NOW } from "../util";
import { fail, isRecord, notFound, ok, type Req, type Route } from "./core";

export interface GuildLayout extends Pick<Guild, "system_channel_id" | "system_channel_flags" | "afk_channel_id" | "afk_timeout" |
  "verification_level" | "default_message_notifications" | "explicit_content_filter" | "preferred_locale"> {
  roles: Role[];
  channels: Channel[];
}

export function copyLayout(source: GuildLayout, nextId: () => string) {
  const roleIds = new Map<string, string>();
  const roles = source.roles.filter((role) => !role.managed).sort((a, b) => a.position - b.position).map((role) => {
    const id = nextId();
    roleIds.set(role.id, id);
    const { name, color, hoist, mentionable, permissions, position } = role;
    return { id, name, color, hoist, mentionable, permissions, position, managed: false, flags: 0 };
  });
  const ids = source.channels.map(nextId);
  const channelIds = new Map(source.channels.map((channel, i) => [channel.id, ids[i]]));
  const channelId = (id: string | null | undefined) => id == null ? null : channelIds.get(id) ?? null;
  const channels = source.channels.map((channel, i) => {
    const permission_overwrites: PermissionOverwrite[] = [];
    for (const overwrite of channel.permission_overwrites ?? []) {
      const id = roleIds.get(overwrite.id);
      if (overwrite.type === 0 && id) permission_overwrites.push({ id, type: 0, allow: overwrite.allow, deny: overwrite.deny });
    }
    const { type, position, topic, nsfw, bitrate, user_limit, rate_limit_per_user, default_thread_rate_limit_per_user, flags } = channel;
    return {
      id: ids[i], name: channel.name ?? "", type, position, parent_id: channelId(channel.parent_id), permission_overwrites,
      topic, nsfw, bitrate, user_limit, rate_limit_per_user, default_thread_rate_limit_per_user, flags,
    };
  });
  return {
    id: roles[0].id, roles, channels, system_channel_id: channelId(source.system_channel_id), system_channel_flags: source.system_channel_flags,
    afk_channel_id: channelId(source.afk_channel_id), afk_timeout: source.afk_timeout, verification_level: source.verification_level ?? 0,
    default_message_notifications: source.default_message_notifications ?? 0, explicit_content_filter: source.explicit_content_filter ?? 0,
    preferred_locale: source.preferred_locale,
  };
}

function snapshot(guild: GuildFixture) {
  let id = 0;
  return copyLayout({ ...guild.properties, channels: guild.channels, roles: guild.roles }, () => String(id++));
}

interface StoredTemplate extends GuildTemplate {
  serialized_source_guild: GuildLayout & GuildTemplate["serialized_source_guild"];
}

function template(guild: GuildFixture, creator: User, code: string, name: string, description: string | null, time: string): StoredTemplate {
  const { id, username, discriminator, global_name, avatar } = creator;
  return {
    code, name, description, creator: { id, username, discriminator, global_name, avatar }, creator_id: id,
    created_at: time, updated_at: time, usage_count: 0, source_guild_id: guild.id, serialized_source_guild: snapshot(guild), is_dirty: false,
  };
}

let sessions = new WeakMap<MockState, Map<string, StoredTemplate>>();

on("discord:connection", (event) => {
  if (isRecord(event) && event.state === "logged-out") sessions = new WeakMap();
});

function templates(state: MockState) {
  let entries = sessions.get(state);
  if (!entries) {
    entries = new Map<string, StoredTemplate>();
    if (GUILDS.includes(G.pixel)) {
      entries.set(G.pixel.id, template(G.pixel, U.rhea, "garden", "Pixel Garden", "Share art, works in progress and feedback.", iso(NOW)));
    }
    sessions.set(state, entries);
  }
  return entries;
}

export function clearGuildTemplate(state: MockState, guildId: string) {
  sessions.get(state)?.delete(guildId);
}

const unknown = () => fail(404, 10057, "Unknown Guild Template");

function preview(guild: GuildFixture, entry: StoredTemplate) {
  return { ...entry, is_dirty: JSON.stringify(entry.serialized_source_guild) !== JSON.stringify(snapshot(guild)) };
}

function manage({ method: verb, params: [guildId, code], body }: Req, state: MockState) {
  const method = verb.toUpperCase();
  const guild = visibleGuild(guildId);
  if (!guild) return notFound("Guild");
  const permissions = channelPermissions(state);
  if (!hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD) ||
      !guild.channels.every((channel) => hasPermission(permissions(channel), Permissions.VIEW_CHANNEL))) {
    return fail(403, 50013, "Missing Permissions");
  }
  const entries = templates(state);
  const current = entries.get(guildId);
  if (method === "GET") return ok(current ? [preview(guild, current)] : []);
  if (code && current?.code !== code) return unknown();
  if (method === "POST" && current) return fail(400, 30031, "This guild already has a template");
  if (method === "DELETE" && current) {
    entries.delete(guildId);
    return ok(preview(guild, current));
  }
  const time = iso(Date.now());
  if (method === "PUT" && current) {
    current.serialized_source_guild = snapshot(guild);
    current.updated_at = time;
    return ok(current);
  }
  const { name = current?.name, description = current?.description ?? null } = body;
  if (typeof name !== "string" || name.trim().length < 2 || name.length > 100 ||
      (description !== null && (typeof description !== "string" || description.length > 120))) {
    return fail(400, 50035, "Invalid template name or description");
  }
  if (current) {
    current.name = name.trim();
    current.description = description;
    current.updated_at = time;
    return ok(preview(guild, current));
  }
  const entry = template(guild, ME, crypto.randomUUID().slice(-12), name.trim(), description, time);
  entries.set(guildId, entry);
  return ok(entry);
}

const collection = /^\/guilds\/(\d+)\/templates$/;
const individual = /^\/guilds\/(\d+)\/templates\/([^/]+)$/;
const shared = /^\/guilds\/templates\/([^/]+)$/;

export function guildTemplateRoutes(createGuild: (body: Req["body"], state: MockState, layout: GuildLayout) => APIResponse): Route[] {
  function resolve({ params: [code], method, body }: Req, state: MockState) {
    for (const entry of templates(state).values()) {
      if (entry.code !== code) continue;
      const guild = GUILDS.find((g) => g.id === entry.source_guild_id);
      if (!guild) return unknown();
      if (method.toUpperCase() === "GET") return ok(preview(guild, entry));
      const created = createGuild(body, state, entry.serialized_source_guild);
      if (created.status === 201) entry.usage_count++;
      return created;
    }
    return unknown();
  }
  return [
    { method: "GET", pattern: collection, handler: manage },
    { method: "POST", pattern: collection, handler: manage },
    { method: "PATCH", pattern: individual, handler: manage },
    { method: "PUT", pattern: individual, handler: manage },
    { method: "DELETE", pattern: individual, handler: manage },
    { method: "GET", pattern: shared, handler: resolve },
    { method: "POST", pattern: shared, handler: resolve },
  ];
}
