import { tagColor as color, validServerTag, type ServerTagFields } from "@/discord/serverTag";
import { ChannelType } from "@/discord/types";
import { validVanityCode } from "@/stores/actions/serverBoostPerksPolicy";
import { GUILDS } from "../fixtures/guilds";
import { GAME_COMMERCE_FIXTURE } from "../fixtures/gameCommerce";
import { ME } from "../fixtures/users";
import { saveImage } from "../media";
import { applyMockProfile } from "./serverProfile";
import { hasPermission, Permissions } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { channelPermissions, guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { hash } from "../util";
import { fail, isRecord, ok, type Req, type Route } from "./core";
import { publicGuild, publicGuildByCode } from "./guilds";

const tagFields = ["tag", "badge", "badge_color_primary", "badge_color_secondary"];

function profile(req: Req, s: MockState) {
  const school = s.applications.guild;
  if (req.method === "GET" && req.params[0] === school.id && school.features.includes("DISCOVERABLE")) {
    return ok({ ...school, visibility: 3 });
  }
  const guild = visibleGuild(req.params[0]) ?? (req.method === "GET" ? publicGuild(req.params[0]) : undefined);
  if (!guild) return fail(403, 50001, "Missing Access");
  const { id, properties } = guild;
  const { name, description, icon, discovery_splash, features } = properties;
  const saved = s.guildBoosts.profiles.get(id);
  const current = {
    visibility: features.includes("DISCOVERABLE") ? features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL") ? 3 : 1 : 2,
    custom_banner_hash: discovery_splash ?? null, traits: [], game_application_ids: [], brand_color_primary: null,
    badge: 6 as number | null, badge_color_primary: null as string | null, badge_color_secondary: null as string | null, ...saved,
    id, name, description, icon_hash: icon, features, online_count: Math.round(guild.memberCount * 0.3), member_count: guild.memberCount,
    premium_tier: properties.premium_tier, premium_subscription_count: properties.premium_subscription_count,
    tag: properties.profile?.tag ?? null, badge_hash: properties.profile?.badge ?? null,
  };
  if (req.method === "GET") return ok(current);
  if (!hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD)) return fail(403, 50013, "Missing Permissions");
  if (tagFields.some((key) => key in req.body)) {
    if (!features.includes("GUILD_TAGS")) return fail(403, 50013, "Missing Permissions");
    const draft = { ...current, ...req.body };
    if (!Object.keys(req.body).every((key) => tagFields.includes(key)) || !validServerTag(draft, features, current)) return fail(400, 50035, "Invalid server tag");
    const { tag, badge, badge_color_primary, badge_color_secondary } = draft;
    const value: ServerTagFields = { tag, badge, badge_color_primary, badge_color_secondary };
    const badge_hash = tag ? hash(JSON.stringify(value)) : null;
    properties.profile = tag ? { tag, badge: badge_hash } : null;
    s.guildBoosts.profiles.set(id, { ...saved, ...value });
    dispatch("GUILD_UPDATE", { id, profile: properties.profile });
    const primary = ME.primary_guild;
    if (primary?.identity_guild_id === id) {
      ME.primary_guild = tag && tag === current.tag ? { ...primary, badge: badge_hash } : null;
      dispatch("USER_UPDATE", { id: ME.id, primary_guild: ME.primary_guild });
    }
    return ok({ ...current, ...value, badge_hash });
  }
  const next = applyMockProfile(req.body, current);
  if (!next) return fail(400, 50035, "Invalid server profile");
  for (const [field, folder] of [["icon_hash", "icons"], ["custom_banner_hash", "discovery-splashes"]] as const) {
    const value = next[field];
    if (value !== current[field] && (value === null || typeof value === "string")) {
      next[field] = saveImage(`/${folder}/${id}/`, current[field], value);
    }
  }
  const update = { name: next.name as string, description: next.description as string | null, icon: next.icon_hash as string | null };
  Object.assign(properties, update);
  s.guildBoosts.profiles.set(id, next);
  dispatch("GUILD_UPDATE", { id, ...update });
  return ok(next);
}

function topGames(req: Req) {
  const guild = visibleGuild(req.params[0]);
  if (!guild) return fail(403, 50001, "Missing Access");
  return ok({ top_games: [{ game_application_id: GAME_COMMERCE_FIXTURE.applicationId, activity_score: 78, activity_level: 2 }] });
}

function vanity(req: Req, state: MockState) {
  const guild = visibleGuild(req.params[0]);
  if (!guild) return fail(403, 50001, "Missing Access");
  const { features, vanity_url_code } = guild.properties;
  const published = features.includes("GUILD_WEB_PAGE_VANITY_URL");
  if (!hasPermission(guildPermissions(guild), Permissions.ADMINISTRATOR)) return fail(403, 50013, "Missing Permissions");
  if (!features.includes("VANITY_URL") && !(published && vanity_url_code && req.method === "GET")) return fail(403, 20045, "Missing vanity URL feature");
  if (req.method === "GET") return ok({ code: vanity_url_code ?? null, uses: 0 });
  const raw = req.body.code;
  if (Object.keys(req.body).length !== 1 || raw !== null && !validVanityCode(raw)) return fail(400, 50035, "Invalid invite code");
  const code = raw?.toLowerCase() || null;
  if (!code && published) return fail(400, 20040, "Published servers need an invite code");
  if (code) {
    const existing = publicGuildByCode(code) ?? GUILDS.find((g) => g.properties.vanity_url_code?.toLowerCase() === code);
    if (existing && existing.id !== guild.id) return fail(400, 50035, "Invite code is taken");
    const permissions = channelPermissions(state);
    if (!guild.channels.some((channel) => channel.type === ChannelType.GUILD_TEXT && hasPermission(permissions(channel, undefined, ""), Permissions.VIEW_CHANNEL))) {
      return fail(400, 10003, "Missing public text channel");
    }
  }
  guild.properties.vanity_url_code = code;
  dispatch("GUILD_UPDATE", { id: guild.id, vanity_url_code: code });
  return ok({ code, uses: 0 });
}
function theme(req: Req) {
  const guild = visibleGuild(req.params[0]);
  if (!guild || !hasPermission(guildPermissions(guild), Permissions.ADMINISTRATOR) || !guild.properties.features.includes("GUILD_THEME")) return fail(403, 50013, "Missing Permissions");
  const { enabled, preset_id, custom_user_theme_settings } = req.body;
  if (typeof enabled !== "boolean" || preset_id !== null && !Number.isInteger(preset_id)) return fail(400, 50035, "Invalid server theme");
  const custom = custom_user_theme_settings;
  if (custom !== null && (!isRecord(custom) || !Array.isArray(custom.colors) || !custom.colors.every(color) || !Array.isArray(custom.gradient_color_stops) || typeof custom.gradient_angle !== "number" || typeof custom.base_mix !== "number")) return fail(400, 50035, "Invalid custom theme");
  const value = { enabled, preset_id, custom_user_theme_settings: structuredClone(custom) };
  guild.properties.theme = value;
  dispatch("GUILD_UPDATE", { id: guild.id, theme: value });
  return ok({ theme: value });
}
export const guildBoostConfigurationRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/top-games$/, handler: topGames },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/profile$/, handler: profile },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/profile$/, handler: profile },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/vanity-url$/, handler: vanity },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/vanity-url$/, handler: vanity },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/theme$/, handler: theme },
];
