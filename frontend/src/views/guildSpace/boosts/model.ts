import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import type { GuildSpacePowerup, GuildSpacePowerupEntitlement as BoostEntitlement } from "@/stores/guildSpace";

export const boostSKUs = {
  levels: ["1341586379779604621", "1341586379779604622", "1341586379779604623"],
  tag: "1351706802684952639", roleStyles: "1354906318279807056", vanity: "1387197800336330924",
  badgePacks: ["1395150519886024775", "1395150923734581339", "1466209416922667288", "1466209416931055898"],
  uploads: "1479204648718958665", theme: "1493634428604252161",
} as const;
interface MonetizationMetadata { game_server?: { boost_price?: number }; powerup?: { boost_price?: number } }
const overrideSKUs: Record<string, true> = {
  [boostSKUs.levels[0]]: true, [boostSKUs.levels[1]]: true, [boostSKUs.levels[2]]: true,
  [boostSKUs.tag]: true, [boostSKUs.roleStyles]: true, [boostSKUs.badgePacks[0]]: true, [boostSKUs.badgePacks[1]]: true,
  [boostSKUs.badgePacks[2]]: true, [boostSKUs.badgePacks[3]]: true,
};
const featureCosts = [
  ["VANITY_URL", 5, 3], ["GUILD_TAGS", 3, 0], ["ENHANCED_ROLE_COLORS", 3, 0],
  ["GUILD_TAGS_BADGE_PACK_PETS", 3, 0], ["GUILD_TAGS_BADGE_PACK_FLEX", 5, 0],
  ["GUILD_TAGS_BADGE_PACK_PLANT", 3, 0], ["GUILD_TAGS_BADGE_PACK_CREEPY_CRAWLIES", 2, 0],
] as const;
export type BoostActivation = "inactive" | "powerup" | "level" | "override";
export function boostActivation(guild: Guild, skuId: string, entitlements: readonly BoostEntitlement[]): BoostActivation {
  if (skuId === boostSKUs.theme && guild.features.includes("GUILD_THEME")) return "powerup";
  if (skuId === boostSKUs.vanity && (guild.premium_tier ?? 0) >= 3) return "level";
  if (guild.features.includes("PREMIUM_TIER_3_OVERRIDE") && overrideSKUs[skuId]) return "override";
  return entitlements.some((entitlement) => entitlement.sku_id === skuId) ? "powerup" : "inactive";
}
export interface BoostBalance { total: number; spent: number; available: number }
export function boostBalance(guild: Guild, entitlements: readonly BoostEntitlement[]): BoostBalance {
  const override = guild.features.includes("PREMIUM_TIER_3_OVERRIDE");
  const tier = guild.premium_tier ?? 0;
  let spent = override ? 0 : levelBoosts[tier] ?? 0;
  const premium = guild.premium_features;
  const features = premium && typeof premium === "object" && "features" in premium && Array.isArray(premium.features) ? premium.features : [];
  for (const [feature, cost, includedInLevel] of featureCosts) {
    if (override && feature !== "VANITY_URL") continue;
    if (features.includes(feature) && (!includedInLevel || tier < includedInLevel)) spent += cost;
  }
  for (const entitlement of entitlements) {
    if (entitlement.sku?.tenant_metadata?.guild_monetization?.game_server == null) continue;
    const own = entitlement.tenant_metadata?.guild_monetization as MonetizationMetadata | undefined;
    const sku = entitlement.sku.tenant_metadata.guild_monetization as MonetizationMetadata;
    spent += own?.game_server?.boost_price ?? own?.powerup?.boost_price ?? sku.game_server?.boost_price ?? sku.powerup?.boost_price ?? 0;
  }
  const total = guild.premium_subscription_count ?? 0;
  return { total, spent, available: Math.max(0, total - spent) };
}
export const levelBoosts = [0, 2, 7, 14];
export const boostLevelName = (tier: number) => t((["LcKgJd", "nzXtaS", "h33/uW", "BfF6ED"] as const)[tier] ?? "LcKgJd");
export function boostLevelAfter(guild: Guild, entitlements: readonly BoostEntitlement[], change: number): number {
  const level = guild.features.includes("PREMIUM_TIER_3_OVERRIDE") ? 0 : levelBoosts[guild.premium_tier ?? 0] ?? 0;
  const count = level + boostBalance(guild, entitlements).available + change;
  return Math.max(0, levelBoosts.findLastIndex((needed) => count >= needed));
}
export function availableForPowerup(guild: Guild, powerup: GuildSpacePowerup, entitlements: readonly BoostEntitlement[], catalog: ReadonlyMap<string, GuildSpacePowerup>): number {
  let available = boostBalance(guild, entitlements).available;
  if (powerup.type === "level" && powerup.skuId === boostSKUs.levels[2] && entitlements.some((item) => item.sku_id === boostSKUs.vanity)) {
    available += catalog.get(boostSKUs.vanity)?.cost ?? 0;
  }
  return available;
}
export function boostBlocker(guild: Guild, powerup: GuildSpacePowerup, entitlements: readonly BoostEntitlement[]): { kind: "included" | "dependency" | "dependent"; skuId?: string } | null {
  const state = boostActivation(guild, powerup.skuId, entitlements);
  if (state === "level" || state === "override") return { kind: "included" };
  if (state === "powerup") {
    const dependent = entitlements.find((item) => item.sku?.dependent_sku_id === powerup.skuId);
    return dependent ? { kind: "dependent", skuId: dependent.sku_id } : null;
  }
  const missing = powerup.dependencies.find((id) => !entitlements.some((item) => item.sku_id === id));
  return missing ? { kind: "dependency", skuId: missing } : null;
}
export interface BoostSlot {
  id: string; subscription_id: string; canceled: boolean; cooldown_ends_at?: string | null;
  premium_guild_subscription: { id: string; guild_id: string; ended?: boolean; pause_ends_at?: string | null } | null;
}
export function availableBoostSlots(slots: readonly BoostSlot[], now = Date.now()): BoostSlot[] {
  return slots.filter((slot) => slot.premium_guild_subscription == null && !(slot.cooldown_ends_at != null && Date.parse(slot.cooldown_ends_at) >= now));
}
export function configurablePowerup(skuId: string): "tag" | "roles" | "vanity" | "theme" | null {
  if (skuId === boostSKUs.tag || boostSKUs.badgePacks.some((id) => id === skuId)) return "tag";
  if (skuId === boostSKUs.roleStyles) return "roles";
  if (skuId === boostSKUs.vanity) return "vanity";
  if (skuId === boostSKUs.theme) return "theme";
  return null;
}
