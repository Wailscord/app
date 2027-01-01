import type { CurrentUser } from "@/discord/types";
import { getLocale } from "@/i18n";
import { proxied } from "@/platform/native";
import { snowflake } from "@/utils/snowflake";
import { api } from "./messages";
import { fetchUserProfile } from "./misc";
import type { PrivatePanelSession } from "./privatePanelSession";
import { confirmSelection, profileSelection } from "./profileSelection";
import { emit, on } from "../dispatcher";
import { beginAccountUpdate, getCurrentUser, getCurrentUserId } from "../user";
import { billingAccess, billingSessionId } from "@/views/billing/data";

export const Kind = { decoration: 0, effect: 1, nameplate: 2, frame: 3, bundle: 1000, variants: 2000, external: 3000 } as const;
export type ShopTab = "home" | "catalog" | "orbs";
export const COLLECTIBLES_APPLICATION_ID = "1096190356233670716";

export interface ShopItem {
  type: number;
  sku_id: string;
  asset?: string;
  thumbnailPreviewSrc?: string;
  reducedMotionSrc?: string;
  staticFrameSrc?: string;
  accessibilityLabel?: string;
  animationType?: number;
  effects?: {
    src: string; zIndex?: number; position?: { x?: number; y?: number };
    start?: number; duration?: number; loop?: boolean; loopDelay?: number;
    randomizedSources?: { src: string }[];
  }[];
  label?: string;
  palette?: string;
  title?: string;
  inner_width?: number;
  overflow_horizontal?: number;
  overflow_top?: number;
  overflow_bottom?: number;
  layers?: { id: string; type: string; anchor: string; order: string; responsive?: boolean }[];
}

export interface Price { amount: number; currency: string }
interface Preview { fg_static?: string; fg_animated?: string; bg_static?: string }
interface Listing {
  sku_id: string;
  name: string;
  summary?: string;
  type: number;
  prices?: Record<string, { country_prices: { prices: Price[] } }>;
}

export interface ShopProduct extends Listing {
  category_sku_id?: string;
  items?: ShopItem[];
  premium_type?: number | null;
  badge_override?: string | null;
  hide_badge?: boolean;
  is_first_party?: boolean;
  variants?: ShopProduct[];
  variant_label?: string;
  variant_value?: string;
  bundled_products?: Listing[];
  preview_assets?: Preview;
}

export interface ShopCategory {
  sku_id: string;
  name: string;
  summary?: string;
  unpublished_at?: string | null;
  hero_banner_url?: string;
  hero_logo_url?: string;
  catalog_banner_url?: string;
  pdp_bg_url?: string;
  is_orbs_exclusive?: boolean;
  products: ShopProduct[];
}

interface StoreSku {
  id: string;
  application_id?: string;
  name: string;
  summary?: string;
  prices?: ShopProduct["prices"];
  preview_asset_paths?: Preview;
  selected_options?: { option_value: string }[];
  tenant_metadata?: { collectibles?: { type: number; item?: ShopItem; premium_type?: number; option_selector_display_value?: string } };
  bundled_skus?: StoreSku[];
}

interface StoreProduct {
  application_id?: string;
  name: string;
  summary?: string;
  skus: StoreSku[];
  tenant_metadata?: { collectibles?: { primary_collection_id?: string; badge_override?: string | null; hide_badge?: boolean } };
}

interface Collection {
  id: string;
  application_id: string;
  name: string;
  description?: string;
  is_orbs_exclusive?: boolean;
  unpublished_at?: string;
  unpublish_settings?: { will_unpublish_at?: string };
  tenant_metadata?: { collectibles?: {
    hero_banner_url?: string; hero_logo_url?: string; catalog_banner_url?: string; featured_block_url?: string; pdp_bg_url?: string;
  } };
  products?: StoreProduct[];
}

export interface ShopBlock {
  type: number;
  category_sku_id?: string;
  name?: string;
  title?: string;
  summary?: string;
  hero_banner_url?: string;
  sorted_sku_ids?: { popular?: string[]; recommended?: string[] };
  ranked_sku_ids?: string[];
  show_button?: boolean;
  button_text?: string | null;
  title_color?: string | null;
  desktop_background_image?: string | null;
  subblocks?: ShopTile[];
  body?: string;
  banner_url?: string;
  banner_animated_url?: string;
  text_color?: string;
  end_time?: string;
  help_center_url?: string;
  wide_banner_url?: string;
  logo_url?: string;
  cta_text?: string;
  cta_route?: string;
  disable_cta?: boolean;
  banner_text_color?: string;
  banner_body_text_color?: string;
  is_dismissible?: boolean;
  dismissible_content_version?: number;
  application_id?: string;
  header_text?: string;
  subheader_text?: string | null;
  gradient_colors?: string[];
  gradient_angle?: number;
  sku_ids?: string[];
  cta_type?: "storefront" | "nitro" | "none";
  terms_url?: string | null;
  background_image_url?: string;
}

export interface ShopTile {
  category_sku_id?: string;
  name?: string;
  body_text?: string;
  banner_text_color?: string;
  asset_url?: string;
}

const skuId = /^\d{1,20}$/;
const shopQuery = { variants_return_style: ["2"], include_bundles: ["true"] };

function fromSku(sku: StoreSku): ShopProduct[] {
  const data = sku.tenant_metadata?.collectibles;
  if (!data || !snowflake(sku.id) || sku.application_id != null && sku.application_id !== COLLECTIBLES_APPLICATION_ID) return [];
  const bundled = sku.bundled_skus?.flatMap(fromSku);
  if (bundled && bundled.length !== sku.bundled_skus?.length) return [];
  return [{
    sku_id: sku.id, type: data.type, name: sku.name, summary: sku.summary, premium_type: data.premium_type,
    prices: sku.prices, preview_assets: sku.preview_asset_paths, variant_label: sku.selected_options?.[0]?.option_value, variant_value: data.option_selector_display_value,
    bundled_products: bundled,
    items: data.item ? [{ ...data.item, sku_id: sku.id }] : bundled?.flatMap((p) => p.items ?? []),
  }];
}

function fromCollection(collection: Collection): ShopCategory {
  const art = collection.tenant_metadata?.collectibles;
  const products: ShopProduct[] = [];
  for (const product of collection.products ?? []) {
    if (product.application_id != null && product.application_id !== COLLECTIBLES_APPLICATION_ID) continue;
    const skus = product.skus.flatMap(fromSku);
    if (!skus.length) continue;
    const badge = product.tenant_metadata?.collectibles;
    products.push({
      ...skus[0], name: product.name, summary: product.summary, badge_override: badge?.badge_override, hide_badge: badge?.hide_badge,
      ...(skus.length > 1 && { type: Kind.variants, variants: skus }),
    });
  }
  return {
    sku_id: collection.id, name: collection.name, summary: collection.description,
    hero_banner_url: art?.hero_banner_url, hero_logo_url: art?.hero_logo_url, catalog_banner_url: art?.catalog_banner_url, pdp_bg_url: art?.pdp_bg_url,
    is_orbs_exclusive: collection.is_orbs_exclusive, unpublished_at: collection.unpublish_settings?.will_unpublish_at, products,
  };
}

function validProduct(product: ShopProduct): boolean {
  if (typeof product?.sku_id !== "string" || !skuId.test(product.sku_id) || typeof product.name !== "string") return false;
  if (product.type === Kind.variants) return !!product.variants?.length && product.variants.every(validProduct);
  return product.type === Kind.external || !!product.items?.length;
}

function storefrontQuery() {
  return {
    locale: [getLocale()], include_google_sku_ids: ["false"], include_unpublished_products: ["false"],
    include_unpublished_collections: ["false"], ignore_cache: ["false"],
  };
}

function available(collection: Collection) {
  if (collection?.application_id !== COLLECTIBLES_APPLICATION_ID || !snowflake(collection.id) || typeof collection.name !== "string") return false;
  const until = collection.unpublish_settings?.will_unpublish_at;
  return (collection.unpublished_at == null || Date.parse(collection.unpublished_at) > Date.now()) &&
    (until == null || Date.parse(until) > Date.now());
}

async function shopCollections(ids: string[], signal?: AbortSignal) {
  const { collections } = await api<{ collections: Collection[] }>("GET", "/storefront/collections", undefined, {
    ...storefrontQuery(), collection_ids: ids, with_bundled_skus: ["true"], include_pricing: ["true"],
  }, undefined, signal);
  signal?.throwIfAborted();
  const categories = new Map<string, ShopCategory>();
  for (const row of collections) {
    if (!available(row) || !ids.includes(row.id) || categories.has(row.id)) continue;
    const category = fromCollection(row);
    category.products = category.products.filter(validProduct);
    categories.set(row.id, category);
  }
  return categories;
}

export async function fetchShopCollection(id: string) {
  if (!snowflake(id)) throw new Error("Invalid collection ID");
  return (await shopCollections([id])).get(id);
}

export async function fetchRelatedCollections(id: string) {
  if (!snowflake(id)) throw new Error("Invalid collection ID");
  const { collections } = await api<{ collections: Collection[] }>("GET", "/storefront/collections/applications", undefined, {
    ...storefrontQuery(), application_id: [COLLECTIBLES_APPLICATION_ID], anchor_collection_id: [id], limit: ["12"],
    use_shop_ordering: ["true"], include_products: ["false"], include_pricing: ["false"],
  });
  const seen = new Set([id, "1440063059895779408"]);
  const drops = [];
  for (const collection of collections) {
    if (!available(collection) || seen.has(collection.id) || collection.is_orbs_exclusive) continue;
    const src = shopImage(collection.tenant_metadata?.collectibles?.featured_block_url);
    if (!src) continue;
    seen.add(collection.id);
    drops.push({ id: collection.id, name: collection.name, src });
    if (drops.length === 8) break;
  }
  return drops;
}

function shopCategories(data: { categories: ShopCategory[]; collections?: Collection[] }) {
  const categories = data.collections?.length ? data.collections.map(fromCollection) : data.categories;
  if (!Array.isArray(categories)) throw new Error("Invalid shop response");
  for (const category of categories) {
    if (!skuId.test(category.sku_id) || typeof category.name !== "string") throw new Error("Invalid collection");
    category.products = category.products.filter(validProduct);
  }
  return categories;
}

export async function fetchWearCategories(session: PrivatePanelSession) {
  const data = await session.request<{ categories: ShopCategory[]; collections?: Collection[] }>(
    "GET", "/collectibles-categories/v2", undefined, shopQuery,
  );
  return shopCategories(data);
}

export const shopCatalogPageSize = 5;

export async function fetchShop(tab: ShopTab, page = 1) {
  if (tab === "catalog") {
    const { collections, total } = await api<{ collections: Collection[]; total: number }>("GET", "/storefront/collections/applications", undefined, {
      ...storefrontQuery(), application_id: [COLLECTIBLES_APPLICATION_ID], use_shop_ordering: ["true"],
      offset: [String((page - 1) * shopCatalogPageSize)], limit: [String(shopCatalogPageSize)],
      include_pricing: ["true"], with_bundled_skus: ["true"],
    });
    if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invalid collection count");
    const categories = collections.filter(available).map(fromCollection);
    for (const category of categories) category.products = category.products.filter(validProduct);
    return { categories: categories.filter((category) => category.products.length), blocks: [], total };
  }
  const data = await api<{ categories: ShopCategory[]; collections?: Collection[]; shop_blocks?: ShopBlock[] }>(
    "GET", "/collectibles-shop", undefined, { ...shopQuery, tab: [tab], include_dynamic_blocks: ["true"] },
  );
  const categories = shopCategories(data);
  return { categories: tab === "orbs" ? orbsCategories(categories) : categories, blocks: data.shop_blocks ?? [], total: categories.length };
}

export type ShopSort = "recency" | "price-asc" | "price-desc" | "popularity" | "relevance";
export interface ShopFilters {
  items: string[];
  colors: string[];
  themes: string[];
  orbs: boolean;
  collabs: boolean;
  sort?: ShopSort;
}

export function shopSort(filters: ShopFilters, query: string): ShopSort {
  const relevance = query || filters.colors.length || filters.themes.length;
  if (filters.sort && (filters.sort !== "relevance" || relevance)) return filters.sort;
  return relevance ? "relevance" : filters.items.length ? "popularity" : "recency";
}

export interface ShopHit { collectionId: string; product: ShopProduct }

interface SearchResponse {
  skus: string[];
  pagination: { offset: number; limit: number; total: number; has_more: boolean };
}

function searchHits(ids: string[], products: StoreProduct[]) {
  const wanted = new Set(ids);
  const hits = new Map<string, ShopHit>();
  for (const family of products) {
    const collectionId = family.tenant_metadata?.collectibles?.primary_collection_id;
    if (!snowflake(collectionId) || family.application_id !== COLLECTIBLES_APPLICATION_ID) continue;
    for (const sku of family.skus) {
      if (!wanted.has(sku.id) || hits.has(sku.id)) continue;
      const [product] = fromSku(sku);
      if (!product || !validProduct(product)) continue;
      if (family.skus.length === 1) product.name = family.name;
      product.summary = family.summary;
      hits.set(sku.id, { collectionId, product });
    }
  }
  return ids.flatMap((id) => hits.get(id) ?? []);
}

async function shopHits(ids: string[], signal?: AbortSignal) {
  const { products } = await api<{ products: StoreProduct[] }>("GET", "/storefront/products/skus", undefined, {
    sku_ids: ids, locale: [getLocale()], with_bundled_skus: ["true"], include_google_sku_ids: ["false"], ignore_cache: ["false"],
  }, undefined, signal);
  signal?.throwIfAborted();
  return searchHits(ids, products);
}

export interface ShopSelection { category: ShopCategory; product: ShopProduct; variantId?: string }

export function shopSelection(category: ShopCategory, variantId: string): ShopSelection | undefined {
  const product = category.products.find((row) => row.variants ? row.variants.some((v) => v.sku_id === variantId) : row.sku_id === variantId);
  if (product && product.type !== Kind.external) return { category, product, variantId };
}

export async function fetchShopSelections(ids: string[], signal: AbortSignal, visible?: (id: string) => boolean) {
  const results = new Map<string, ShopSelection>();
  if (!ids.length || ids.length > 50 || !ids.every(snowflake)) return results;
  const session = billingSessionId(), locale = getLocale();
  const current = () => !signal.aborted && session === billingSessionId() && locale === getLocale();
  signal.throwIfAborted();
  const hits = await shopHits(ids, signal);
  if (!current()) return results;
  const categories = new Set<string>();
  for (const hit of hits) if (!visible || visible(hit.product.sku_id)) categories.add(hit.collectionId);
  if (!categories.size) return results;
  const rows = await shopCollections([...categories], signal);
  if (!current()) return results;
  for (const { product, collectionId } of hits) {
    const category = rows.get(collectionId);
    if (!category || visible && !visible(product.sku_id)) continue;
    const selection = shopSelection(category, product.sku_id);
    if (selection) results.set(product.sku_id, selection);
  }
  return results;
}

export type FeedSort = "recommended" | "popular" | "recent" | "price_low_to_high" | "random";

export function feedQuery(sort: FeedSort, orbs: boolean): Record<string, string[]> | undefined {
  if (sort === "random") return { randomize: ["true"] };
  if (sort === "popular") return orbs ? { randomize_daily: ["true"] } : undefined;
  if (sort === "recent") return { sort_type: ["recency"], sort_direction: ["desc"] };
  if (sort === "price_low_to_high") return { sort_type: ["price"], sort_direction: ["asc"] };
}

export async function fetchFeed(order: Record<string, string[]>, orbs: boolean, limit: number, signal: AbortSignal) {
  const { skus } = await api<SearchResponse>("GET", "/shop/search", undefined, {
    ...(orbs && { orbs_eligible: ["true"] }), offset: ["0"], limit: [String(limit)], ...order, published_collections_only: ["true"],
  }, undefined, signal);
  if (!Array.isArray(skus)) throw new Error("Invalid Shop feed");
  return fetchShelf(skus, signal);
}

export async function fetchShelf(ids: string[], signal: AbortSignal): Promise<ShopSelection[]> {
  const unique = Array.from(new Set(ids.filter(snowflake)));
  const chunks = Array.from({ length: Math.ceil(unique.length / 50) }, (_, index) => unique.slice(index * 50, (index + 1) * 50));
  const loaded = await Promise.all(chunks.map((chunk) => fetchShopSelections(chunk, signal).catch(() => new Map<string, ShopSelection>())));
  signal.throwIfAborted();
  const shown = new Map<string, ShopSelection>();
  for (const id of unique) {
    const selection = loaded.find((entry) => entry.has(id))?.get(id);
    if (selection && !shown.has(selection.product.sku_id)) shown.set(selection.product.sku_id, selection);
  }
  return Array.from(shown.values());
}

export async function searchShop(filters: ShopFilters, text: string, page: number, limit: number, signal?: AbortSignal) {
  const search = text.trim().slice(0, 256);
  const sort = shopSort(filters, search);
  const offset = (page - 1) * limit;
  const query: Record<string, string[]> = {
    offset: [String(offset)], limit: [String(limit)], published_collections_only: ["true"],
    sort_type: [sort.startsWith("price-") ? "price" : sort], sort_direction: [sort === "price-asc" ? "asc" : "desc"],
  };
  if (search) query.search = [search];
  if (filters.items.length) query.item_types = filters.items;
  if (filters.colors.length) query.colors = filters.colors;
  if (filters.themes.length) query.themes = filters.themes;
  if (filters.orbs) query.orbs_eligible = ["true"];
  if (filters.collabs) query.is_first_party = ["false"];
  const session = billingSessionId();
  const { skus, pagination } = await api<SearchResponse>("GET", "/shop/search", undefined, query, undefined, signal);
  if (!Array.isArray(skus) || skus.length > limit || !skus.every(snowflake) || pagination?.offset !== offset ||
    pagination.limit !== limit || !Number.isSafeInteger(pagination.total) || pagination.total < 0) throw new Error("Invalid Shop search results");
  if (!skus.length) return { hits: [], total: pagination.total };
  signal?.throwIfAborted();
  if (session !== billingSessionId()) throw new DOMException("The Discord session changed", "AbortError");
  return { hits: await shopHits([...new Set(skus)], signal), total: pagination.total };
}

async function readProduct(id: string, bundles: boolean, signal?: AbortSignal) {
  if (!snowflake(id)) throw new Error("Invalid collectible ID");
  const product = await api<ShopProduct>("GET", `/collectibles-products/${id}`, undefined, {
    locale: [getLocale()], ...(bundles && { include_bundles: ["true"] }),
  }, undefined, signal);
  if (!validProduct(product) || product.sku_id !== id) throw new Error("Invalid collectible");
  return product;
}

export function fetchShopProduct(id: string) {
  return readProduct(id, true);
}

export async function fetchProfileItem(id: string, signal: AbortSignal) {
  const product = await readProduct(id, false, signal);
  const item = product.items?.[0];
  if (!item || item.sku_id !== id || product.type !== item.type || (item.type !== Kind.effect && item.type !== Kind.frame)) {
    throw new Error("Invalid profile collectible");
  }
  return item;
}

export async function fetchOwnedCollectibles() {
  const rows = await api<{ sku_id: string; expires_at?: string | null }[]>("GET", "/users/@me/collectibles-purchases", undefined, {
    variants_return_style: ["2"],
  });
  if (!Array.isArray(rows) || rows.some((row) => !row || typeof row.sku_id !== "string" || !skuId.test(row.sku_id) || row.expires_at != null && (typeof row.expires_at !== "string" || !Number.isFinite(Date.parse(row.expires_at))))) {
    throw new Error("Discord returned incomplete collection ownership.");
  }
  const now = Date.now();
  const owned = new Set<string>();
  for (const row of rows) {
    if (row.expires_at == null || Date.parse(row.expires_at) > now) owned.add(row.sku_id);
  }
  return owned;
}

export function canApplyShopProduct(product: ShopProduct): boolean {
  if (!product.items?.length || ![Kind.decoration, Kind.effect, Kind.nameplate, Kind.frame, Kind.bundle].some((kind) => kind === product.type)) return false;
  const types = new Set<number>();
  for (const item of product.items) {
    if (!Number.isInteger(item.type) || item.type < 0 || item.type > 3 || !skuId.test(item.sku_id) || types.has(item.type)) return false;
    types.add(item.type);
  }
  return true;
}

const profileUpdates = new Map<string, { skuId: string; task: Promise<void> }>();
on(["READY", "LOGOUT"], () => profileUpdates.clear());

export function applyShopProduct(productId: string): Promise<void> {
  const account = getCurrentUserId();
  if (!account) return Promise.reject(new Error("Sign in to apply this item."));
  const session = billingSessionId();
  const guard = () => billingAccess(null, account, session);
  guard();
  const key = `${account}:${session}`;
  const existing = profileUpdates.get(key);
  if (existing) return existing.skuId === productId ? existing.task : Promise.reject(new Error("Another profile change is still being saved."));
  const task = apply(account).finally(() => { if (profileUpdates.get(key)?.task === task) profileUpdates.delete(key); });
  profileUpdates.set(key, { skuId: productId, task });
  return task;

  async function apply(account: string): Promise<void> {
    const [product, owned, profile] = await Promise.all([fetchShopProduct(productId), fetchOwnedCollectibles(), fetchUserProfile(account)]);
    guard();
    if (!owned.has(productId)) throw new Error("You no longer own this item.");
    if (!canApplyShopProduct(product)) throw new Error("Choose this bundle's individual items in your profile settings.");
    const items = product.items ?? [];
    const identity: Record<string, string> = {};
    const decoration = items.find((item) => item.type === Kind.decoration);
    const nameplate = items.find((item) => item.type === Kind.nameplate);
    if (decoration) identity.avatar_decoration_sku_id = decoration.sku_id;
    if (nameplate) identity.nameplate_sku_id = nameplate.sku_id;
    const profileItems = items.filter((item) => item.type === Kind.effect || item.type === Kind.frame);
    let updated = false;
    try {
      if (profileItems.length) {
        const selected = profileSelection(profile.user_profile, {
          effectSkuId: profileItems.find((item) => item.type === Kind.effect)?.sku_id,
          frameSkuId: profileItems.find((item) => item.type === Kind.frame)?.sku_id,
        });
        guard();
        const result = await api<{ collectibles?: unknown }>("PATCH", "/users/@me/profile", { collectibles_sku_ids: selected.map((item) => item.sku_id) });
        guard();
        confirmSelection(selected, result?.collectibles);
        updated = true;
        emit("USER_PROFILE_UPDATE", { user: { id: account } });
      }
      if (Object.keys(identity).length) {
        guard();
        const filter = beginAccountUpdate();
        const user = await api<CurrentUser>("PATCH", "/users/@me", identity);
        guard();
        if (user?.id !== account || decoration && user.avatar_decoration_data?.sku_id !== decoration.sku_id || nameplate && user.collectibles?.nameplate?.sku_id !== nameplate.sku_id) throw new Error("Discord has not confirmed the collectible selection.");
        updated = true;
        emit("USER_UPDATE", filter(user));
      }
    } catch (error) {
      if (updated) throw new Error("Only part of this selection was saved. Your profile was refreshed. Try applying the remaining item again.", { cause: error });
      throw error;
    } finally {
      if (updated) { guard(); emit("USER_PROFILE_UPDATE", { user: { id: account } }); }
    }
  }
}

export async function claimShopProduct(productId: string): Promise<void> {
  const account = getCurrentUserId();
  if (!account || getCurrentUser()?.premium_type !== 2) throw new Error("This collectible requires Nitro.");
  const session = billingSessionId();
  billingAccess(null, account, session);
  const product = await fetchShopProduct(productId);
  billingAccess(null, account, session);
  if (product.premium_type !== 2) throw new Error("This item is not a Nitro collectible.");
  await api<unknown>("PUT", "/users/@me/claim-premium-collectibles-product", { sku_id: productId });
  billingAccess(null, account, session);
  const owned = await fetchOwnedCollectibles();
  billingAccess(null, account, session);
  if (!owned.has(productId)) throw new Error("Discord has not confirmed this collectible claim.");
}
export function shopImage(src: string | undefined) {
  if (!src || !/^(?:https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/|(?:https:\/\/discord\.com)?\/assets\/)/i.test(src)) return;
  return proxied(src);
}

export function itemImage(item: ShopItem, animate: boolean, layerId?: string) {
  if (!skuId.test(item.sku_id)) return;
  const layer = layerId == null ? "" : `${encodeURIComponent(layerId)}/`;
  return proxied(`https://cdn.discordapp.com/media/v1/collectibles-shop/${item.sku_id}/${layer}${animate ? "animated" : "static"}`);
}

function acceptsOrbs(product: ShopProduct) {
  return product.prices?.[0]?.country_prices?.prices.some((p) => p.currency === "discord_orb");
}

function orbsCategories(categories: ShopCategory[]) {
  return categories.flatMap((category) => {
    const products = [];
    for (const product of category.products) {
      if (product.variants) {
        const variants = product.variants.filter(acceptsOrbs);
        if (variants.length) products.push({ ...product, variants });
      } else if (acceptsOrbs(product)) products.push(product);
    }
    return products.length ? [{ ...category, products }] : [];
  });
}
