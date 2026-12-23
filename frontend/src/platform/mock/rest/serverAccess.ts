import type { ScreeningForm } from "@/stores/actions/memberScreening";
import { gate, listed, manual, validFields, validMetadata } from "@/stores/actions/serverAccessPolicy";
import type { WebPageMetadata } from "@/stores/actions/serverWebPage";
import { hasPermission, Permissions } from "@/utils/permissions";
import { createNonce } from "@/utils/snowflake";
import { dispatch } from "../emitter";
import { G, type GuildFixture } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { fail, noContent, ok, type Req, type Route } from "./core";

const forms = new WeakMap<MockState, Map<string, ScreeningForm>>();
const listings = new WeakMap<GuildFixture, WebPageMetadata>();
const metadataFields = ["primary_category_id", "keywords", "emoji_discoverability_enabled", "partner_actioned_timestamp", "partner_application_timestamp",
  "is_published", "reasons_to_join", "social_links", "about"];
export const discoveryCategories = [
  { id: 1, name: "Gaming" }, { id: 2, name: "Music" }, { id: 3, name: "Entertainment" },
  { id: 5, name: "Science & Tech" }, { id: 6, name: "Education" }, { id: 7, name: "Art" },
];

export function managedGuild(id: string) {
  const guild = visibleGuild(id);
  return guild?.members.some((m) => m.user_id === ME.id && !m.pending) &&
    hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD) ? guild : undefined;
}

export function savedForm(state: MockState, id: string) {
  return forms.get(state)?.get(id);
}

function updateForm({ params: [id], body }: Req, state: MockState) {
  const guild = managedGuild(id);
  if (!guild) return fail(403, 50013, "Missing Permissions");
  const { enabled, form_fields, bulk_action } = body;
  if (typeof enabled !== "boolean" || !validFields(form_fields) || enabled && !form_fields.length ||
    Object.keys(body).some((key) => !["enabled", "form_fields", "bulk_action"].includes(key))) return fail(400, 50035, "Invalid verification form");
  const features = guild.properties.features;
  const applying = form_fields.some((field) => field.field_type !== "TERMS");
  if (applying && (!enabled || features.includes(listed))) return fail(400, 50035, "Invalid application mode");
  const closing = features.includes(manual) && !applying;
  const pending = closing ? state.review?.filter((row) => row.guild_id === id && row.application_status === "SUBMITTED") ?? [] : [];
  if (closing && !hasPermission(guildPermissions(guild), Permissions.KICK_MEMBERS)) return fail(403, 50013, "Missing Permissions");
  if (pending.length ? bulk_action !== "REJECTED" && (bulk_action !== "APPROVED" || pending.length > 200) : bulk_action !== undefined) {
    return fail(400, 50035, "Invalid application decision");
  }
  if (bulk_action === "APPROVED" || bulk_action === "REJECTED") {
    const { id: userId, username, global_name, discriminator, avatar } = ME;
    for (const request of pending) {
      request.application_status = bulk_action;
      request.actioned_at = createNonce();
      request.actioned_by_user = { id: userId, username, global_name, discriminator, avatar };
      dispatch("GUILD_JOIN_REQUEST_UPDATE", { guild_id: id, request });
    }
  }
  let saved = forms.get(state);
  if (!saved) forms.set(state, saved = new Map());
  const previous = saved.get(id);
  const version = new Date(Math.max(Date.now(), previous ? Date.parse(previous.version) + 1 : 0)).toISOString();
  const form = { version, form_fields: structuredClone(form_fields) };
  saved.set(id, form);
  const next = features.filter((f) => f !== manual && f !== gate);
  if (enabled) next.push(gate);
  if (applying) next.push(manual);
  guild.properties.features = next;
  dispatch("GUILD_UPDATE", { id, features: next });
  return ok(form);
}

export function discoveryMetadata(guild: GuildFixture): WebPageMetadata {
  return listings.get(guild) ?? { primary_category_id: guild === G.lounge ? 5 : 0, category_ids: [], keywords: [], emoji_discoverability_enabled: false,
    is_published: guild === G.lounge, automatic_pages: guild === G.lounge, reasons_to_join: [], social_links: [], about: "" };
}

function updateDiscovery({ params: [id, category], body, method }: Req) {
  const guild = managedGuild(id);
  if (!guild?.properties.features.includes("COMMUNITY")) return fail(403, 50013, "Missing Permissions");
  const current = discoveryMetadata(guild);
  if (method === "GET") return ok(current);
  if (category) {
    const key = Number(category);
    if (!discoveryCategories.some((c) => c.id === key)) return fail(400, 50035, "Invalid Discovery category");
    const ids = new Set(current.category_ids);
    if (method === "PUT") ids.add(key); else ids.delete(key);
    if (ids.size > 5) return fail(400, 50035, "Too many categories");
    listings.set(guild, { ...current, category_ids: [...ids] });
    return noContent();
  }
  const value = { ...current, ...body, automatic_pages: current.automatic_pages };
  if (Object.keys(body).some((key) => !metadataFields.includes(key)) ||
    !validMetadata(value) || (value.primary_category_id !== 0 && !discoveryCategories.some((c) => c.id === value.primary_category_id))) {
    return fail(400, 50035, "Invalid Discovery metadata");
  }
  listings.set(guild, value);
  return ok(value);
}

function serverPage({ params: [id] }: Req) {
  const guild = managedGuild(id);
  return guild && discoveryMetadata(guild).is_published
    ? ok({ seo: { canonical_url: `https://discord.com/servers/${guild.properties.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}-${id}` } })
    : fail(404, 10004, "Unknown Guild");
}

export const serverAccessRoutes: Route[] = [
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/member-verification$/, handler: updateForm },
  { method: "GET", pattern: /^\/index\/servers\/(\d+)$/, handler: serverPage },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/discovery-metadata$/, handler: updateDiscovery },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/discovery-metadata$/, handler: updateDiscovery },
  { method: "PUT", pattern: /^\/guilds\/(\d+)\/discovery-categories\/(\d+)$/, handler: updateDiscovery },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)\/discovery-categories\/(\d+)$/, handler: updateDiscovery },
];
