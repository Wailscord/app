import type { Guild } from "@/discord/types";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import type { BoostSubscription } from "@/views/guildSpace/boosts/policy";
import type { BoostSlot } from "@/views/guildSpace/boosts/model";
import type { GuildSpacePowerupEntitlement } from "@/stores/guildSpace";
import { G, GUILDS } from "./guilds";
import { ME } from "./users";
import { ROLE_SUBSCRIPTION_FIXTURE } from "./roleSubscriptions";
import { DAY, NOW, iso, sf } from "../util";

export const BOOST_FIXTURE = { sku: "590663762298667008", monthly: "590665532894740483", annual: "590665538238152709",
  nitroSKU: "521847234246082599", nitroMonthly: "511651880837840896", nitroAnnual: "511651885459963904",
  basicSKU: "978380684370378762", basicMonthly: "978380692553465866", basicAnnual: "1024422698568122368" };
export const LEVEL_SKUS = ["1341586379779604621", "1341586379779604622", "1341586379779604623"];
export const PERK_FEATURES: Record<string, string> = {
  "1351706802684952639": "GUILD_TAGS", "1354906318279807056": "ENHANCED_ROLE_COLORS", "1387197800336330924": "VANITY_URL",
  "1395150519886024775": "GUILD_TAGS_BADGE_PACK_PETS", "1395150923734581339": "GUILD_TAGS_BADGE_PACK_FLEX",
  "1466209416922667288": "GUILD_TAGS_BADGE_PACK_PLANT", "1466209416931055898": "GUILD_TAGS_BADGE_PACK_CREEPY_CRAWLIES",
  "1479204648718958665": "MAX_FILE_SIZE_250_MB", "1493634428604252161": "GUILD_THEME",
};
export interface MockPowerupListing {
  summary: string; description?: string;
  powerup_metadata: { category_type: "level" | "perk"; deactivation_cooldown_period_days?: number };
  sku: { id: string; dependent_sku_id?: string; powerup_metadata: { boost_price: number; guild_features?: { additional_emoji_slots: number; additional_sound_slots: number; additional_sticker_slots: number; features: string[] } } };
}
export interface MockBoostSubscription extends BoostSubscription { entitlements?: { sku_id: string; sku: { name: string } }[] }
export interface PendingBoostPayment {
  subscription: MockBoostSubscription; purchasedSlots: number; sourceId: string; baseline: string | null; signature: string;
  price: { amount: number; currency: string; recurring: number };
}
export interface GuildBoostMockState {
  listings: MockPowerupListing[];
  entitlements: Map<string, GuildSpacePowerupEntitlement[]>;
  plans: BoostPlan[];
  subscriptions: MockBoostSubscription[];
  slots: BoostSlot[];
  pendingPayments: Map<string, PendingBoostPayment>;
  profiles: Map<string, Record<string, unknown>>;
  sequence: number;
}

const baseline = new Map(GUILDS.map((guild) => [guild.id, {
  premium_tier: guild.properties.premium_tier, premium_subscription_count: guild.properties.premium_subscription_count,
  premium_features: guild.properties.premium_features, theme: guild.properties.theme,
  vanity_url_code: guild.properties.vanity_url_code, features: guild.properties.features,
}]));
function listing(id: string, title: string, cost: number, dependency?: string, level = false): MockPowerupListing {
  return { summary: title, description: `${title} for your server.`, powerup_metadata: { category_type: level ? "level" : "perk", deactivation_cooldown_period_days: 7 },
    sku: { id, ...(dependency ? { dependent_sku_id: dependency } : {}), powerup_metadata: { boost_price: cost,
      ...(level ? { guild_features: { additional_emoji_slots: 50, additional_sound_slots: 8, additional_sticker_slots: 5, features: levelFeatures[LEVEL_SKUS.indexOf(id)] } } : {}) } } };
}
function plan(id: string, sku_id: string, price: number, interval: 1 | 2, discounted = price): BoostPlan {
  const prices = (amount: number) => ({ country_prices: { prices: [{ amount, currency: "usd", exponent: 2 }] }, payment_source_prices: {} });
  return { id, sku_id, price, currency: "usd", interval, interval_count: 1, prices: { "0": prices(price), "3": prices(discounted) } };
}
export function boostEntitlement(state: GuildBoostMockState, skuId: string): GuildSpacePowerupEntitlement {
  const sku = state.listings.find((listing) => listing.sku.id === skuId)?.sku;
  return { id: String(1400000000000010000n + BigInt(state.sequence++)), sku_id: skuId, ends_at: null, sku: structuredClone(sku) };
}
const levelFeatures = [["INVITE_SPLASH"], ["BANNER"], ["ANIMATED_BANNER", "VANITY_URL"]];
const perkFeatures = new Set([...Object.values(PERK_FEATURES), ...levelFeatures.flat()]);
export function syncMockPowerups(guild: Guild, state: GuildBoostMockState) {
  const entitlements = state.entitlements.get(guild.id) ?? [];
  guild.premium_tier = LEVEL_SKUS.reduce((tier, id, index) => entitlements.some((item) => item.sku_id === id) ? index + 1 : tier, 0);
  const grants = new Set(levelFeatures.slice(0, guild.premium_tier).flat());
  for (const { sku_id } of entitlements) if (PERK_FEATURES[sku_id]) grants.add(PERK_FEATURES[sku_id]);
  guild.premium_features = { features: [...grants] };
  const permanent = baseline.get(guild.id)?.features;
  guild.features = [...guild.features.filter((feature) => !grants.has(feature) && (!perkFeatures.has(feature) || permanent?.includes(feature))), ...grants];
}
export function guildBoostMockState(): GuildBoostMockState {
  for (const guild of GUILDS) {
    const original = baseline.get(guild.id);
    if (original) Object.assign(guild.properties, structuredClone(original));
  }
  const started = NOW - 12 * DAY;
  const subscriptionId = sf(started);
  const state: GuildBoostMockState = {
    listings: [listing(LEVEL_SKUS[0], "Level 1", 2, undefined, true), listing(LEVEL_SKUS[1], "Level 2", 5, LEVEL_SKUS[0], true), listing(LEVEL_SKUS[2], "Level 3", 7, LEVEL_SKUS[1], true),
      listing("1351706802684952639", "Server Tags", 3), listing("1354906318279807056", "Enhanced Role Styles", 3), listing("1387197800336330924", "Custom Invite Link", 5),
      listing("1395150519886024775", "Pet Badge Pack", 3, "1351706802684952639"), listing("1395150923734581339", "Flex Badge Pack", 5, "1351706802684952639"), listing("1466209416922667288", "Plant Badge Pack", 3, "1351706802684952639"),
      listing("1466209416931055898", "Creepy Crawly Badge Pack", 2, "1351706802684952639"), listing("1479204648718958665", "Larger Uploads", 3), listing("1493634428604252161", "Server Theme", 3)],
    entitlements: new Map(), pendingPayments: new Map(), profiles: new Map(), sequence: 100,
    plans: [plan(BOOST_FIXTURE.nitroMonthly, BOOST_FIXTURE.nitroSKU, 999, 1), plan(BOOST_FIXTURE.nitroAnnual, BOOST_FIXTURE.nitroSKU, 9999, 2),
      plan(BOOST_FIXTURE.basicMonthly, BOOST_FIXTURE.basicSKU, 299, 1), plan(BOOST_FIXTURE.basicAnnual, BOOST_FIXTURE.basicSKU, 2999, 2),
      plan(BOOST_FIXTURE.monthly, BOOST_FIXTURE.sku, 499, 1, 349), plan(BOOST_FIXTURE.annual, BOOST_FIXTURE.sku, 4999, 2, 3499)],
    subscriptions: [{ id: subscriptionId, user_id: ME.id, type: 1, status: 1, currency: "usd", payment_source_id: ROLE_SUBSCRIPTION_FIXTURE.paymentSource, payment_gateway: 1,
      current_period_start: iso(started), current_period_end: iso(started + 30 * DAY), items: [{ plan_id: BOOST_FIXTURE.nitroMonthly, quantity: 1 }],
      entitlements: [{ sku_id: BOOST_FIXTURE.nitroSKU, sku: { name: "Nitro" } }] }],
    slots: [{ id: sf(started, 1), subscription_id: subscriptionId, canceled: false, cooldown_ends_at: iso(NOW + 2 * DAY),
      premium_guild_subscription: { id: sf(started, 4), guild_id: G.lounge.id, ended: false, pause_ends_at: null } },
      { id: sf(started, 2), subscription_id: subscriptionId, canceled: false, cooldown_ends_at: null, premium_guild_subscription: null }],
  };
  for (const guild of GUILDS) {
    const tier = guild.properties.premium_tier ?? 0;
    state.entitlements.set(guild.id, LEVEL_SKUS.slice(0, tier).map((skuId) => boostEntitlement(state, skuId)));
    if (tier > 0) guild.properties.features = [...new Set([...guild.properties.features, ...levelFeatures.slice(0, tier).flat()])];
  }
  return state;
}
