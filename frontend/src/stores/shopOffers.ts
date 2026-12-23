import type { User } from "@/discord/types";
import { hasNitroPerk } from "@/discord/nitroPerk";
import { Kind, type Price, type ShopProduct } from "./actions/shop";

const ORB = "discord_orb";
const DAY = 86_400_000;
const shopDiscounts = 24;

export type DiscountSource = "nitro" | "xbox";
export type Currency = "orbs" | "fiat";

export function shopDiscountSource(user: User | undefined): DiscountSource | null {
  if (user?.premium_type === 2) return "nitro";
  if (!hasNitroPerk(user, shopDiscounts)) return null;
  const perks = user?.perks as { config_by_perk?: Record<string, { source?: number[] }> } | undefined;
  const source = perks?.config_by_perk?.[shopDiscounts]?.source;
  return !source?.includes(1) && source?.includes(2) ? "xbox" : "nitro";
}

function tierPrice(product: Pick<ShopProduct, "prices">, tier: 0 | 4, orbs: boolean) {
  return product.prices?.[tier]?.country_prices?.prices.find((price) => (price.currency === ORB) === orbs);
}

export function regularPrice(product: ShopProduct) { return tierPrice(product, 0, false); }
export function nitroPrice(product: ShopProduct) { return tierPrice(product, 4, false); }

export function isOrbsOnly(product: ShopProduct) {
  return !!tierPrice(product, 0, true) && !tierPrice(product, 0, false);
}

export function offeredPrices(product: ShopProduct, discounted: boolean, balance: number | null, prefer?: Currency): Price[] {
  const tier = discounted && product.prices?.[4] ? 4 : 0;
  const orbs = tierPrice(product, tier, true), fiat = tierPrice(product, tier, false);
  if (!orbs || !fiat) return orbs ? [orbs] : fiat ? [fiat] : [];
  const enough = balance != null && balance >= orbs.amount;
  return prefer === "orbs" || (prefer !== "fiat" && enough) ? [orbs, fiat] : [fiat, orbs];
}

export function bundleSaving(product: ShopProduct, price: Price) {
  if (!product.bundled_products) return;
  let original = 0;
  for (const part of product.bundled_products) {
    original += part.prices?.[0]?.country_prices?.prices.find((entry) => entry.currency === price.currency)?.amount ?? 0;
  }
  return original > 0 ? { original, percentage: Math.round((original - price.amount) / original * 100) } : undefined;
}

export function shopOwnership(product: ShopProduct, owned: Set<string> | undefined) {
  if (!owned) return "none";
  if (owned.has(product.sku_id)) return "owned";
  if (product.type !== Kind.bundle || !product.items?.length) return "none";
  const parts = product.items.filter((item) => owned.has(item.sku_id)).length;
  return parts === product.items.length ? "owned" : parts ? "partial" : "none";
}

export function isDynamic(product: ShopProduct) {
  return product.type === Kind.effect && !!product.items?.some((item) => item.effects?.some((effect) => effect.randomizedSources?.length));
}

export function daysUntil(at: number, now = Date.now()) {
  const day = (time: number) => {
    const date = new Date(time);
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  };
  return Math.floor((day(at) - day(now)) / DAY);
}
