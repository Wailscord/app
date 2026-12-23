import { COLLECTIBLES_APPLICATION_ID, canApplyShopProduct, fetchShopSelections, type ShopProduct } from "@/stores/actions/shop";
import { nitroWishlistSku, type WishlistRecommendations } from "@/stores/actions/wishlist";
import { snowflake } from "@/utils/snowflake";
import { isApplicationInTestMode } from "@/stores/testMode";
import { fetchListing, pendingPurchase, storefrontPrice, type Price } from "@/views/gameProfile/commerce/data";
import type { ProfileWishlist, WishlistItem } from "@/views/profile/contentTypes";
import { Line, wishlistProducts, type WishlistProduct } from "@/views/profile/wishlistProducts";

export const giftLimit = 5;
type Fields = Record<string, unknown>;
const record = (value: unknown): value is Fields => value != null && typeof value === "object" && !Array.isArray(value);
export type Recommendations = WishlistRecommendations<Fields>;
export type GiftProduct = WishlistProduct & { applicationId: string };

function socialDeadline(sku: Fields) {
  const tenant = record(sku.tenant_metadata) ? sku.tenant_metadata : undefined;
  const expiry = record(tenant?.social_layer) ? tenant.social_layer.expires_at : undefined;
  return expiry == null ? Infinity : typeof expiry === "string" ? Date.parse(expiry) : NaN;
}

function available(sku: unknown, now: number) {
  if (!record(sku) || sku.deleted || sku.is_owned || sku.external_purchase_url || sku.published === false ||
    sku.flags != null && (typeof sku.flags !== "number" || !Number.isSafeInteger(sku.flags) || !(sku.flags & 4))) return false;
  const tenant = record(sku.tenant_metadata) ? sku.tenant_metadata : undefined;
  if (record(tenant?.collectibles) && tenant.collectibles.premium_type) return false;
  if (!(socialDeadline(sku) > now)) return false;
  const prices = record(sku.prices) ? sku.prices[1] ?? sku.prices[0] : undefined;
  const choices = record(prices) && record(prices.country_prices) ? prices.country_prices.prices : undefined;
  if (choices != null) return Array.isArray(choices) && choices.some(fiat);
  return sku.price == null || fiat(sku.price);
}

function suggestions(data: Recommendations, owner: string, scope: readonly string[], excluded: Set<string>) {
  const wishlist_items: WishlistItem[] = [];
  for (const sku of data.skus) {
    if (!record(sku) || !snowflake(sku.id) || excluded.has(sku.id) || !snowflake(sku.application_id) || !scope.includes(sku.application_id) ||
      data.skus_to_user_and_reason?.[sku.id]?.[owner] !== "RECOMMENDATION" || typeof sku.name !== "string" ||
      (sku.product_line !== Line.game && sku.product_line !== Line.collectible)) continue;
    wishlist_items.push({ sku_id: sku.id, sku_name: sku.name, sku_product_line: sku.product_line, sku });
  }
  const applications = data.applications?.filter((app) => snowflake(app?.id) && typeof app.name === "string" && scope.includes(app.id));
  return { wishlist_items, applications };
}

export function giftProducts(list: ProfileWishlist | undefined, games: ReadonlySet<string>, now: number,
  fill?: { owner: string; scope: readonly string[]; data: Recommendations }) {
  const blocked = new Set<string>();
  const listed = new Set<string>();
  const products: GiftProduct[] = [];
  let next = Infinity, count = 0;
  function collect(source: Pick<ProfileWishlist, "wishlist_items" | "applications">) {
    for (const row of source.wishlist_items) {
      if (row.is_owned || !record(row.sku) || row.sku.id !== row.sku_id || !available(row.sku, now) || row.bundle_items?.some((part) => !record(part)) ||
        row.shop_unpublished_at != null && !(Date.parse(row.shop_unpublished_at) > now)) blocked.add(row.sku_id);
    }
    const wishlist_items = source.wishlist_items.filter((row) => !blocked.has(row.sku_id));
    for (const product of wishlistProducts({ wishlist_items, applications: source.applications }, true)) {
      const { row, sku } = product;
      const id = sku.application_id;
      if (listed.has(row.sku_id) || !snowflake(id) || !product.name.trim() || product.deadline <= now ||
        sku.product_line != null && sku.product_line !== row.sku_product_line || product.items?.some((item) => blocked.has(item.sku_id))) continue;
      if (row.sku_product_line === Line.nitro) {
        if (row.sku_id !== nitroWishlistSku || id !== "521842831262875670") continue;
      } else if (row.sku_product_line === Line.collectible) {
        if (id !== COLLECTIBLES_APPLICATION_ID) continue;
      } else if (!games.has(id)) continue;
      listed.add(row.sku_id);
      const deadline = Math.min(product.deadline, socialDeadline(sku));
      next = Math.min(next, deadline);
      if (source === list) count++;
      if (products.length < giftLimit) products.push({ ...product, applicationId: id, deadline });
      if (source !== list && products.length === giftLimit) break;
    }
  }
  if (list) collect(list);
  if (fill && count < giftLimit && (!list || list.user_id === fill.owner)) {
    if (list) for (const row of list.wishlist_items) listed.add(row.sku_id);
    collect(suggestions(fill.data, fill.owner, fill.scope, listed));
  }
  return { products, count, next };
}

export interface GiftOffer { product?: ShopProduct; deadline: number }
function fiat(price: unknown): price is Price {
  return record(price) && typeof price.amount === "number" && Number.isSafeInteger(price.amount) && price.amount > 0 &&
    typeof price.currency === "string" && /^[a-z]{3}$/i.test(price.currency);
}

export async function giftOffer(item: GiftProduct, signal: AbortSignal): Promise<GiftOffer | undefined> {
  const { applicationId, row: { sku_id: id, sku_product_line: line } } = item;
  if (line === Line.collectible) {
    const selection = (await fetchShopSelections([id], signal)).get(id);
    if (!selection || selection.category.is_orbs_exclusive) return;
    const family = selection.product;
    const product = family.variants ? family.variants.find((variant) => variant.sku_id === id) : family;
    if (!product || product.sku_id !== id || product.premium_type || !canApplyShopProduct(product)) return;
    const price = (product.prices?.[1] ?? product.prices?.[0])?.country_prices?.prices.find(fiat);
    const expiry = selection.category.unpublished_at;
    const deadline = expiry == null ? item.deadline : Math.min(item.deadline, Date.parse(expiry));
    if (price && deadline > Date.now()) return { product, deadline };
  } else if (line === Line.game && !isApplicationInTestMode(applicationId)) {
    const { sku } = await fetchListing(applicationId, id, undefined, { signal });
    if (!sku.tenant_metadata?.social_layer || !record(sku) || sku.product_line != null && sku.product_line !== Line.game || !available(sku, Date.now())) return;
    if (fiat(storefrontPrice(undefined, sku, true))) return { deadline: Math.min(item.deadline, socialDeadline(sku)) };
  }
}

export function canStartGift(item: GiftProduct, offer: GiftOffer) {
  return offer.deadline > Date.now() && !isApplicationInTestMode(item.applicationId) &&
    !pendingPurchase(item.applicationId, item.row.sku_id, offer.product ? "collectibles" : undefined);
}
