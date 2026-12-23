import { expect, test } from "vitest";
import { COLLECTIBLES_APPLICATION_ID } from "@/stores/actions/shop";
import { nitroWishlistSku } from "@/stores/actions/wishlist";
import type { ProfileWishlist, WishlistItem } from "@/views/profile/contentTypes";
import { Line } from "@/views/profile/wishlistProducts";
import { giftProducts } from "./giftWishlistData";

const now = Date.parse("2026-12-01T10:00:00Z");
const owner = "20";
const games = new Set(["30"]);
const scope = [COLLECTIBLES_APPLICATION_ID, ...games];
function game(id: string) {
  return { id, application_id: "30", name: `Game item ${id}`, product_line: Line.game, flags: 4 };
}
function row(id: string): WishlistItem {
  return { sku_id: id, sku_product_line: Line.game, sku_name: `Game item ${id}`, sku: game(id), is_owned: false };
}
function list(...wishlist_items: WishlistItem[]): ProfileWishlist {
  return { id: "10", user_id: owner, wishlist_items };
}
function fill(...ids: string[]) {
  const reasons: Record<string, Record<string, string>> = {};
  for (const id of ids) reasons[id] = { [owner]: "RECOMMENDATION" };
  return { owner, scope, data: { skus: ids.map(game), skus_to_user_and_reason: reasons } };
}

test("owned, expired and withdrawn rows block even an apparently available recommendation for the same SKU", () => {
  const items = list({ ...row("1"), is_owned: true }, { ...row("2"), shop_unpublished_at: new Date(now).toISOString() },
    { ...row("3"), sku: undefined }, { ...row("4"), sku: { ...game("4"), flags: 0 } },
    { ...row("5"), sku: { ...game("5"), deleted: true } }, { ...row("6"), sku: { ...game("6"), external_purchase_url: "https://example.org" } });
  const result = giftProducts(items, games, now, fill("1", "2", "3", "4", "5", "6", "7"));
  expect(result.count).toBe(0);
  expect(result.products.map((item) => item.row.sku_id)).toEqual(["7"]);
});

test("fill is bound to the exact recipient, reason and requested storefront, never an indirect private list", () => {
  const recommendations = fill("1", "2", "3", "4", "5", "5");
  recommendations.data.skus_to_user_and_reason["1"] = { "21": "RECOMMENDATION" };
  recommendations.data.skus_to_user_and_reason["2"] = { [owner]: "WISHLIST" };
  recommendations.data.skus[2].application_id = "31";
  recommendations.data.skus[3].flags = 0;
  const result = giftProducts(undefined, new Set(["30", "31"]), now, recommendations);
  expect(result.products.map((item) => item.row.sku_id)).toEqual(["5"]);
  const previousRecipient = { ...recommendations, owner: "21" };
  expect(giftProducts(list(row("6")), games, now, previousRecipient).products.map((item) => item.row.sku_id)).toEqual(["6"]);
});

test("preserves list order and the full eligible count for View All, filling only empty slots", () => {
  const items = ["8", "2", "4", "11", "1", "7"].map(row);
  const full = giftProducts(list(...items), games, now, fill("30"));
  expect(full.count).toBe(6);
  expect(full.products.map((item) => item.row.sku_id)).toEqual(["8", "2", "4", "11", "1"]);
  const mixed = giftProducts(list(items[0], items[1]), games, now, fill("2", "4", "5", "6", "7"));
  expect(mixed.count).toBe(2);
  expect(mixed.products.map((item) => item.row.sku_id)).toEqual(["8", "2", "4", "5", "6"]);
});

test("premium claims, Orbs-only cosmetics and bundles containing an owned item never displace giftable picks", () => {
  function collectible(id: string, patch: Record<string, unknown> = {}) {
    return { ...row(id), sku_product_line: Line.collectible, sku: {
      id, application_id: COLLECTIBLES_APPLICATION_ID, flags: 4, product_line: Line.collectible, ...patch,
    } };
  }
  const items = list({ ...collectible("1"), is_owned: true },
    collectible("2", { tenant_metadata: { collectibles: { premium_type: 2 } } }),
    collectible("3", { prices: { 0: { country_prices: { prices: [{ currency: "discord_orb", amount: 1250 }] } } } }),
    collectible("4", { bundled_skus: [{ id: "1", tenant_metadata: { collectibles: { item: { type: 0 } } } }] }),
    collectible("5", { prices: { 0: { country_prices: { prices: [{ currency: "usd", amount: 399 }] } } } }));
  expect(giftProducts(items, games, now).products.map((item) => item.row.sku_id)).toEqual(["5"]);
});

test("only the actual Nitro wishlist SKU opens plan selection and an owned Nitro does not qualify", () => {
  const nitro = { ...row(nitroWishlistSku), sku_product_line: Line.nitro, sku: { id: nitroWishlistSku, application_id: "521842831262875670" } };
  expect(giftProducts(list(nitro), games, now).count).toBe(1);
  expect(giftProducts(list({ ...nitro, is_owned: true }, { ...row("3"), sku_product_line: Line.nitro, sku: { ...nitro.sku, id: "3" } }), games, now).products).toEqual([]);
});
