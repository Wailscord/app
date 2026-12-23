import { ChannelType } from "@/discord/types";
import { dispatch } from "../emitter";
import { GUILDS, type GuildFixture } from "../fixtures/guilds";
import { ME, U } from "../fixtures/users";
import type { MockState } from "../state";
import { iso, sf } from "../util";
import { fail, ok, type Route } from "./core";
import { newGuild, registerGuild } from "./guilds";

interface DirectoryRow {
  type: 0;
  directory_channel_id: string;
  entity_id: string;
  author_id: string;
  created_at: string;
  description: string;
  primary_category_id: number;
  guild: Record<string, unknown>;
}
interface HubFixture {
  schools: GuildFixture[];
  rows: Map<string, DirectoryRow>;
  pending?: { guild: GuildFixture; email: string };
}
const fixtures = new WeakMap<MockState, HubFixture>();
const invalid = () => fail(400, 50035, "Invalid student hub request");
const validEmail = (email: unknown): email is string => typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

function fixture(state: MockState) {
  let hubs = fixtures.get(state);
  if (!hubs) {
    const schools = ["Riverdale University", "Lakeside College", "Northbridge Institute of Technology"].map((name, i) => {
      const guild = newGuild(name, Date.UTC(2022, 8, i + 1));
      Object.assign(guild.properties, { owner_id: U.nova.id, features: ["HUB"], hub_type: 1 });
      guild.memberCount = 523 + 97 * i;
      const channel = guild.channels.find(({ type }) => type === ChannelType.GUILD_TEXT);
      if (channel) Object.assign(channel, { type: ChannelType.GUILD_DIRECTORY, name: "directory" });
      return guild;
    });
    hubs = { schools, rows: new Map() };
    fixtures.set(state, hubs);
  }
  return hubs;
}

const clubs = [
  ["Chess Society", 1, 84], ["Organic Chemistry 201", 2, 46], ["Late Night Library", 3, 212], ["Film Club", 1, 133], ["Lost and Found", 5, 58], ["Running Buddies", 3, 71],
] as const;

function row(channel: string, guild: { id: string; name: string; icon?: string | null }, description: string, category: number, members: number): DirectoryRow {
  return {
    type: 0, directory_channel_id: channel, entity_id: guild.id, author_id: ME.id, created_at: iso(Date.now()), description, primary_category_id: category,
    guild: { ...guild, features: [], approximate_member_count: members, approximate_presence_count: Math.round(members / 4), featurable_in_directory: members < 100 },
  };
}

function directory(channel: string, state: MockState) {
  const { schools, rows } = fixture(state);
  const hub = schools.find(({ channels }) => channels.some(({ id, type }) => id === channel && type === ChannelType.GUILD_DIRECTORY));
  if (!hub) return;
  if (!rows.size && !new URLSearchParams(globalThis.location?.search).has("emptyHub")) {
    for (const [index, [name, category, members]] of clubs.entries()) {
      const id = sf(Date.UTC(2023, 1, index + 1), index + 1);
      rows.set(id, row(channel, { id, name }, `${name} for everyone at ${hub.properties.name}.`, category, members));
    }
  }
  return rows;
}

const missing = () => fail(404, 10003, "Unknown Channel");
const directoryRoutes: Route[] = [
  { method: "GET", pattern: /^\/channels\/(\d+)\/directory-entries(?:\/(counts|list|search))?$/, handler: ({ params: [channel, part], query }, state) => {
    const rows = directory(channel, state);
    if (!rows) return missing();
    const all = [...rows.values()];
    if (part === "counts") return ok(Object.fromEntries([1, 2, 3, 5].map((id) => [id, all.filter((item) => item.primary_category_id === id).length])));
    if (part === "list") return ok(all.filter((item) => query?.entity_ids?.includes(item.entity_id)));
    const text = query?.query?.[0]?.toLowerCase() ?? "";
    return ok(part === "search" ? all.filter((item) => String(item.guild.name).toLowerCase().includes(text)) : all);
  } },
  { method: "POST", pattern: /^\/channels\/(\d+)\/directory-entry\/(\d+)$/, handler: ({ params: [channel, id], body }, state) => {
    const rows = directory(channel, state), guild = GUILDS.find((item) => item.id === id);
    if (!rows || !guild) return missing();
    if (typeof body.description !== "string" || !body.description || body.description.length > 200) return invalid();
    const added = row(channel, { id, name: guild.properties.name, icon: guild.properties.icon }, body.description, Number(body.primary_category_id), guild.memberCount);
    rows.set(id, added);
    return ok(added, 201);
  } },
  { method: "PATCH", pattern: /^\/channels\/(\d+)\/directory-entry\/(\d+)$/, handler: ({ params: [channel, id], body }, state) => {
    const old = directory(channel, state)?.get(id);
    if (!old) return missing();
    Object.assign(old, { description: body.description, primary_category_id: body.primary_category_id });
    return ok(old);
  } },
  { method: "DELETE", pattern: /^\/channels\/(\d+)\/directory-entry\/(\d+)$/, handler: ({ params: [channel, id] }, state) =>
    directory(channel, state)?.delete(id) ? ok(null, 204) : missing() },
];

export const studentHubRoutes: Route[] = [
  ...directoryRoutes,
  { method: "POST", pattern: /^\/guilds\/automations\/email-domain-lookup$/, handler: ({ body }, state) => {
    const { email, guild_id } = body;
    if (!validEmail(email) || body.allow_multiple_guilds !== true || body.use_verification_code !== true) return invalid();
    const hubs = fixture(state);
    hubs.pending = undefined;
    const address = email.toLowerCase();
    if (address === "reject@school.test") return invalid();
    if (address === "missing@school.test") return ok({ has_matching_guild: true, guilds_info: [] });
    const direct = address === "direct@school.test";
    const matches = address === "multiple@school.test" ? hubs.schools : direct || address === "sole@school.test" ? [hubs.schools[0]] : [];
    if (direct || guild_id != null) {
      const guild = direct && guild_id == null ? matches[0] : matches.find((g) => g.id === guild_id);
      if (!guild) return invalid();
      hubs.pending = { guild, email };
      return ok({ has_matching_guild: true, guild_id: guild.id, guilds_info: [] });
    }
    return ok({ has_matching_guild: false, guilds_info: matches.map(({ id, properties: { name, icon } }) => ({ id, name, icon })) });
  } },
  { method: "POST", pattern: /^\/hub-waitlist\/signup$/, handler: ({ body }) => {
    if (!validEmail(body.email) || typeof body.school !== "string" || !body.school.trim()) return invalid();
    return ok({});
  } },
  { method: "POST", pattern: /^\/guilds\/automations\/email-domain-lookup\/verify-code$/, handler: ({ body }, state) => {
    const hubs = fixtures.get(state);
    const pending = hubs?.pending;
    if (!hubs || !pending || body.email !== pending.email || body.guild_id !== pending.guild.id || body.code !== "012345") return invalid();
    hubs.pending = undefined;
    const { guild } = pending;
    if (!GUILDS.includes(guild)) {
      registerGuild(guild, state);
      dispatch("GUILD_CREATE", {
        id: guild.id, properties: guild.properties, data_mode: "full", joined_at: guild.joinedAt, member_count: guild.memberCount,
        channels: guild.channels, roles: guild.roles, emojis: [], threads: [], stickers: [], voice_states: [], stage_instances: [],
        members: [{ ...guild.members[0], user: { id: ME.id, username: ME.username } }],
      });
    }
    return ok({ guild: guild.properties });
  } },
];
