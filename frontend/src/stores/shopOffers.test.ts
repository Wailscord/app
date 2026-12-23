import { afterEach, expect, test, vi } from "vitest";
import type { ShopProduct } from "./actions/shop";
import { offeredPrices, shopDiscountSource, shopOwnership, bundleSaving, daysUntil } from "./shopOffers";
import { collectionSale, productPromotion, promotionTag, type ShopPromotion } from "./shopPromotions";
import { ME } from "@/platform/mock/fixtures/users";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, proxied: (url: string) => url }));
afterEach(() => { vi.useRealTimers(); });

const usd = { amount: 500, currency: "usd" }, orbs = { amount: 2000, currency: "discord_orb" };
const product: ShopProduct = { sku_id: "1", type: 0, name: "Comet", items: [{ type: 0, sku_id: "1" }],
  prices: { 0: { country_prices: { prices: [usd, orbs] } } } };
const now = Date.parse("2026-12-10T12:00:00Z");
const sale: ShopPromotion = { id: "9", application_id: "2", display_name: "Winter Sale", reward_status: 1, sku_ids: ["1"],
  reward_config: { discount: { type: 2, amount: 20, fiat_enabled: true } }, ends_at: "2026-12-13T12:00:00Z",
  tenant_metadata: { collectibles: { type: "COLLECTION_SALE", collection_id: "7" } } };

test("money leads until the balance covers the Orbs price, and a chosen currency always leads", () => {
  expect(offeredPrices(product, false, 1999)).toEqual([usd, orbs]);
  expect(offeredPrices(product, false, 2000)).toEqual([orbs, usd]);
  expect(offeredPrices(product, false, 2000, "fiat")).toEqual([usd, orbs]);
  expect(offeredPrices(product, false, 0, "orbs")).toEqual([orbs, usd]);
});

test("member prices name Nitro or Xbox as their source and nobody else gets them", () => {
  const xbox = { active_perks_bitmask: [String(1n << 24n)], config_by_perk: { 24: { source: [2] } } };
  expect(shopDiscountSource({ ...ME, premium_type: 2 })).toBe("nitro");
  expect(shopDiscountSource({ ...ME, premium_type: 0, perks: xbox })).toBe("xbox");
  expect(shopDiscountSource({ ...ME, premium_type: 0, perks: undefined })).toBe(null);
});

test("a bundle is blocked by one owned part, owned with all of them, and shows what it saves", () => {
  const part = { ...product, sku_id: "3" };
  const bundle: ShopProduct = { ...product, sku_id: "4", type: 1000, bundled_products: [product, part],
    items: [{ type: 0, sku_id: "1" }, { type: 0, sku_id: "3" }] };
  expect(shopOwnership(bundle, new Set(["1"]))).toBe("partial");
  expect(shopOwnership(bundle, new Set(["1", "3"]))).toBe("owned");
  expect(bundleSaving(bundle, { amount: 750, currency: "usd" })).toEqual({ original: 1000, percentage: 25 });
});

test("a sale marks only its items and ends on time", () => {
  expect(productPromotion(sale, product, { sku_id: "7" }, now)).toBe(sale);
  expect(productPromotion(sale, { ...product, sku_id: "5" }, { sku_id: "7" }, now)).toBe(null);
  expect(productPromotion(sale, product, { sku_id: "7" }, Date.parse("2026-12-13T12:00:00Z"))).toBe(null);
  expect(collectionSale(sale, "7", now)?.percent).toBe(20);
  expect(collectionSale(sale, "8", now)).toBe(null);
  expect(promotionTag(sale, now)?.label).toContain("Winter Sale");
});

test("days left count calendar days rather than full 24 hour spans", () => {
  expect(daysUntil(new Date(2026, 11, 11, 0, 30).getTime(), new Date(2026, 11, 10, 23, 30).getTime())).toBe(1);
});
