import { expect, test } from "vitest";
import type { ProfileWishlist } from "./contentTypes";
import { countdown, productPrice, wishlistProducts } from "./wishlistProducts";

const wishlist: ProfileWishlist = {
  id: "10", user_id: "20", wishlist_items: [
    { sku_id: "1", sku_product_line: 7, sku_name: "Orbit", is_owned: true, sku: { id: "1", flags: 4 }, collectibles_item: { type: 0 } },
    { sku_id: "2", sku_product_line: 1, sku_name: "Nitro", is_owned: true, sku: { id: "2", flags: 4 } },
    { sku_id: "3", sku_product_line: 14, sku_name: "Lantern", sku: { id: "3", flags: 0 } },
    { sku_id: "4", sku_product_line: 14, sku_name: "Torch", sku: { id: "4", flags: 4, price: { amount: 400, currency: "usd" } } },
  ],
};

test("the sidebar omits owned products while the tab treats Nitro as repeatable", () => {
  expect(wishlistProducts(wishlist, true).map((product) => product.name)).toEqual(["Lantern", "Torch"]);
  expect(wishlistProducts(wishlist, false).map(({ name, owned, unavailable }) => [name, owned, unavailable])).toEqual([
    ["Orbit", true, false], ["Nitro", false, false], ["Lantern", false, true], ["Torch", false, false],
  ]);
});

test("only the owner can still remove a delisted SKU without current catalog data", () => {
  const deleted = { ...wishlist, wishlist_items: [{ sku_id: "5", sku_name: "Old lantern", sku_product_line: 14 }] };
  expect(wishlistProducts(deleted, false)).toEqual([]);
  expect(wishlistProducts(deleted, false, true)).toMatchObject([{ name: "Old lantern", unavailable: true }]);
});

test("details prefer assigned storefront pricing and never present another purchase type as the regular price", () => {
  const product = wishlistProducts(wishlist, false)[3];
  const pricing = { sku_price_map: { "4": { pricing_result_id: "discount" } }, pricing_result_id_map: {
    discount: { "0": { user_price: [{ amount: 1200, currency: "discord_orb" }] }, "1": { user_price: [{ amount: 500, currency: "usd" }] } },
  } };
  expect(productPrice(product, pricing)).toEqual(["1,200 Orbs"]);
  expect(productPrice(product, { sku_price_map: pricing.sku_price_map })).toEqual([]);
});

test("expiration labels count local dates across midnight and disappear at the deadline", () => {
  const late = new Date(2026, 0, 10, 23, 45).getTime();
  const deadline = new Date(2026, 0, 12, 0, 15).getTime();
  expect(countdown(deadline, late, false)).toBe("2 days left");
  expect(countdown(deadline, late, true)).toBe("2D LEFT");
  expect(countdown(deadline, deadline - 1, true)).toBe("1H LEFT");
  expect(countdown(deadline, deadline, false)).toBeUndefined();
  expect(countdown(deadline, deadline - 30 * 86_400_000 - 1, false)).toBeUndefined();
});
