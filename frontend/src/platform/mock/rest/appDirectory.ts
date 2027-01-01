import type { DirectoryApplication, DirectoryCategory } from "@/discord/appDirectory";
import { billingPeriodEnd } from "@/views/billing/interval";
import type { AppSubscription } from "@/views/discoverApps/storeData";
import { dispatch } from "../emitter";
import { channelActivity, cloudPlay, orbitApp, pixelStore } from "../fixtures/channelActivity";
import { G, GUILDS, voiceAppBot } from "../fixtures/guilds";
import { hubApplications } from "../fixtures/guildSpace";
import { ME, projectBots, U } from "../fixtures/users";
import { gameApplicationQuery } from "../gameApplications";
import { guildPermissions } from "../permissions";
import { hash, iso, sf } from "../util";
import { fail, isRecord, noContent, notFound, ok, q1, type Handler, type Req, type Route } from "./core";
import { mockConnections } from "./connections";
import { offlineBillingFailure, offlinePurchase, purchaseQuote, sandboxAccess } from "./gameCommerce";
import { savedPaymentInitializationError } from "./paymentSources";
import { closedProjectApp, projectId } from "../fixtures/linkDemos";
import { installMockApp } from "./guildIntegrations";

const entertainment = { id: 4, name: "Entertainment" }, games = { id: 6, name: "Games" }, community = { id: 8, name: "Moderation & Tools" };
const social = { id: 9, name: "Social" }, utility = { id: 10, name: "Utilities" };
const categories = [entertainment, games, community, social, utility];
const base = Date.UTC(2025, 6, 12);
const server = { scopes: ["bot", "applications.commands"], permissions: "84992" };
const user = { scopes: ["applications.commands"] };
function app(id: string, name: string, category: DirectoryCategory, description: string): DirectoryApplication {
  return {
    id, name, description, is_discoverable: true, icon: hash(name), bot: { id, banner: hash(`banner-${name}`) }, categories: [category],
    install_params: server, integration_types_config: { 0: { oauth2_install_params: server }, 1: { oauth2_install_params: user } },
    directory_entry: { short_description: description, guild_count: 500, supported_locales: ["en-US", "es-ES", "fr", "ja", "sk"] },
  };
}
const pixel = app(pixelStore.id, "Pixel Foundry", games, "Build a tiny world with your friends.");
pixel.categories = [games, social];
pixel.flags = 1 << 12;
pixel.flags_new = String((1n << 60n) | (1n << 30n) | (1n << 19n) | (1n << 14n));
pixel.is_monetized = pixel.storefront_available = true;
pixel.privacy_policy_url = "https://example.com/privacy";
pixel.terms_of_service_url = "https://example.com/terms";
pixel.guild = { id: G.lounge.id, name: G.lounge.properties.name, icon: null, features: ["DISCOVERABLE"], discovery_splash: hash("lounge"),
  description: G.lounge.properties.description, approximate_member_count: G.lounge.memberCount };
pixel.support_guild_id = pixel.guild.id;
pixel.directory_entry = {
  ...pixel.directory_entry, guild_count: 8506, external_urls: [
    { name: "Website", url: "https://example.com/" }, { name: "GitHub", url: "https://github.com/" },
    { name: "Videos", url: "https://www.youtube.com/" },
  ],
  detailed_description: "**Build together, one tile at a time.** Start a map, invite a friend to add the next block and share the finished world.\n\nUse the commands below to get started.",
  carousel_items: [1, 2, 3].map((n) => ({ type: 1, url: `https://cdn.discordapp.com/app-assets/${pixel.id}/store/${sf(base, n)}.png?width=1280&height=720` })),
  popular_application_commands: [
    { id: sf(base, 4), name: "world", description: "Create a world.", name_localized: "new-world", description_localized: "Start a new world." },
    { id: sf(base, 5), name: "gallery", description: "Browse the community gallery." },
  ],
};
const options = new URLSearchParams(globalThis.location?.search);
const galleryMode = options.get("gallery");
const receiptError = options.get("appInstall") === "receipt-error";
const restriction = options.get("appDirectory");
const adultContent = { developer_age_restricted: true };
if (restriction === "restricted") pixel.content_classification = adultContent;
if (galleryMode === "video" || galleryMode === "long") {
  const slides = pixel.directory_entry.carousel_items;
  if (galleryMode === "long" && slides) slides.push(...slides, ...slides, ...slides, ...slides, ...slides);
  slides?.splice(1, 0, { type: 2, url: "https://youtu.be/jfKfPfyJRdk" });
}
const apps = [pixel, app(orbitApp.id, orbitApp.name, games, "A quiet farming adventure among the stars."),
  app(sf(base, 6), "Set List", entertainment, "Vote on songs and put together a playlist."),
  app(sf(base, 7), "Gather", social, "Plan your next movie night across time zones."),
  app(sf(base, 8), "Hall Monitor", community, "Welcome new members and manage the server queue."),
  app(sf(base, 9), "Clockwork", utility, "Set reminders for your channel."),
  app(sf(base, 10), "Studio Hours", social, "Join a drawing session or start your own."),
  app(sf(base, 11), "Afterparty", entertainment, "Play a round of music trivia with friends.")];
apps[2].flags_new = String(1 << 29);
apps[4].integration_types_config = undefined;
apps[5].bot = undefined;
apps[6].flags_new = String(1n << 33n);
for (let i = 1; i <= 48; i++) {
  apps.push(app(sf(base, 100 + i), `Daily Puzzle ${i}`, games, `Solve the daily challenge in room ${i}.`));
}
const shelfApp = apps[1];
shelfApp.embedded_surfaces = [0];
shelfApp.flags_new = cloudPlay === "direct" ? "2560" : channelActivity ? "0" : "512";
shelfApp.embedded_activity_config = {
  supported_platforms: ["web"], blocked_locales: cloudPlay === "blocked" ? ["NL"] : [],
  client_platform_config: { web: { label_type: channelActivity ? 2 : 1, label_from: iso(base), label_until: iso(Date.now() + 86_400_000) } },
};
const primary = { id: sf(base, 631), application_id: shelfApp.id, name: "open_ranch", name_default: "launch", description: "", type: 4, handler: 2,
  version: sf(base, 632), integration_types: [1], contexts: [0, 1, 2] };
const index = new Map(apps.map((entry) => [entry.id, entry]));
const appChannel = new URLSearchParams(globalThis.location?.search).get("appChannel");
for (const bot of [U.pingu, U.warden]) {
  const record = app(bot.id, bot.username, utility, "Use /ping to check latency or /echo to repeat a message.");
  record.is_discoverable = bot.id === U.pingu.id;
  if (record.is_discoverable && new URLSearchParams(globalThis.location?.search).get("mainActivity") === "profile") {
    record.flags_new = shelfApp.flags_new;
    record.embedded_surfaces = shelfApp.embedded_surfaces;
    record.embedded_activity_config = shelfApp.embedded_activity_config;
  }
  if (appChannel != null) {
    record.embedded_surfaces = bot === U.pingu ? [1] : [0];
    if (bot === U.pingu) record.conjure_project_id = projectId;
    record.embedded_activity_config = { supported_platforms: ["web"] };
  }
  record.integration_types_config = { 0: { oauth2_install_params: server } };
  index.set(bot.id, record);
}
const collections = ["Play with friends", "Community favorites"].map((title, position) => ({
  id: sf(base, 20 + position), type: 1, title, position,
  application_directory_collection_items: apps.slice(position * 4, position * 4 + 4).map((application, i) => ({ id: application.id, position: i, type: 1, application })),
}));
const unpublishedActivity = new URLSearchParams(globalThis.location?.search).get("testMode") === "embedded";
const launcherApps = unpublishedActivity ? apps.filter((item) => item !== shelfApp) : apps;
const noEntryPoint = unpublishedActivity && new URLSearchParams(globalThis.location?.search).get("developerShelf") === "no-entry";
const launcherCollections = collections.map((row, i) => ({ ...row, type: i ? 4 : unpublishedActivity ? 5 : 6, flags: i || !unpublishedActivity ? 0 : 1,
  application_directory_collection_items: launcherApps.slice(i ? 4 : 0, i ? 10 : 4).map((application, j) => ({
    id: sf(base, 42 + i * 10 + j), position: j, type: 1, application,
  })) }));
const voiceBanner = [{ id: sf(base, 90), position: 0, title: "", type: 4, application_directory_collection_items: [
  { id: sf(base, 91), position: 0, type: 3, application: shelfApp, image_hash: "voicebanner", description: "Starfield Farm. Plant together in this call." }] }];
const userCommands = pixel.directory_entry.popular_application_commands?.map((command) => ({
  ...command, application_id: pixel.id, version: sf(base, 50), type: 1, integration_types: [1], contexts: [0, 1, 2],
})) ?? [];
function commands(includePixel: boolean) {
  return { applications: includePixel ? [pixel] : [], application_commands: includePixel ? userCommands : [] };
}

function results(req: Req) {
  const category = Number(q1(req, "category_id") ?? 0), query = (q1(req, "query") ?? "").toLowerCase();
  const launcher = q1(req, "source") === "1";
  const matches = (launcher ? launcherApps : apps).filter((item) => (!launcher || item.integration_types_config?.[1]) && `${item.name} ${item.description}`.toLowerCase().includes(query));
  const counts: Record<number, number> = {};
  for (const item of matches) for (const row of item.categories ?? []) counts[row.id] = (counts[row.id] ?? 0) + 1;
  const filtered = matches.filter((item) => !category || item.categories?.some((row) => row.id === category));
  const size = Number(q1(req, "page_size") ?? (launcher ? 12 : 48)), offset = (Number(q1(req, "page") ?? 1) - 1) * size;
  return ok({ results: filtered.slice(offset, offset + size).map((data) => ({ type: 1, data })), counts_by_category: counts,
    num_pages: Math.ceil(filtered.length / size), result_count: filtered.length });
}

const listing = { id: sf(base, 29), published: true,
  sku: { id: pixelStore.item, application_id: pixel.id, type: 2, name: "Forest tiles", flags: 4, price: { currency: "usd", amount: 399 } },
  description: "Evergreen trees, mossy rocks and a new palette for your world.", header_background: { id: sf(base, 31), mime_type: "image/png" } };
const plan = { id: sf(base, 32), name: "Pixel Foundry Plus", sku_id: pixelStore.personal, price: 199, currency: "usd", interval: 1 as const, interval_count: 1 };
const subscription = { id: plan.sku_id, published: true,
  sku: { id: plan.sku_id, application_id: pixel.id, type: 5, flags: 260, name: plan.name }, description: "Extra slots for saved worlds.",
  benefits: [
    ["More worlds", "Keep up to 20 worlds in your library."], ["World sharing", "Invite friends to build together."],
    ["New palettes", "Use the full collection of seasonal colors."], ["Custom tiles", "Draw and reuse your own tiles."],
    ["Cloud history", "Restore previous versions of your worlds."], ["Supporter badge", "Show your badge in the gallery."],
  ].map(([name, description], i) => ({ id: sf(base, 800 + i), name, description, icon: { type: 1, store_asset_id: sf(base, 810 + i) } })),
};
const proPlan = { ...plan, id: sf(base, 43), sku_id: sf(base, 44), name: "Pixel Foundry Pro", price: 499 };
const serverPlan = { ...plan, id: sf(base, 40), sku_id: pixelStore.server, name: "Pixel Foundry Together", price: 899 };
const tiers = [plan, proPlan, serverPlan];
function localPlan(tier: typeof plan, currency: string) {
  return currency === "eur" ? { ...tier, price: tier.price + 50, currency } : tier;
}
const eligible = [G.lounge.id, G.pixel.id];
const pro = { ...subscription, id: proPlan.sku_id, sku: { ...subscription.sku, id: proPlan.sku_id, name: proPlan.name },
  description: "Unlimited worlds and a longer save history." };
const together = { ...subscription, id: serverPlan.sku_id, sku: { ...subscription.sku, id: serverPlan.sku_id, name: serverPlan.name, flags: 132 },
  description: "Share a building space with everyone in your server.", benefits: subscription.benefits.slice(1, 4) };
const group = { id: sf(base, 34), published: true, sku: { id: sf(base, 34), type: 6, flags: 256, application_id: pixel.id,
  bundled_sku_ids: [plan.sku_id, proPlan.sku_id], name: "Personal subscriptions" } };
const serverGroup = { id: sf(base, 42), published: true, sku: { ...group.sku, id: sf(base, 42), flags: 128,
  bundled_sku_ids: [serverPlan.sku_id], name: "Server subscriptions" } };
const paint = { id: sf(base, 35), published: true,
  sku: { id: sf(base, 36), application_id: pixel.id, type: 3, name: "Paint refill", flags: 4, price: { currency: "usd", amount: 99 } },
  description: "Refill your paint meter once." };
const sky = { id: sf(base, 37), published: true,
  sku: { id: sf(base, 38), application_id: pixel.id, type: 2, name: "Night sky", flags: 4, price: { currency: "usd", amount: 199 } },
  description: "Add stars and constellations to your world." };
function layoutItem(item: typeof listing | typeof paint | typeof subscription) {
  return { ...item, summary: { default: item.sku.name }, description: { default: item.description } };
}
function subscriptionPlan({ body }: Req) {
  const first = Array.isArray(body.items) && body.items[0];
  return isRecord(first) ? tiers.find((tier) => tier.id === first.plan_id) : undefined;
}

const appSubscription: Handler = (req, state) => {
  const { body, method, params } = req;
  const catalog = state.gameCommerce;
  const active = catalog.appSubscriptions.find((row) => row.id === params[0]);
  const selected = subscriptionPlan(req);
  const tier = selected && localPlan(selected, active?.currency ?? "usd");
  if (!tier || !Array.isArray(body.items) || body.items.length !== 1 || body.items[0].quantity !== 1 || body.currency !== tier.currency ||
      typeof body.load_id !== "string") return fail(400, 50035, "Invalid subscription");
  if (method === "PATCH" && (!active || body.metadata != null)) return notFound("Subscription");
  const guildId = active ? active.metadata?.application_subscription_guild_id : isRecord(body.metadata) ? body.metadata.guild_id : undefined;
  if (selected === serverPlan ? typeof guildId !== "string" || !eligible.includes(guildId) : guildId != null) return fail(403, 50013, "Invalid server");
  if (!active && catalog.appSubscriptions.some((row) => row.status !== 4 && row.metadata?.application_subscription_guild_id === guildId)) {
    return fail(409, 50035, "Already subscribed");
  }
  const source = state.paymentSources.find((row) => row.id === body.payment_source_id && !row.invalid && row.type !== 19);
  const preview = req.path.endsWith("/preview");
  if (!source && (!preview || body.payment_source_id != null)) return fail(400, 50035, "Invalid payment source");
  const now = Date.now(), periodEnd = active?.current_period_end ?? iso(billingPeriodEnd(tier, now).getTime());
  const prior = active && tiers.find((item) => item.id === active.items[0].plan_id);
  const previous = prior && localPlan(prior, tier.currency);
  if (active && (!previous || previous.id === tier.id)) return fail(400, 50035, "Invalid plan change");
  const remaining = active ? Math.max(0, Date.parse(periodEnd) - now) / (Date.parse(periodEnd) - Date.parse(active.current_period_start)) : 1;
  const subtotal = previous && !body.renewal ? Math.max(0, Math.round((tier.price - previous.price) * remaining)) : tier.price;
  const tax = Math.round(subtotal / 10), total = subtotal + tax;
  if (preview) return ok({ subtotal, tax, total, tax_inclusive: false, currency: tier.currency,
    subscription_period_start: iso(now), subscription_period_end: periodEnd,
    invoice_items: [{ subscription_plan_id: tier.id, amount: subtotal, quantity: 1 }],
    checkout_context: { payment_sources: state.paymentSources.map((row) => ({ id: row.id, enabled: !row.invalid && row.type !== 19 })),
      available_plans: [{ id: tier.id, price: { amount: tier.price, currency: tier.currency, exponent: 2 } }] } });
  const { expected_invoice_price: due, expected_renewal_price: renewal } = body;
  if (!source || !isRecord(due) || due.amount !== total || due.currency !== tier.currency || !isRecord(renewal) ||
      renewal.amount !== tier.price || renewal.currency !== tier.currency) return fail(400, 50035, "The subscription price changed");
  const failure = savedPaymentInitializationError(req, state.roleSubscriptions, source) ?? offlineBillingFailure(catalog);
  if (failure) return failure;
  const items = [{ plan_id: tier.id, quantity: 1 }];
  const upgrade = previous && tier.price > previous.price;
  const row: AppSubscription = active ? upgrade ? { ...active, items, renewal_mutations: null } : { ...active, renewal_mutations: { items } } : {
    id: sf(now, catalog.sequence++), type: 3, status: 1, currency: tier.currency, user_id: ME.id, items, current_period_start: iso(now), current_period_end: periodEnd,
    ...(typeof guildId === "string" && { metadata: { application_subscription_guild_id: guildId } }),
  };
  row.payment_source_id = source.id;
  row.payment_gateway = source.payment_gateway;
  if (active) {
    catalog.appSubscriptions[catalog.appSubscriptions.indexOf(active)] = row;
    if (upgrade) {
      const grant = catalog.appEntitlements.find((entry) => entry.sku_id === previous.sku_id && entry.guild_id === guildId && entry.user_id === ME.id);
      if (grant) grant.sku_id = tier.sku_id;
    }
  } else {
    catalog.appSubscriptions.push(row);
    catalog.appEntitlements.push({ id: sf(now, catalog.sequence++), application_id: pixel.id, user_id: ME.id, sku_id: tier.sku_id,
      guild_id: row.metadata?.application_subscription_guild_id, ends_at: periodEnd });
  }
  return ok(structuredClone(row));
};

const managesApp = (req: Req, s: Parameters<Handler>[1]) => !req.body.items && s.gameCommerce.appSubscriptions.some((row) => row.id === req.params[0]);
const manageSubscription: Handler = (req, state) => {
  const row = state.gameCommerce.appSubscriptions.find((sub) => sub.id === req.params[0] && sub.user_id === ME.id);
  if (!row) return notFound("Subscription");
  if (req.method === "DELETE") {
    row.status = 3;
    row.renewal_mutations = null;
    return noContent();
  }
  const { body } = req;
  const planId = row.renewal_mutations?.items[0]?.plan_id ?? row.items[0].plan_id;
  const plan = tiers.find((entry) => entry.id === planId);
  if (!plan) return notFound("Plan");
  const source = state.paymentSources.find((item) => item.id === body.payment_source_id && !item.invalid && item.type !== 19);
  if (body.payment_source_id != null && !source) return fail(400, 50035, "Unknown payment method");
  const currency = body.currency ?? row.currency;
  if (currency !== "usd" && currency !== "eur") return fail(400, 50035, "Invalid currency");
  const subtotal = localPlan(plan, currency).price;
  const tax = Math.round(subtotal / 10);
  if (req.path.endsWith("/preview")) return ok({ subtotal, tax, total: subtotal + tax, tax_inclusive: false, currency,
    subscription_period_start: row.current_period_end, subscription_period_end: iso(billingPeriodEnd(plan, Date.parse(row.current_period_end)).getTime()),
    invoice_items: [{ subscription_plan_id: plan.id, amount: subtotal, quantity: 1 }],
    checkout_context: { allowed_currencies: ["usd", "eur"], payment_sources: state.paymentSources.map((item) => ({ id: item.id, enabled: !item.invalid && item.type !== 19 })) } });
  const { expected_invoice_price: due, expected_renewal_price: renewal } = body;
  if (!isRecord(due) || due.amount !== 0 || due.currency !== currency || !isRecord(renewal) || renewal.amount !== subtotal || renewal.currency !== currency) {
    return fail(400, 50035, "The renewal price changed");
  }
  const failure = offlineBillingFailure(state.gameCommerce);
  if (failure) return failure;
  if (body.status === 1 && row.status === 3) row.status = 1;
  else if (source) {
    const error = savedPaymentInitializationError(req, state.roleSubscriptions, source);
    if (error) return error;
    row.payment_source_id = source.id;
    row.payment_gateway = source.payment_gateway;
  } else if (body.currency) row.currency = currency;
  else return fail(400, 50035, "Invalid subscription update");
  return ok(row);
};

const oauth = (req: Req) => index.has(q1(req, "client_id") ?? "");
function projectApplication(bot: typeof projectBots[number]): DirectoryApplication {
  return {
    id: bot.id, name: bot.username, bot, conjure_project_id: projectId,
    ...(voiceAppBot && { icon: hash(bot.username) }),
    ...(bot === voiceAppBot && { embedded_surfaces: [2], embedded_activity_config: { supported_platforms: ["web"] } }),
  };
}
export function publicApplication(id: string) {
  const bot = projectBots.find((entry) => entry.id === id);
  return bot ? projectApplication(bot) : index.get(id);
}
const detail = (req: Req) => index.has(req.params[0]);
const profile = (req: Req) => {
  const entry = publicApplication(req.params[0]);
  if (!entry) return notFound("Application");
  if (entry === pixel && new URLSearchParams(globalThis.location?.search).get("conjure") === "directory") {
    dispatch("CONJURING_PROJECT_UPDATE", { project_id: projectId, project: { id: projectId, preview_application_id: pixel.id } });
  }
  return ok(entry);
};
export const appDirectoryRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/embedded-applications$/, handler: (req, state) => {
    const guildId = req.params[0], channelId = q1(req, "channel_id");
    if (!GUILDS.some(g => g.id === guildId) || channelId && state.channels.get(channelId)?.guild_id !== guildId) return notFound("Channel");
    if (q1(req, "surface") !== "1") return fail(400, 50035, "Invalid surface");
    if (appChannel === "error") return fail(503, 0, "Application unavailable");
    if (appChannel == null || appChannel === "empty" || guildId !== G.lounge.id) return ok({ items: [] });
    return ok({ items: [
      { application: index.get(U.warden.id), status: { supported: false, reason: 2 } },
      { application: index.get(U.pingu.id), status: { supported: true } },
      { application: shelfApp, status: { supported: false, reason: 1 } },
    ] });
  } },
  { method: "GET", pattern: /^\/subscription-plans\/(\d+)\/subscription-group-listing$/, matches: (req) => tiers.some((tier) => tier.id === req.params[0]),
    handler: (req) => {
      const server = req.params[0] === serverPlan.id;
      return ok({ id: server ? serverGroup.id : group.id, subscription_listings: (server ? [together] : [subscription, pro]).map((row) => ({
        id: row.sku.id, application_id: pixel.id, name: row.sku.name, description: row.description, sku_flags: row.sku.flags, published: true,
        store_listing_benefits: row.benefits, subscription_plans: tiers.filter((tier) => tier.sku_id === row.sku.id),
      })) });
    } },
  { method: "DELETE", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)$/, matches: managesApp, handler: manageSubscription },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)(?:\/preview)?$/, matches: managesApp, handler: manageSubscription },
  { method: "GET", pattern: /^\/application-directory-static\/categories$/, handler: () => ok(categories) },
  { method: "GET", pattern: /^\/application-directory-static\/collections$/, handler: (req) => ok(q1(req, "surface") === "3" ? voiceBanner : q1(req, "surface") === "2" ? launcherCollections : collections) },
  { method: "GET", pattern: /^\/activities\/shelf$/, handler: () => ok(unpublishedActivity ? { applications: [], assets: {}, activities: [] } : { applications: [shelfApp], assets: {},
    activities: [{ application_id: shelfApp.id, supported_platforms: ["web"], requires_age_gate: false,
      client_platform_config: { web: { label_type: 1, label_from: iso(Date.now() - 86_400_000), label_until: iso(Date.now() + 86_400_000), omit_badge_from_surfaces: [] } } }] }) },
  { method: "GET", pattern: /^\/applications\/(\d+)\/(managed|quick)-links\/(\d+)$/, handler: ({ params: [appId, type, id] }) => {
    if (appId !== shelfApp.id || id !== "123") return notFound("Activity link");
    return type === "managed"
      ? ok({ application_id: appId, link_id: "0-123", title: "Lunar Harvest", description: "Help gather the moonberries.",
        custom_id: "harvest:moonberries", asset_id: sf(base, 633) })
      : ok({ application_id: appId, link_id: "1-123", title: "Visit Starfield Farm", description: "Meet your friends in the greenhouse.",
        custom_id: "farm:starfield", asset_path: `${appId}/123/greenhouse.png` });
  } },
  { method: "GET", pattern: /^\/applications\/(\d+)\/application-command-index$/, matches: detail,
    handler: (req) => ok(req.params[0] === shelfApp.id ? { applications: [shelfApp], application_commands: noEntryPoint ? [] : [primary] } : commands(req.params[0] === pixel.id)) },
  { method: "GET", pattern: /^\/users\/@me\/application-command-index$/, handler: (_, state) =>
    ok(commands(mockConnections(state).grants.some((grant) => grant.application.id === pixel.id && grant.scopes.includes("applications.commands")))) },
  { method: "GET", pattern: /^\/application-directory-static\/search$/, handler: results },
  { method: "GET", pattern: /^\/application-directory-static\/applications\/(\d+)$/, handler: profile },
  { method: "GET", pattern: /^\/application-directory-static\/applications\/(\d+)\/similar$/, handler: (req) => ok({ applications: apps.filter((item) => item.id !== req.params[0]).slice(0, 3) }) },
  { method: "GET", pattern: /^\/users\/@me\/guilds\/integration-application-ids$/, handler: () => ok({ [G.lounge.id]: [pixel.id, U.pingu.id], [G.pixel.id]: [pixel.id] }) },
  { method: "GET", pattern: /^\/applications\/public$/, matches: (req) => !gameApplicationQuery(req), handler: (req) => {
    const ids = new Set(req.query.application_ids ?? []);
    if (appChannel === "error" && ids.has(U.pingu.id)) return fail(503, 0, "Application unavailable");
    const records: unknown[] = hubApplications.filter((row) => ids.has(row.id));
    for (const bot of projectBots) if (ids.has(bot.id)) records.push(projectApplication(bot));
    for (const id of ids) {
      const row = index.get(id);
      if (id === closedProjectApp && projectBots.length) records.push({ id, name: "Closed beta", conjure_project_id: "1400000000000000652" });
      if (row) records.push(row === pixel && restriction === "public-restricted" ? { ...row, content_classification: adultContent } : row);
    }
    return ok(records);
  } },
  { method: "GET", pattern: /^\/conjure\/applications\/(\d+)\/channels$/, handler: (req) => {
    if (appChannel == null || req.params[0] !== U.pingu.id) return notFound("Application");
    return ok(appChannel === "empty" ? [] : [{ guild_id: G.lounge.id, channel_id: G.lounge.ch["pingu-games"] }]);
  } },
  { method: "GET", pattern: /^\/application-directory\/applications\/(\d+)\/embed$/, handler: profile },
  { method: "GET", pattern: /^\/applications\/(\d+)\/public$/, matches: (req) => detail(req) || projectBots.some(bot => bot.id === req.params[0]), handler: profile },
  { method: "GET", pattern: /^\/applications\/(\d+)\/disclosures$/, matches: detail, handler: () => ok({ disclosures: [1], all_acked: false }) },
  { method: "POST", pattern: /^\/applications\/(\d+)\/disclosures$/, matches: detail, handler: () =>
    receiptError ? fail(503, 0, "Could not save disclosures") : noContent() },
  { method: "GET", pattern: /^\/oauth2\/authorize$/, matches: oauth, handler: (req) => ok({ application: index.get(q1(req, "client_id") ?? ""), user: ME,
    guilds: GUILDS.map((guild) => ({ id: guild.id, name: guild.properties.name, permissions: String(guildPermissions(guild)) })) }) },
  { method: "POST", pattern: /^\/oauth2\/authorize$/, matches: oauth, handler: (req, state) => {
    const target = req.body.guild_id;
    if (req.body.authorize !== true || (req.body.integration_type === 0 && !GUILDS.some((row) => row.id === target))) return fail(400, 50035, "Bad target");
    const application = index.get(q1(req, "client_id") ?? "");
    if (typeof target === "string" && req.body.integration_type === 0 && application) return installMockApp(state, target, application, req.body.permissions);
    if (req.body.integration_type === 1 && application?.integration_types_config?.[1]) {
      const { grants } = mockConnections(state);
      if (!grants.some((grant) => grant.application.id === application.id && grant.scopes.includes("applications.commands"))) {
        const grant = { id: sf(Date.now()), application, scopes: ["applications.commands"] };
        grants.push(grant);
        dispatch("OAUTH2_TOKEN_CREATE", grant);
      }
    } else return fail(400, 50035, "Bad target");
    return ok({ location: "https://discord.com/oauth2/authorized" });
  } },
  { method: "GET", pattern: /^\/applications\/(\d+)\/store-layout$/, matches: (req) => req.params[0] === pixel.id,
    handler: () => ok({ subscriptions: [subscription, pro, together].map(layoutItem), otps: [listing, paint, sky].map(layoutItem) }) },
  { method: "GET", pattern: /^\/store\/published-listings\/skus$/, matches: (req) => q1(req, "application_id") === pixel.id,
    handler: () => ok([group, subscription, pro, serverGroup, together, listing, paint, sky]) },
  { method: "GET", pattern: /^\/store\/published-listings\/skus\/(\d+)\/subscription-plans$/, matches: (req) => tiers.some((tier) => tier.sku_id === req.params[0]),
    handler: (req) => ok(tiers.filter((tier) => tier.sku_id === req.params[0]).map((tier) => ({ ...tier,
      prices: { 0: { country_prices: { prices: ["usd", "eur"].map((currency) => ({ currency, amount: localPlan(tier, currency).price })) } } },
    }))) },
  { method: "GET", pattern: /^\/users\/@me\/billing\/eligible-application-subscription-guilds$/,
    handler: (req) => ok(q1(req, "application_id") === pixel.id && q1(req, "sku_id") === serverPlan.sku_id ? eligible : []) },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/entitlements$/, matches: (req) => eligible.includes(req.params[0]),
    handler: (req, s) => ok(s.gameCommerce.appEntitlements.filter((grant) => grant.guild_id === req.params[0])) },
  { method: "POST", pattern: /^\/users\/@me\/billing\/subscriptions(?:\/preview)?$/, matches: (req) => !!subscriptionPlan(req), handler: appSubscription },
  { method: "PATCH", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)(?:\/preview)?$/, matches: (req) => !!subscriptionPlan(req), handler: appSubscription },
  { method: "GET", pattern: /^\/users\/@me\/applications\/(\d+)\/entitlements$/, matches: (req) => req.params[0] === pixel.id,
    handler: (_, s) => ok([{ id: sf(base, 39), application_id: pixel.id, user_id: ME.id, sku_id: sky.sku.id },
      ...s.gameCommerce.appEntitlements.filter((grant) => !grant.guild_id)]) },
  ...[listing, paint].flatMap<Route>(({ sku }) => {
    const matches = (req: Req) => req.params[0] === sku.id;
    return [
      { method: "GET", pattern: /^\/store\/skus\/(\d+)\/purchase$/, matches, handler: (req, s) => {
        if (q1(req, "gift") !== "false") return fail(400, 50035, "Invalid app checkout.");
        if (q1(req, "test_mode") && (q1(req, "test_mode") !== "true" || !sandboxAccess(s.gameCommerce, pixel.id))) return fail(403, 50001, "Missing developer access.");
        return ok(purchaseQuote(s.gameCommerce, req, sku.price.amount));
      } },
      { method: "POST", pattern: /^\/store\/skus\/(\d+)\/purchase$/, matches, handler: (req, s) => {
        if (req.body.gift !== false) return fail(400, 50035, "Invalid app checkout.");
        const sandbox = req.body.test_mode === true;
        if (req.body.test_mode != null && (!sandbox || !sandboxAccess(s.gameCommerce, pixel.id) || req.body.payment_source_id || req.body.apply_wallet_balance)) {
          return fail(403, 50001, "Invalid developer checkout.");
        }
        return offlinePurchase(req, s, { applicationId: pixel.id, amount: sku.price.amount, grants: s.gameCommerce.appEntitlements, repeatable: sku.type === 3, sandbox });
      } },
    ];
  }),
  { method: "GET", pattern: /^\/reporting\/menu\/application$/, handler: () => ok({ version: 1, variant: "app", language: "en", root_node_id: 0, success_node_id: 2,
    nodes: { 0: { id: 0, header: "Report App", elements: [{ type: "app_preview" }], children: [["Spam or scam", 1]] },
      1: { id: 1, header: "Review your report", elements: [{ type: "breadcrumbs" }], button: { type: "submit" } },
      2: { id: 2, header: "Report Submitted", elements: [{ type: "success" }, { type: "deauthorize_app" }], button: { type: "done" } } } }) },
  { method: "POST", pattern: /^\/reporting\/application$/, handler: ({ body }) => body.name === "application" && index.has(String(body.application_id))
    && (["app_directory", "authorized_apps_settings", "user_profile"].includes(String(body.entrypoint)) || body.entrypoint === "app_launcher" && body.channel_id)
    ? noContent() : fail(400, 50035, "Bad app report") },
];
