import { ChannelType, type Channel, type PermissionOverwrite, type Role } from "@/discord/types";
import { validIconChange } from "@/discord/roleIcons";
import { activeTier, eligibleChannel, MAX_TIERS, safeTierRole, TRIAL_LIMITS, type TierTemplate } from "@/stores/actions/serverCreatorTiersPolicy";
import { ROLE_LIMIT, validRoleFields } from "@/stores/actions/rolePolicy";
import { hasPermission, parsePermissions, Permissions as P } from "@/utils/permissions";
import { createNonce } from "@/utils/snowflake";
import type { ListingGroup, RoleCatalog, RoleListing, RoleTrial, SubscriptionBenefit } from "@/views/roleSubscriptions/data";
import { dispatch } from "../emitter";
import type { GuildFixture } from "../fixtures/guilds";
import studio from "../fixtures/guildSpaceWinner1.png?inline";
import lounge from "../fixtures/guildSpaceWinner2.png?inline";
import { saveImage } from "../media";
import { channelPermissions, guildPermissions } from "../permissions";
import type { MockState } from "../state";
import { saveStoreAsset } from "../storeAssets";
import { fail, isRecord, notFound, ok, q1, type Req, type Route } from "./core";
import { addMockRole, publish, removeMockRole, rolePermission } from "./roles";
import { managedGuild } from "./serverAccess";
import { canEditCreator, mockCreatorApplication } from "./serverCreator";

const prices = [299, 499, 799, 999, 1000, 1499, 1999, 2499, 2500, 2999, 4999, 9999, 14999, 19999];
const applicationId = "1400000000000000072";
const templates: TierTemplate[] = [
  { category: "Art & Design", category_image: studio, listings: [{ name: "Studio Club", image: studio, role_color: 0xb58cf4,
    description: "Join the studio for weekly sketches and work in progress.", price_tier: 499,
    channels: [{ id: "1001", type: ChannelType.GUILD_TEXT, name: "studio-club", description: "Share sketches and get feedback.", tagline: "Weekly sketches" }],
    additional_perks: [{ ref_type: 2, name: "Prints", description: "A printable illustration every month." }] }] },
  { category: "Community", category_image: lounge, listings: [{ name: "Backstage", image: lounge, role_color: 0x4ab998,
    description: "Meet the hosts before the weekly show.", price_tier: 1000,
    channels: [{ id: "1002", type: ChannelType.GUILD_VOICE, name: "Backstage", description: "Join the pre-show chat.", tagline: "Private voice chat" }],
    additional_perks: [{ ref_type: 2, name: "Early access", description: "Get new episodes a day early." }] }] },
];
const denied = () => fail(403, 50013, "Missing Permissions");
const invalid = () => fail(400, 50035, "Invalid subscription listing");

function seller(id: string, state: MockState, write: boolean) {
  const guild = managedGuild(id);
  const catalog = state.roleSubscriptions.catalogs.get(id);
  if (!guild || !catalog || !guild.properties.features.includes("ROLE_SUBSCRIPTIONS_ENABLED") ||
    !hasPermission(guildPermissions(guild), P.ADMINISTRATOR) || mockCreatorApplication(state, id)?.id !== applicationId ||
    write && !canEditCreator(state, id)) return;
  return { guild, catalog };
}

function tierRole(guild: GuildFixture, listing: RoleListing) {
  const role = guild.roles.find((r) => r.id === listing.role_id);
  return safeTierRole(role, guild.id, listing) && rolePermission(guild)?.belowHighest(role) ? role : undefined;
}

function validBenefits(benefits: unknown, guild: GuildFixture, state: MockState): benefits is SubscriptionBenefit[] {
  if (!Array.isArray(benefits)) return false;
  const permissions = channelPermissions(state);
  const ids = new Set<string>();
  for (const benefit of benefits) {
    if (!isRecord(benefit) || Object.keys(benefit).some((key) => !["name", "description", "ref_type", "ref_id", "emoji_id", "emoji_name"].includes(key)) ||
      benefit.emoji_id != null && !guild.emojis.some((e) => e.id === benefit.emoji_id) ||
      benefit.emoji_name != null && typeof benefit.emoji_name !== "string") return false;
    if (benefit.ref_type === 1) {
      const channel = guild.channels.find((c) => c.id === benefit.ref_id);
      if (!channel || !eligibleChannel(channel.type) || ids.has(channel.id) || !hasPermission(permissions(channel), P.VIEW_CHANNEL | P.MANAGE_ROLES)) return false;
      ids.add(channel.id);
    } else if (benefit.ref_type !== 2 || typeof benefit.name !== "string" || !benefit.name.trim() ||
      typeof benefit.description !== "string" || !benefit.description.trim()) return false;
  }
  return true;
}

const previousEveryone = new WeakMap<Channel, PermissionOverwrite | undefined>();
function syncChannels(guild: GuildFixture, group: ListingGroup, roleId: string, before: SubscriptionBenefit[], after: SubscriptionBenefit[]) {
  const ids = new Set([...before, ...after].map((b) => b.ref_id));
  for (const channel of guild.channels) {
    if (!ids.has(channel.id)) continue;
    const add = after.some((b) => b.ref_id === channel.id);
    if (add === before.some((b) => b.ref_id === channel.id)) continue;
    const overwrites = channel.permission_overwrites ?? [];
    const entries = overwrites.filter((o) => o.id !== roleId && o.id !== guild.id);
    const everyone = overwrites.find((o) => o.id === guild.id);
    const access = P.VIEW_CHANNEL | (channel.type === ChannelType.GUILD_VOICE || channel.type === ChannelType.GUILD_STAGE_VOICE ? P.CONNECT : 0n);
    if (add) entries.push({ id: roleId, type: 0, allow: String(access), deny: "0" });
    if (add || group.subscription_listings.some((l) => l.role_benefits.benefits.some((b) => b.ref_id === channel.id))) {
      if (!previousEveryone.has(channel)) previousEveryone.set(channel, everyone);
      entries.push({ id: guild.id, type: 0, allow: String(parsePermissions(everyone?.allow) & ~access), deny: String(parsePermissions(everyone?.deny) | access) });
    } else {
      const previous = previousEveryone.has(channel) ? previousEveryone.get(channel) : everyone;
      if (previous) entries.push(previous);
      previousEveryone.delete(channel);
    }
    channel.permission_overwrites = entries;
    dispatch("CHANNEL_UPDATE", channel);
  }
  group.benefit_channels = guild.channels.filter((channel) => group.subscription_listings.some((listing) =>
    listing.role_benefits.benefits.some((b) => b.ref_id === channel.id))).map(({ id, type, name }) => ({ id, type, name: name ?? "" }));
}

function writeListing(req: Req, state: MockState, guild: GuildFixture, group: ListingGroup, current?: RoleListing) {
  const { body } = req;
  const active = group.subscription_listings.filter(activeTier);
  if (current ? !activeTier(current) : active.length >= MAX_TIERS || guild.roles.length >= ROLE_LIMIT) return invalid();
  const { name = current?.name, description = current?.description, benefits = current?.role_benefits.benefits,
    price_tier: price = current?.subscription_plans[0]?.price, image, can_access_all_channels: all, published } = body;
  if (!Object.keys(body).length || Object.keys(body).some((key) => !["name", "description", "benefits", "price_tier", "image", "can_access_all_channels", "published"].includes(key)) ||
    typeof name !== "string" || !name.trim() || name.length > 100 || typeof description !== "string" || !description.trim() ||
    typeof price !== "number" || !prices.includes(price) || active.some((other) => other.id !== current?.id && other.subscription_plans[0]?.price === price) ||
    published !== undefined && (!current || current.published || published !== true || Object.keys(body).length !== 1) ||
    all !== undefined && typeof all !== "boolean" || !current && all === undefined || !validBenefits(benefits, guild, state) ||
    (image !== undefined || !current?.image_asset) && (typeof image !== "string" || !validIconChange(image, null))) return invalid();
  const id = current?.id ?? createNonce();
  const roleId = current?.role_id ?? createNonce();
  const role = guild.roles.find((r) => r.id === roleId);
  const permissions = parsePermissions(role?.permissions);
  const nextRole: Role = { hoist: false, color: 0, position: 1, mentionable: false, managed: true, tags: { subscription_listing_id: id }, ...role,
    id: roleId, name, permissions: String(all === undefined ? permissions : all ? permissions | P.VIEW_CHANNEL : permissions & ~P.VIEW_CHANNEL) };
  const listing: RoleListing = { ...current, id, role_id: roleId, application_id: applicationId, name, description,
    image_asset: typeof image === "string" ? saveStoreAsset(applicationId, image) : current?.image_asset, published: published === true || !!current?.published,
    role_benefits: { benefits }, subscription_plans: [current?.subscription_plans[0] ? { ...current.subscription_plans[0], price } :
      { id: createNonce(), sku_id: createNonce(), currency: "usd", interval: 1, interval_count: 1, price }] };
  if (current) group.subscription_listings[group.subscription_listings.indexOf(current)] = listing;
  else group.subscription_listings.push(listing);
  if (!role) addMockRole(guild, nextRole);
  else if (nextRole.name !== role.name || nextRole.permissions !== role.permissions) publish(guild, nextRole);
  if (body.benefits) syncChannels(guild, group, roleId, current?.role_benefits.benefits ?? [], benefits);
  return ok(listing, current ? 200 : 201);
}

function setTrial(catalog: RoleCatalog, listing: RoleListing, { trial, max_num_active_trial_users: limit }: Req["body"]) {
  if (!activeTier(listing) || limit !== null && (typeof limit !== "number" || !TRIAL_LIMITS.includes(limit))) return invalid();
  const current = catalog.trials.find((t) => t.id === listing.id);
  const next: RoleTrial = { id: listing.id, max_num_active_trial_users: limit, num_active_trial_users: current?.num_active_trial_users ?? 0 };
  if (trial !== null) {
    if (!isRecord(trial) || trial.interval !== 3 || trial.interval_count !== 1 && trial.interval_count !== 7) return invalid();
    next.active_trial = { id: current?.active_trial?.interval_count === trial.interval_count ? current.active_trial.id : createNonce(),
      interval: 3, interval_count: trial.interval_count };
  }
  catalog.trials = [...catalog.trials.filter((t) => t !== current), next];
  return ok(next);
}

function flair({ params: [id, roleId], body }: Req, state: MockState) {
  const data = seller(id, state, true);
  if (!data) return denied();
  const { guild, catalog } = data;
  const listing = catalog.groups.flatMap((group) => group.subscription_listings).find((l) => l.role_id === roleId);
  const role = listing && activeTier(listing) && tierRole(guild, listing);
  if (!role) return denied();
  const { icon, unicode_emoji } = body;
  if (!validRoleFields(body) || Object.keys(body).some((key) => !["color", "icon", "unicode_emoji"].includes(key))) return invalid();
  const next = { ...role };
  if (body.color != null) {
    next.color = body.color;
    next.colors = { primary_color: next.color, secondary_color: null, tertiary_color: null };
  }
  if (icon !== undefined || unicode_emoji !== undefined) {
    if (!validIconChange(icon, unicode_emoji)) return invalid();
    next.icon = saveImage(`/role-icons/${roleId}/`, role.icon, typeof icon === "string" ? icon : null);
    next.unicode_emoji = typeof unicode_emoji === "string" ? unicode_emoji : null;
  }
  publish(guild, next);
  return ok(next);
}

function manage(req: Req, state: MockState) {
  const { method, params: [id, target, childId] } = req;
  const trial = req.path.endsWith("/trial");
  const groupId = trial ? undefined : target;
  const listingId = trial ? target : childId;
  const data = seller(id, state, method !== "GET");
  if (!data) return denied();
  const { guild, catalog } = data;
  if (req.path.endsWith("/templates")) return ok({ templates });
  if (!groupId && !listingId) {
    if (catalog.groups.length || Object.keys(req.body).length) return invalid();
    const group = { id: createNonce(), subscription_listings: [] };
    catalog.groups.push(group);
    return ok(group, 201);
  }
  const group = catalog.groups.find((item) => item.id === groupId || !groupId && item.subscription_listings.some((l) => l.id === listingId));
  if (!group) return notFound("Group Listing");
  if (method === "GET") return ok({ ...group, subscription_listings: group.subscription_listings.filter((l) =>
    l.archived ? q1(req, "include_archived_listings") === "true" : l.published || q1(req, "include_draft_listings") !== "false") });
  if (!listingId) return writeListing(req, state, guild, group);
  const listing = group.subscription_listings.find((l) => l.id === listingId);
  if (!listing) return notFound("Subscription Listing");
  const role = tierRole(guild, listing);
  if (!role) return denied();
  if (method === "DELETE") {
    if (!listing.archived || guild.members.some((m) => m.roles.includes(role.id)) || state.roleSubscriptions.subscriptions.some((s) =>
      s.status !== 4 && s.items.some((i) => listing.subscription_plans.some((p) => p.id === i.plan_id)))) return invalid();
    group.subscription_listings.splice(group.subscription_listings.indexOf(listing), 1);
    catalog.trials = catalog.trials.filter((trial) => trial.id !== listing.id);
    syncChannels(guild, group, role.id, listing.role_benefits.benefits, []);
    for (const emoji of guild.emojis) if (emoji.roles?.includes(role.id)) emoji.roles = emoji.roles.filter((id) => id !== role.id);
    dispatch("GUILD_EMOJIS_UPDATE", { guild_id: id, emojis: guild.emojis });
    return removeMockRole(guild, role);
  }
  if (method === "POST") {
    if (listing.archived) return invalid();
    const next = { ...listing, archived: true, published: false, soft_deleted: true };
    group.subscription_listings[group.subscription_listings.indexOf(listing)] = next;
    return ok(next);
  }
  if (!groupId) return setTrial(catalog, listing, req.body);
  return writeListing(req, state, guild, group, listing);
}

const item = /^\/guilds\/(\d+)\/role-subscriptions\/group-listings\/(\d+)\/subscription-listings\/(\d+)$/;
export const serverCreatorTiersRoutes: Route[] = [
  { method: "GET", pattern: /^\/store\/price-tiers$/, matches: (req) => q1(req, "price_tier_type") === "1",
    handler: (req, state) => seller(q1(req, "guild_id") ?? "", state, false) ? ok(prices) : denied() },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/role-subscriptions\/templates$/, handler: manage },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/role-subscriptions\/group-listings$/, handler: manage },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/role-subscriptions\/group-listings\/(\d+)$/, handler: manage },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/role-subscriptions\/group-listings\/(\d+)\/subscription-listings$/, handler: manage },
  { method: "PATCH", pattern: item, handler: manage },
  { method: "DELETE", pattern: item, handler: manage },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/role-subscriptions\/group-listings\/(\d+)\/subscription-listings\/(\d+)\/archive$/, handler: manage },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/role-subscriptions\/subscription-listings\/(\d+)\/trial$/, handler: manage },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/roles\/(\d+)$/, handler: flair,
    matches: ({ params: [id, roleId] }, state) => !!state.roleSubscriptions.catalogs.get(id)?.groups.some((g) =>
      g.subscription_listings.some((l) => l.role_id === roleId)) && !!managedGuild(id)?.properties.features.includes("ROLE_SUBSCRIPTIONS_ENABLED") },
];
