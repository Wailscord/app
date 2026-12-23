import { expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { emit } from "../dispatcher";
import {
  COLLECTIBLES_APPLICATION_ID, fetchOwnedCollectibles, fetchRelatedCollections, fetchShop, fetchShopCollection,
  fetchShopProduct, fetchShopSelections, itemImage, searchShop, shopImage, shopSort, type ShopFilters,
} from "./shop";
import { offeredPrices, regularPrice, shopOwnership } from "../shopOffers";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => `proxy:${url}` }));

test("the catalog pages published collections five at a time and preserves SKU-specific variants", async () => {
  const skus = ["211", "212"].map((id, i) => ({
    id, name: i === 0 ? "Storm" : "Cloud", selected_options: [{ option_value: i === 0 ? "Blue" : "White" }],
    tenant_metadata: { collectibles: { type: 0, item: { type: 0, asset: "sky" } } },
    prices: { 0: { country_prices: { prices: [{ currency: "jpy", amount: 800 + i * 100 }] } } },
  }));
  service.request.mockResolvedValueOnce({ status: 200, body: {
    total: 11, collections: [{ id: "21", application_id: COLLECTIBLES_APPLICATION_ID, name: "Weather", products: [{ name: "Sky", skus }] }],
  } });
  const { categories, total } = await fetchShop("catalog", 3);
  expect(service.request).toHaveBeenLastCalledWith("GET", "/storefront/collections/applications", expect.objectContaining({
    offset: ["10"], limit: ["5"], with_bundled_skus: ["true"], include_pricing: ["true"], include_unpublished_products: ["false"],
  }), undefined);
  expect(total).toBe(11);
  expect(categories.map((c) => c.name)).toEqual(["Weather"]);
  const cloud = categories[0].products[0].variants?.[1];
  if (!cloud?.items?.[0]) throw new Error("Missing Cloud decoration");
  expect(cloud.variant_label).toBe("White");
  expect(itemImage(cloud.items[0], false)).toBe("proxy:https://cdn.discordapp.com/media/v1/collectibles-shop/212/static");
  expect(regularPrice(cloud)).toEqual({ amount: 900, currency: "jpy" });
});

test("shared SKU batches resolve the exact variants in their primary collections, including reverse server order", async () => {
  service.request.mockImplementation(request);
  const { categories: [night, day] } = await fetchShop("catalog");
  const amber = night.products[0].variants?.[1].sku_id;
  if (!amber) throw new Error("Missing Amber variant");
  service.request.mockClear();
  const ids = [amber, night.products[1].sku_id, day.products[0].sku_id, "900"];
  const items = await fetchShopSelections(ids, new AbortController().signal);
  expect([...items.keys()]).toEqual(ids.slice(0, 3));
  expect(items.get(amber)).toMatchObject({ variantId: amber, product: { name: "Satellite" }, category: { name: night.name } });
  expect(items.get(ids[2])?.product.name).toBe("Solar Flare");
  expect(service.request.mock.calls).toEqual([
    ["GET", "/storefront/products/skus", expect.objectContaining({ sku_ids: ids }), undefined],
    ["GET", "/storefront/collections", expect.objectContaining({ collection_ids: [night.sku_id, day.sku_id], include_unpublished_products: ["false"] }), undefined],
  ]);
});

test("a different primary collection, a removed variant and hidden cards cannot authorize an item", async () => {
  const signal = new AbortController().signal;
  const app = COLLECTIBLES_APPLICATION_ID;
  const sku = { id: "22", name: "Red", tenant_metadata: { collectibles: { type: 0, item: { type: 0 } } } };
  const product = { name: "Star", application_id: app, skus: [sku], tenant_metadata: { collectibles: { primary_collection_id: "11" } } };
  const collection = { id: "11", name: "Night", application_id: app, products: [product] };
  service.request.mockClear().mockResolvedValue({ status: 200, body: { products: [product] } });
  expect((await fetchShopSelections(["22"], signal, () => false)).size).toBe(0);
  expect((await fetchShopSelections(["02"], signal)).size).toBe(0);
  expect((await fetchShopSelections(Array(51).fill("22"), signal)).size).toBe(0);
  expect(service.request).toHaveBeenCalledOnce();
  for (const bad of [{ id: "12" }, { application_id: "91" }, { unpublished_at: "2000-01-01" }, { products: [{ ...product, skus: [{ ...sku, id: "23" }] }] }]) {
    service.request.mockResolvedValueOnce({ status: 200, body: { products: [product] } })
      .mockResolvedValueOnce({ status: 200, body: { collections: [{ ...collection, ...bad }] } });
    expect((await fetchShopSelections(["22"], signal)).size).toBe(0);
  }
});
test("collection details fetch only the requested published drop with prices, variants and bundle contents", async () => {
  service.request.mockImplementation(request);
  const { categories: [night, day] } = await fetchShop("catalog");
  const page = await fetchShopCollection(night.sku_id);
  expect(service.request).toHaveBeenLastCalledWith("GET", "/storefront/collections", expect.objectContaining({
    collection_ids: [night.sku_id], with_bundled_skus: ["true"], include_pricing: ["true"],
    include_unpublished_products: ["false"], include_unpublished_collections: ["false"],
  }), undefined);
  expect(page?.name).toBe(night.name);
  expect(page?.products[0].variants?.map((row) => row.variant_label)).toEqual(["Moonstone", "Amber"]);
  expect(page?.products.at(-1)?.items?.map((row) => row.type)).toEqual([1, 2]);
  expect(page?.products[0].variants?.[1].prices).toEqual(night.products[0].variants?.[1].prices);
  expect((await fetchShopCollection(day.sku_id))?.products.at(-1)?.premium_type).toBe(2);
  expect(await fetchRelatedCollections(night.sku_id)).toEqual([{ id: day.sku_id, name: day.name, src: shopImage(day.hero_banner_url) }]);
  expect(service.request).toHaveBeenLastCalledWith("GET", "/storefront/collections/applications", expect.objectContaining({
    application_id: [COLLECTIBLES_APPLICATION_ID], anchor_collection_id: [night.sku_id], limit: ["12"], use_shop_ordering: ["true"],
    include_products: ["false"], include_pricing: ["false"],
  }), undefined);
});

test("other applications, malformed IDs and expired collections never supply the selected products", async () => {
  const row = { application_id: COLLECTIBLES_APPLICATION_ID, id: "21", name: "Daylight" };
  const sku = { id: "55", name: "Sun", tenant_metadata: { collectibles: { type: 0, item: { type: 0 } } } };
  service.request.mockClear().mockResolvedValueOnce({ status: 200, body: { collections: [
    { ...row, id: "22" }, { ...row, application_id: "77" }, { ...row, unpublished_at: "2000-01-01" },
  ] } }).mockResolvedValueOnce({ status: 200, body: { collections: [{ ...row, is_orbs_exclusive: true, products: [
    { name: "Other", application_id: "88", skus: [sku] },
    { name: "Wrong", skus: [{ ...sku, application_id: "88" }, { ...sku, id: "00" }] }, { name: "Right", skus: [sku] },
  ] }] } });
  await expect(fetchShopCollection("../11")).rejects.toThrow("Invalid collection ID");
  await expect(fetchRelatedCollections("0")).rejects.toThrow("Invalid collection ID");
  expect(service.request).not.toHaveBeenCalled();
  expect(await fetchShopCollection("21")).toBeUndefined();
  expect(await fetchShopCollection("21")).toMatchObject({ is_orbs_exclusive: true, products: [{ name: "Right", sku_id: "55" }] });
});

test("fresh drops keep server order and exclude the anchor, repeated, exclusive and unavailable art", async () => {
  const row = (id: string, url = "https://cdn.discordapp.com/featured.png") => ({ id, application_id: COLLECTIBLES_APPLICATION_ID,
    name: id, tenant_metadata: { collectibles: { featured_block_url: url } } });
  service.request.mockResolvedValueOnce({ status: 200, body: { collections: [
    row("42"), row("1440063059895779408"), row("7", "https://example.com/hero"), { ...row("8"), is_orbs_exclusive: true },
    { ...row("9"), unpublish_settings: { will_unpublish_at: "2000-01-01" } }, row("90"), row("90"),
    ...Array.from({ length: 10 }, (_, i) => row(String(i + 10))),
  ] } });
  expect((await fetchRelatedCollections("42")).map(({ id }) => id)).toEqual(["90", "10", "11", "12", "13", "14", "15", "16"]);
});

test("switching accounts discards a pending storefront response", async () => {
  let finish!: (response: unknown) => void;
  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const result = fetchShopCollection("42");
  emit("LOGOUT", null);
  finish({ status: 200, body: { collections: [{ id: "42", application_id: COLLECTIBLES_APPLICATION_ID, name: "Old drop" }] } });
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
});

test("expired purchases do not mask current Orbs prices and Nitro-only items are not free", async () => {
  service.request.mockImplementation(request).mockResolvedValueOnce({ status: 200, body: [
    { sku_id: "1", expires_at: "2000-01-01T00:00:00Z" }, { sku_id: "2", expires_at: null },
  ] });
  const owned = await fetchOwnedCollectibles();
  expect(owned).toEqual(new Set(["2"]));
  const { categories } = await fetchShop("catalog");
  const reward = categories.flatMap((c) => c.products).find((p) => p.premium_type === 2);
  if (!reward) throw new Error("Missing Nitro reward");
  const { categories: orbs } = await fetchShop("orbs");
  const dusk = orbs.flatMap((c) => c.products).find((p) => p.name === "Dusk");
  if (!dusk) throw new Error("Missing Orbs nameplate");
  const item = await fetchShopProduct(dusk.sku_id);
  expect(offeredPrices(item, false, null)).toEqual([{ amount: 1800, currency: "discord_orb" }]);
  expect(shopOwnership(item, owned)).toBe("none");
  expect(shopOwnership(item, await fetchOwnedCollectibles())).toBe("owned");
  expect(orbs.flatMap((c) => c.products).some((p) => p.sku_id === reward.sku_id)).toBe(false);
});

test("only eligible variants appear in the Orbs Shop and discounts match the displayed currency", async () => {
  const product = { sku_id: "1", type: 0, name: "Blue", items: [{ type: 0, sku_id: "1" }] };
  const eligible = { ...product, sku_id: "2", name: "Red", prices: {
    0: { country_prices: { prices: [{ amount: 450, currency: "usd" }, { amount: 2000, currency: "discord_orb" }] } },
    4: { country_prices: { prices: [{ amount: 300, currency: "usd" }] } },
  } };
  const group = { sku_id: "3", type: 2000, name: "Comet", variants: [product, eligible] };
  service.request.mockResolvedValueOnce({ status: 200, body: { categories: [{ sku_id: "4", name: "Space", products: [group] }] } });
  const { categories: [results] } = await fetchShop("orbs");
  expect(results.products[0].variants?.map((v) => v.name)).toEqual(["Red"]);
  expect(offeredPrices(eligible, true, 0)[0]).toEqual({ amount: 300, currency: "usd" });
});

const noFilters: ShopFilters = { items: [], colors: [], themes: [], orbs: false, collabs: false };

test("search sends bounded text and multiple filters, then resolves the server-ranked variant instead of its first sibling", async () => {
  service.request.mockClear().mockImplementation(request);
  const result = await searchShop({ ...noFilters, items: ["AVATAR_DECORATION", "BUNDLE"],
    colors: ["COLLECTIBLES_COLOR_YELLOW", "COLLECTIBLES_COLOR_RED"], themes: ["COLLECTIBLES_THEME_SCI_FI"], orbs: true }, "  Satellite  ", 1, 5);
  expect(service.request.mock.calls[0]).toEqual(["GET", "/shop/search", {
    search: ["Satellite"], limit: ["5"], offset: ["0"], sort_type: ["relevance"], sort_direction: ["desc"],
    colors: ["COLLECTIBLES_COLOR_YELLOW", "COLLECTIBLES_COLOR_RED"], themes: ["COLLECTIBLES_THEME_SCI_FI"],
    item_types: ["AVATAR_DECORATION", "BUNDLE"], orbs_eligible: ["true"], published_collections_only: ["true"],
  }, undefined]);
  expect(result.hits.map((hit) => hit.product.variant_label)).toEqual(["Amber"]);
  expect(service.request.mock.calls[1]).toEqual(["GET", "/storefront/products/skus", expect.objectContaining({
    sku_ids: [result.hits[0].product.sku_id], with_bundled_skus: ["true"],
  }), undefined]);
  service.request.mockClear();
  expect((await searchShop(noFilters, "z".repeat(257), 1, 5)).hits).toEqual([]);
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(service.request.mock.calls[0][2].search).toEqual(["z".repeat(256)]);
});

test("sort overrides and page boundaries preserve server order even when the batch is reversed", async () => {
  service.request.mockClear().mockImplementation(request);
  expect(shopSort({ ...noFilters, items: ["NAMEPLATE"] }, "")).toBe("popularity");
  expect(shopSort({ ...noFilters, sort: "relevance" }, "")).toBe("recency");
  const filters = { ...noFilters, sort: "price-asc" as const };
  const { hits, total } = await searchShop(filters, "", 1, 3);
  expect(hits.map((hit) => hit.product.name)).toEqual(["Solar Flare", "Sunset Ridge", "Moonstone"]);
  expect(total).toBe(8);
  const next = await searchShop(filters, "", 2, 3);
  expect(next.hits.map((hit) => hit.product.name)).toEqual(["Amber", "Meteor Shower", "Night Sky Bundle"]);
  expect(service.request.mock.calls[2][2]).toMatchObject({ offset: ["3"], sort_type: ["price"], sort_direction: ["asc"] });
  const collabs = await searchShop({ ...noFilters, collabs: true, orbs: true }, "", 1, 10);
  expect(collabs.hits.map((hit) => hit.product.name)).toEqual(["Sunset Ridge"]);
  expect(service.request.mock.calls[4][2].is_first_party).toEqual(["false"]);
});

test("search never hydrates untrusted IDs or starts a second request after cancellation or logout", async () => {
  const response = (sku: string) => ({ status: 200, body: { skus: [sku], pagination: { offset: 0, limit: 5, total: 1 } } });
  service.request.mockClear().mockResolvedValueOnce(response("01"));
  await expect(searchShop(noFilters, "sun", 1, 5)).rejects.toThrow("Invalid Shop search results");
  for (const logout of [false, true]) {
    const controller = new AbortController();
    let resolve!: (value: unknown) => void;
    service.request.mockClear().mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    const pending = searchShop(noFilters, "moon", 1, 5, controller.signal);
    if (logout) emit("LOGOUT", null); else controller.abort();
    resolve(response("22"));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(service.request).toHaveBeenCalledTimes(1);
  }
});

test("a different product cannot replace a selected SKU and asset origins stay restricted", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { sku_id: "90", name: "Other", type: 0, items: [{ type: 0 }] } });
  await expect(fetchShopProduct("91")).rejects.toThrow("Invalid collectible");
  await expect(fetchShopProduct("../other")).rejects.toThrow("Invalid collectible ID");
  expect(shopImage("data:image/svg+xml,test")).toBeUndefined();
  expect(shopImage("https://cdn.discordapp.com.example.com/preview")).toBeUndefined();
  expect(shopImage("https://media.discordapp.net/assets/effect.png")).toBe("proxy:https://media.discordapp.net/assets/effect.png");
});
