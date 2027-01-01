import { subscriberServers } from "@/discord/connections";
import { ChannelType } from "@/discord/types";
import { dispatch } from "../emitter";
import { GUILDS, type GuildFixture } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { SESSION_ID } from "../session";
import type { MockState } from "../state";
import { fail, noContent, notFound, ok, q1, type Req, type Route } from "./core";
import { mockConnections } from "./connections";

function discoverable(guild: GuildFixture) {
  return { ...guild.properties, approximate_member_count: guild.memberCount, approximate_presence_count: Math.round(guild.memberCount * .3) };
}
function lookup(s: MockState, id: string) {
  return s.gameCommunities.guilds.get(id) ?? GUILDS.find((guild) => guild.id === id);
}
function ingest(guild: GuildFixture, s: MockState, lurking: boolean) {
  for (const channel of guild.channels) {
    s.channels.set(channel.id, channel);
    s.guildOf.set(channel.id, guild);
    if (!s.messages.has(channel.id)) s.messages.set(channel.id, []);
  }
  if (lurking) {
    s.gameCommunities.lurking.add(guild.id);
    guild.properties.joined_at = null;
    if (guild.members.some((member) => member.user_id === ME.id)) guild.members = guild.members.filter((member) => member.user_id !== ME.id);
  }
  else {
    s.gameCommunities.lurking.delete(guild.id);
    if (!GUILDS.some((value) => value.id === guild.id)) GUILDS.push(guild);
    guild.properties.joined_at = guild.joinedAt;
    if (!guild.members.some((member) => member.user_id === ME.id)) guild.members.push({ user_id: ME.id, roles: [], joined_at: guild.joinedAt, pending: false });
  }
  dispatch("GUILD_CREATE", { id: guild.id, properties: guild.properties, joined_at: lurking ? null : guild.joinedAt,
    channels: guild.channels, roles: guild.roles, emojis: guild.emojis, stickers: guild.stickers,
    members: guild.members.map((member) => member.user_id === ME.id ? { ...member, user: ME } : member), member_count: guild.memberCount, data_mode: "full" });
}
function join(req: Req, s: MockState, template?: GuildFixture) {
  const guild = template ?? s.gameCommunities.guilds.get(req.params[0]);
  if (!guild) return notFound("Guild");
  const failure = s.gameCommunities.failures.get(guild.id);
  if (failure) return fail(failure.status, failure.code, failure.message);
  const mode = q1(req, "lurker");
  if (mode !== "true" && mode !== "false") return fail(400, 50035, "Missing preview or join mode.");
  const lurking = mode === "true";
  if (lurking && q1(req, "session_id") !== SESSION_ID) return fail(403, 50001, "The offline preview session changed.");
  if (GUILDS.some((value) => value.id === guild.id)) return ok({ id: guild.id });
  ingest(template ? structuredClone(template) : guild, s, lurking);
  return ok({ id: guild.id, approximate_presence_count: Math.round(guild.memberCount * .3) });
}
function leave(req: Req, s: MockState) {
  const id = req.params[0];
  if (req.body.lurking !== true || !s.gameCommunities.lurking.has(id) || GUILDS.some((guild) => guild.id === id)) return fail(403, 50001, "This is not an offline server preview.");
  s.gameCommunities.lurking.delete(id);
  for (const [channelId, guild] of s.guildOf) if (guild.id === id) { s.guildOf.delete(channelId); s.channels.delete(channelId); s.messages.delete(channelId); }
  dispatch("GUILD_DELETE", { id, lurking: true });
  return noContent();
}
function invite(req: Req, s: MockState, accept: boolean) {
  const guild = [...s.gameCommunities.guilds.values()].find((guild) => guild.properties.vanity_url_code === req.params[0]);
  if (!guild) return fail(404, 10006, "Unknown offline invite");
  const failure = s.gameCommunities.failures.get(guild.id);
  if (failure) return fail(failure.status, failure.code, failure.message);
  if (accept) ingest(guild, s, false);
  return ok({ code: req.params[0], type: 0, guild: guild.properties, expires_at: null,
    channel: guild.channels.find((channel) => channel.type === ChannelType.GUILD_TEXT), approximate_member_count: guild.memberCount, approximate_presence_count: 38 });
}

function joinPath() { return /^\/guilds\/(\d+)\/members\/@me$/; }

function previewRoutes(catalog?: ReadonlyMap<string, GuildFixture>): Route[] {
  return [
    { method: "GET", pattern: /^\/guilds\/(\d+)\/basic$/, matches: (req, s) => (catalog ?? s.gameCommunities.guilds).has(req.params[0]),
      handler: (req, s) => {
        const guild = (catalog ?? s.gameCommunities.guilds).get(req.params[0]);
        if (!guild) return notFound("Guild");
        const { id, name, icon, description, features, splash, discovery_splash } = guild.properties;
        return ok({ id, name, icon, description, features, splash, discovery_splash });
      } },
    { method: "PUT", pattern: joinPath(), matches: (req, s) => (catalog ?? s.gameCommunities.guilds).has(req.params[0]),
      handler: (req, s) => join(req, s, catalog?.get(req.params[0])) },
    { method: "DELETE", pattern: /^\/users\/@me\/guilds\/(\d+)$/, matches: (req) => req.body.lurking === true, handler: leave },
  ];
}

export function discoveryPreviewRoutes(guilds: readonly GuildFixture[]): Route[] {
  return previewRoutes(new Map(guilds.map((guild) => [guild.id, guild])));
}

export const gameCommunityRoutes: Route[] = [
  { method: "POST", pattern: /^\/integrations\/(\d+|twitch-partners)\/join$/, handler: (req, state) => {
    const entry = mockConnections(state).accounts.flatMap(subscriberServers).find((row) => row.id === req.params[0]);
    const guild = entry && state.gameCommunities.guilds.get(entry.guild.id);
    if (!guild) return fail(403, 50013, "A subscription is required.");
    const failure = state.gameCommunities.failures.get(guild.id);
    if (failure) return fail(failure.status, failure.code, failure.message);
    if (!GUILDS.some((row) => row.id === guild.id)) ingest(guild, state, false);
    return noContent();
  } },
  { method: "GET", pattern: /^\/discoverable-guilds$/, matches: (req) => req.query.guild_ids != null, handler: (req, s) =>
    ok({ guilds: req.query.guild_ids.flatMap((id) => { const guild = lookup(s, id); return guild ? [discoverable(guild)] : []; }) }) },
  ...previewRoutes(),
  { method: "GET", pattern: /^\/invites\/(offline-[\w-]+)$/, handler: (req, s) => invite(req, s, false) },
  { method: "POST", pattern: /^\/invites\/(offline-[\w-]+)$/, handler: (req, s) => invite(req, s, true) },
  ...["POST", "PUT", "PATCH", "DELETE"].map((method): Route => ({ method, pattern: /^\/(?:channels|guilds)\/(\d+)(?:\/|$)/,
    matches: (req, s) => !(method === "PUT" && joinPath().test(req.path)) &&
      (s.gameCommunities.lurking.has(req.params[0]) || s.gameCommunities.lurking.has(s.guildOf.get(req.params[0])?.id ?? "")),
    handler: () => fail(403, 50001, "Offline server previews are read-only.") })),
];

