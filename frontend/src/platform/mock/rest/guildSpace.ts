import type { GuildSpace, GuildSpaceSettings, GuildSpaceWidget, GuildSpaceWidgetConfig } from "@/discord/guildSpace";
import { hasPermission, Permissions } from "@/utils/permissions";
import { dispatch } from "../emitter";
import type { GuildFixture } from "../fixtures/guilds";
import { HUB_FIXTURE, hubChannel, hubHydration } from "../fixtures/guildSpace";
import { saveImage } from "../media";
import { guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { fail, isRecord, notFound, ok, type Req, type Route } from "./core";

const manages = (guild: GuildFixture) => hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD);
function readable(guild: GuildFixture) {
  const settings = guild.properties.guild_space_settings;
  return manages(guild) || settings?.enabled === true && settings.publish_status === 1;
}
function nextId(s: MockState): string { return (BigInt(HUB_FIXTURE.channel) + BigInt(++s.guildSpaces.sequence)).toString(); }
function image(value: unknown): value is string | null | undefined {
  return value == null || typeof value === "string" && /^data:image\/(?:jpeg|png|gif|webp|avif);base64,/i.test(value) && value.length <= 14_000_000;
}

function putSpace(req: Req, s: MockState) {
  const guild = visibleGuild(req.params[0]);
  if (!guild || !manages(guild)) return fail(403, 50013, "Missing Permissions");
  if (!isRecord(req.body.header) || !Array.isArray(req.body.widgets) || !image(req.body.header.custom_banner)) return fail(400, 50035, "Invalid Server Hub");
  const previous = s.guildSpaces.spaces.get(guild.id);
  const widgets: GuildSpaceWidget[] = [];
  const imageUpdates: { config: GuildSpaceWidgetConfig; id: string; previousHash: string | null; image: string | null }[] = [];
  const counts = new Map<string, number>();
  const used = new Set<string>();
  for (const raw of req.body.widgets) {
    if (!isRecord(raw) || typeof raw.type !== "string" || !isRecord(raw.position) || !isRecord(raw.config) || raw.config.type !== raw.type) return fail(400, 50035, "Invalid widget");
    const old = typeof raw.id === "string" ? previous?.widgets.find((widget) => widget.id === raw.id) : undefined;
    if (raw.id != null && !old) return notFound("Widget");
    const catalog = s.guildSpaces.catalog.find((entry) => entry.type === raw.type);
    if (!catalog && !old) return notFound("Widget Type");
    const count = (counts.get(raw.type) ?? 0) + 1;
    counts.set(raw.type, count);
    if (catalog && count > catalog.max_instances) return fail(400, 50035, "Too many widgets of this type");
    const { column, order } = raw.position;
    if ((column !== 0 && column !== 1) || !Number.isInteger(order) || Number(order) < 0) return fail(400, 50035, "Invalid widget position");
    const id = old?.id ?? nextId(s);
    if (used.has(id)) return fail(400, 50035, "Duplicate widget");
    used.add(id);
    let config: GuildSpaceWidgetConfig = structuredClone(raw.config) as GuildSpaceWidgetConfig;
    if (raw.type === "image_text") {
      const { title, text, image: replacement } = raw.config;
      if (title != null && (typeof title !== "string" || title.length > 100) || text != null && (typeof text !== "string" || text.length > 500) || !image(replacement)) return fail(400, 50035, "Invalid text and image widget");
      const oldHash = typeof old?.config.image_hash === "string" ? old.config.image_hash : null;
      if (!text && !(replacement === undefined ? oldHash : replacement)) return fail(400, 50035, "A widget needs text or an image");
      config = { type: "image_text", title: title ?? null, text: text ?? null, image_hash: oldHash };
      if (replacement !== undefined) imageUpdates.push({ config, id, previousHash: oldHash, image: replacement });
    }
    const requires_hydration = ["leaderboard", "popular_games", "popular_music"].includes(raw.type);
    const unlocked = catalog?.powerup_sku_id && s.guildBoosts.entitlements.get(guild.id)?.some((item) => item.sku_id === catalog.powerup_sku_id);
    widgets.push({ id, type: raw.type, position: { column, order: Number(order) }, config, default_title: old?.default_title ?? catalog?.name, locked: catalog ? catalog.locked === true && !unlocked : old?.locked ?? false, requires_hydration });
  }
  for (const update of imageUpdates) update.config.image_hash = saveImage(`/guild-space/${guild.id}/image-text-widget/${update.id}/`, update.previousHash, update.image);
  const previousBanner = previous?.header.custom_banner_hash ?? null;
  const banner = req.body.header.custom_banner;
  const channelId = previous?.channel_id ?? nextId(s);
  if (!s.channels.has(channelId)) {
    const channel = hubChannel(guild, channelId);
    guild.channels.push(channel);
    s.channels.set(channelId, channel);
    s.guildOf.set(channelId, guild);
    dispatch("CHANNEL_CREATE", channel);
  }
  const space: GuildSpace = { guild_id: guild.id, channel_id: channelId,
    header: { custom_banner_hash: banner === undefined ? previousBanner : saveImage(`/guild-space/${guild.id}/banner/`, previousBanner, banner) }, widgets };
  s.guildSpaces.spaces.set(guild.id, space);
  for (const widget of widgets) if (widget.requires_hydration && !s.guildSpaces.hydration.has(widget.id)) s.guildSpaces.hydration.set(widget.id, hubHydration(guild, widget.type));
  for (const widget of previous?.widgets ?? []) if (!used.has(widget.id)) s.guildSpaces.hydration.delete(widget.id);
  return ok(space);
}

function patchSettings(req: Req, s: MockState) {
  const guild = visibleGuild(req.params[0]);
  if (!guild || !manages(guild)) return fail(403, 50013, "Missing Permissions");
  if (req.body.enabled !== undefined && typeof req.body.enabled !== "boolean" || req.body.publish_status !== undefined && req.body.publish_status !== 0 && req.body.publish_status !== 1) return fail(400, 50035, "Invalid Server Hub settings");
  if (req.body.publish_status === 1 && !s.guildSpaces.spaces.has(guild.id)) return notFound("Server Hub");
  const settings: GuildSpaceSettings = { ...guild.properties.guild_space_settings,
    ...(typeof req.body.enabled === "boolean" ? { enabled: req.body.enabled } : {}),
    ...(req.body.publish_status === 0 || req.body.publish_status === 1 ? { publish_status: req.body.publish_status } : {}) };
  if (settings.enabled === false) settings.publish_status = 0;
  guild.properties.guild_space_settings = settings;
  dispatch("GUILD_UPDATE", { id: guild.id, guild_space_settings: settings });
  return ok(settings);
}

export const guildSpaceRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/space$/, handler: (req, s) => {
    const guild = visibleGuild(req.params[0]);
    if (!guild || !readable(guild)) return fail(403, 50001, "Missing Access");
    const space = s.guildSpaces.spaces.get(guild.id);
    return space ? ok(space) : notFound("Server Hub");
  } },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/space\/widgets\/catalog$/, handler: (req, s) => {
    const guild = visibleGuild(req.params[0]);
    if (!guild || !manages(guild)) return fail(403, 50013, "Missing Permissions");
    const entitlements = s.guildBoosts.entitlements.get(guild.id) ?? [];
    return ok({ widgets: s.guildSpaces.catalog.map((entry) => ({ ...entry, locked: entry.locked === true && !entitlements.some((item) => item.sku_id === entry.powerup_sku_id) })) });
  } },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/space\/widgets\/hydrate$/, handler: (req, s) => {
    const guild = visibleGuild(req.params[0]);
    if (!guild || !readable(guild)) return fail(403, 50001, "Missing Access");
    const space = s.guildSpaces.spaces.get(guild.id);
    if (!space) return notFound("Server Hub");
    const requested = new Set(req.query.widget_ids ?? []);
    return ok({ widgets: space.widgets.filter((widget) => requested.has(widget.id) && s.guildSpaces.hydration.has(widget.id)).map((widget) => ({ id: widget.id, data: s.guildSpaces.hydration.get(widget.id) })) });
  } },
  { method: "PUT", pattern: /^\/guilds\/(\d+)\/space$/, handler: putSpace },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/space\/settings$/, handler: patchSettings },
];
