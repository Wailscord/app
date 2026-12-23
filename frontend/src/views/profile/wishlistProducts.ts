import type { ApplicationRecord } from "@/discord/games";
import { t } from "@/i18n";
import { Kind, shopImage, type ShopItem } from "@/stores/actions/shop";
import { getApplication } from "@/stores/applications";
import { storeAssetURL } from "@/utils/cdn";
import { billingMoney } from "@/views/billing/data";
import type { ProfileWishlist, WishlistItem } from "./contentTypes";

export const Line = { nitro: 1, collectible: 7, game: 14 } as const;
const day = 86_400_000;
export const countdownWindow = 30 * day;

type Fields = Record<string, unknown>;
const fields = (value: unknown): value is Fields => value != null && typeof value === "object" && !Array.isArray(value);
const record = (value: unknown) => fields(value) ? value : undefined;
const text = (value: unknown) => typeof value === "string" && value !== "" ? value : undefined;
const id = (value: unknown) => typeof value === "string" && /^\d{1,20}$/.test(value) ? value : undefined;
const media = (value: unknown) => shopImage(text(value));
const tenant = (sku?: Fields) => record(record(sku?.tenant_metadata)?.collectibles);

export interface Collectible extends ShopItem {
  name?: string;
  still?: string;
  animated?: string;
}

function collectible(item: Fields, skuId: string, name?: string): Collectible | undefined {
  const type = item.type;
  if (type !== Kind.decoration && type !== Kind.effect && type !== Kind.nameplate && type !== Kind.frame) return;
  const assets = record(item.assets);
  const result: Collectible = {
    type, sku_id: skuId, name: name ?? text(item.title) ?? text(item.label),
    still: media(assets?.static_image_path), animated: media(assets?.animated_image_path),
  };
  if (typeof item.asset === "string" && /^[a-zA-Z0-9_]+$/.test(item.asset)) result.asset = item.asset;
  if (type === Kind.effect) {
    result.still = media(item.thumbnailPreviewSrc) ?? media(item.reducedMotionSrc) ?? media(item.staticFrameSrc);
    if (Array.isArray(item.effects)) {
      result.effects = [];
      for (const effect of item.effects) {
        const src = media(effect?.src);
        if (src) result.effects.push({ src, zIndex: typeof effect.zIndex === "number" ? effect.zIndex : undefined });
      }
    }
  }
  if (type === Kind.frame && Array.isArray(item.layers)) {
    result.layers = item.layers.filter((layer) => layer && typeof layer.id === "string" && /^[\w-]+$/.test(layer.id) && !layer.responsive);
  }
  return result;
}

function collectibles(row: WishlistItem, sku: Fields) {
  const items: Collectible[] = [];
  if (Array.isArray(sku.bundled_skus)) for (const part of sku.bundled_skus) {
    const item = record(tenant(part)?.item);
    const skuId = id(part?.id);
    const entry = item && skuId && collectible(item, skuId, text(part.name));
    if (entry) items.push(entry);
  }
  if (items.length) return items;
  if (row.bundle_items) {
    for (const item of row.bundle_items) {
      const skuId = id(item.sku_id);
      const entry = skuId && collectible(item, skuId);
      if (entry) items.push(entry);
    }
  } else {
    const item = record(tenant(sku)?.item) ?? row.collectibles_item;
    const entry = item && collectible(item, row.sku_id);
    if (entry) items.push(entry);
  }
  return items;
}

export interface WishlistProduct {
  row: WishlistItem;
  sku: Fields;
  name: string;
  summary?: string;
  application?: ApplicationRecord;
  items?: Collectible[];
  foreground?: string;
  animated?: string;
  background?: string;
  deadline: number;
  owned: boolean;
  unavailable: boolean;
}

export function wishlistProducts(wishlist: Pick<ProfileWishlist, "wishlist_items" | "applications">, preview: boolean, owner = false) {
  const products: WishlistProduct[] = [];
  for (const row of wishlist.wishlist_items) {
    const { sku_product_line: line } = row;
    if (!owner && (!row.sku || (preview && row.is_owned) || (line !== Line.collectible && line !== Line.game && line !== Line.nitro))) continue;
    const sku = row.sku ?? {};
    const appId = id(sku.application_id);
    const app = appId && (wishlist.applications?.find((app) => app.id === appId) ?? getApplication(appId));
    const social = record(record(sku.tenant_metadata)?.social_layer);
    const assets = record(sku.preview_asset_paths);
    const deadline = Date.parse(row.shop_unpublished_at ?? text(social?.expires_at) ?? "");
    products.push({
      row, sku, name: text(sku.name) ?? row.sku_name, summary: text(sku.description) ?? text(sku.summary),
      application: app || undefined, items: line === Line.collectible ? collectibles(row, sku) : undefined,
      foreground: line === Line.game ? storeAssetURL(appId, social?.card_image_asset_id ?? sku.thumbnail_asset_id, 512) : media(assets?.fg_static),
      background: line === Line.game ? storeAssetURL(appId, social?.card_background_image_asset_id, 1024) : undefined,
      animated: media(assets?.fg_animated), deadline: Number.isFinite(deadline) ? deadline : Infinity,
      owned: line !== Line.nitro && row.is_owned === true,
      unavailable: !row.sku || sku.deleted === true || (typeof sku.flags === "number" && !(sku.flags & 4) && !sku.external_purchase_url),
    });
  }
  return products;
}

export function gameProductMedia({ sku, row }: WishlistProduct) {
  if (row.sku_product_line !== Line.game) return;
  const gallery = record(record(sku.tenant_metadata)?.social_layer)?.carousel_items;
  if (!Array.isArray(gallery)) return;
  const appId = id(sku.application_id);
  const slides = [];
  for (const slide of gallery) {
    if (!fields(slide)) continue;
    const image = storeAssetURL(appId, slide.asset_id ?? slide.thumbnail_asset_id, 1024);
    if (image) slides.push({ image, label: text(slide.label) ?? text(slide.title), description: text(slide.description) });
  }
  return slides;
}

export function productPrice({ sku, row }: WishlistProduct, pricing: unknown) {
  const data = record(pricing);
  const priceId = text(record(record(data?.sku_price_map)?.[row.sku_id])?.pricing_result_id);
  const assigned = priceId ? record(record(data?.pricing_result_id_map)?.[priceId]) : undefined;
  const prices = priceId ? record(assigned?.["0"])?.user_price : record(record(record(sku.prices)?.["0"])?.country_prices)?.prices;
  const values = Array.isArray(prices) ? prices : priceId ? [] : [sku.price];
  const labels: string[] = [];
  for (const value of values) {
    if (!value || !Number.isSafeInteger(value.amount) || value.amount < 0 || typeof value.currency !== "string") continue;
    if (value.currency === "discord_orb") labels.push(t("nLXlh+", { orbAmount: value.amount }));
    else if (/^[a-z]{3}$/i.test(value.currency)) labels.push(value.amount === 0 ? t("QQsaCc") : billingMoney(value.amount, value.currency));
  }
  return labels;
}

function calendarDate(timestamp: number) {
  const date = new Date(timestamp);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}
export function countdown(deadline: number, now: number, compact: boolean) {
  const remaining = deadline - now;
  if (remaining <= 0 || remaining > countdownWindow) return;
  const days = (calendarDate(deadline) - calendarDate(now)) / day;
  if (days > 1) return t(compact ? "DkxLY0" : "Io7ozn", { days });
  return compact ? t("WJieZ2", { hours: Math.max(1, Math.floor(remaining / 3_600_000)) }) : t("Bc13HF");
}
