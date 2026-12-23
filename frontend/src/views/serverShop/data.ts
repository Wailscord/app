import type { Guild } from "@/discord/types";
import { api } from "@/stores/actions/messages";
import { getRole } from "@/stores/guild";
import { getMember } from "@/stores/member";
import { getCurrentUserId } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { billingAccess, billingSessionId } from "../billing/data";
import { type RoleCatalog, type StoreAsset } from "../roleSubscriptions/data";
import { monetizationEnabled } from "../../utils/monetizationEnabled";

export type ServerShopSettings = RoleCatalog["settings"] & {
  server_shop_tab_order?: number;
  store_page_guild_products_default_sort?: number;
};

export interface GuildProduct {
  id: string; guild_id: string; application_id: string; name: string; description: string; published: boolean;
  price_tier: number; price?: { currency: string; amount: number } | null; published_at?: string | null;
  role_id?: string | null; image_asset?: StoreAsset | null; attachments_count: number;
  attachments?: { id: string; filename: string; size?: number }[] | null; has_entitlement?: boolean;
}

export type ProductSort = 1 | 2 | 3 | 4;

export function sortedProducts(products: GuildProduct[], sort: ProductSort): GuildProduct[] {
  return products.toSorted((a, b) => {
    if (sort === 2) return a.price_tier - b.price_tier;
    if (sort === 3) return b.price_tier - a.price_tier;
    const left = sort === 4 ? b.published_at ?? "" : a.name.toLowerCase();
    const right = sort === 4 ? a.published_at ?? "" : b.name.toLowerCase();
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

export function serverShopFeatures(guild: Guild): { products: boolean; subscriptions: boolean } {
  if (!monetizationEnabled(guild)) return { products: false, subscriptions: false };
  const { features } = guild;
  const subscriptions = (features.includes("COMMUNITY") || features.includes("GUILD_PRODUCTS")) &&
    (features.includes("ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE") || features.includes("ROLE_SUBSCRIPTIONS_ENABLED") &&
      getMember(guild.id, getCurrentUserId())?.roles.some((id) => getRole(guild.id, id)?.tags?.subscription_listing_id != null) === true);
  return { products: features.includes("PRODUCTS_AVAILABLE_FOR_PURCHASE"), subscriptions };
}

function denied(): never {
  throw new DOMException("Server Shop is unavailable", "NotAllowedError");
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function get(path: string, signal: AbortSignal) {
  return api<unknown>("GET", path, undefined, undefined, undefined, signal);
}

async function authorizeShop(guildId: string, account: string, signal: AbortSignal, productsOnly = false, read = get) {
  signal.throwIfAborted();
  if (!snowflake(guildId)) denied();
  const session = billingSessionId();
  const guild = billingAccess(guildId, account, session);
  const { products, subscriptions } = serverShopFeatures(guild);
  if (!products && (productsOnly || !subscriptions)) denied();

  function check() {
    signal.throwIfAborted();
    if (billingAccess(guildId, account, session) !== guild || serverShopFeatures(guild).subscriptions !== subscriptions) {
      throw new DOMException("Server Shop access changed", "AbortError");
    }
  }

  if (guild.features.includes("CREATOR_MONETIZABLE_RESTRICTED")) {
    const result = await read(`/guilds/${guildId}/creator-monetization/restrictions`, signal).catch(() => null);
    check();
    if (!record(result) || !Array.isArray(result.restrictions) || !result.restrictions.every((restriction) =>
      typeof restriction === "string" && /^[A-Z][A-Z_]*$/.test(restriction) && restriction !== "NEW_PURCHASES_DISABLED")) denied();
  }
  return { products, check };
}

export async function serverShopAllowed(guildId: string, account: string, signal: AbortSignal): Promise<boolean> {
  try {
    const access = await authorizeShop(guildId, account, signal);
    access.check();
    return true;
  } catch (error) {
    if (signal.aborted || error instanceof DOMException && (error.name === "AbortError" || error.name === "NotAllowedError")) return false;
    throw error;
  }
}

function validAsset(value: unknown): value is StoreAsset | null | undefined {
  return value == null || record(value) && snowflake(value.id) &&
    (value.application_id === undefined || snowflake(value.application_id)) &&
    (value.mime_type === undefined || typeof value.mime_type === "string");
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function publishedProduct(value: unknown, guildId: string): value is GuildProduct {
  if (!record(value) || value.guild_id !== guildId || !snowflake(value.id) || !snowflake(value.application_id) ||
    value.published !== true || value.draft || value.deleted || value.soft_deleted || value.deleted_at != null || value.available === false ||
    typeof value.name !== "string" || typeof value.description !== "string" || !count(value.price_tier) || !count(value.attachments_count) ||
    value.role_id != null && !snowflake(value.role_id) || !validAsset(value.image_asset) ||
    value.published_at != null && typeof value.published_at !== "string" ||
    value.has_entitlement !== undefined && typeof value.has_entitlement !== "boolean") return false;
  const { price, attachments } = value;
  if (price != null && (!record(price) || !count(price.amount) || typeof price.currency !== "string" || !/^[a-z]{3}$/i.test(price.currency))) return false;
  if (attachments == null) return true;
  if (!Array.isArray(attachments)) return false;
  const ids = new Set<string>();
  for (const file of attachments) {
    if (!record(file) || !snowflake(file.id) || ids.has(file.id) || typeof file.filename !== "string" ||
      file.size !== undefined && !count(file.size)) return false;
    ids.add(file.id);
  }
  return true;
}

function readSettings(value: unknown, guildId: string): ServerShopSettings {
  if (!record(value) || value.guild_id != null && value.guild_id !== guildId || !validAsset(value.cover_image_asset) ||
    value.description != null && typeof value.description !== "string") throw new Error("Invalid Server Shop settings");
  return {
    description: value.description ?? undefined,
    cover_image_asset: value.cover_image_asset,
    server_shop_tab_order: count(value.server_shop_tab_order) ? value.server_shop_tab_order : undefined,
    store_page_guild_products_default_sort: count(value.store_page_guild_products_default_sort) ? value.store_page_guild_products_default_sort : undefined,
  };
}

function listings(result: unknown, guildId: string) {
  if (!record(result) || !Array.isArray(result.listings)) throw new Error("Invalid Server Shop listings");
  const products: GuildProduct[] = [];
  const ids = new Set<string>();
  for (const listing of result.listings) {
    if (!publishedProduct(listing, guildId) || ids.has(listing.id)) continue;
    ids.add(listing.id);
    products.push(listing);
  }
  return products;
}

export async function loadServerShop(guildId: string, account: string, signal: AbortSignal): Promise<{ settings: ServerShopSettings; products: GuildProduct[] }> {
  const access = await authorizeShop(guildId, account, signal);
  access.check();
  const [settings, result] = await Promise.all([
    get(`/guilds/${guildId}/role-subscriptions/settings`, signal),
    access.products ? get(`/guilds/${guildId}/products/listings`, signal) : null,
  ]);
  access.check();
  return { settings: readSettings(settings, guildId), products: access.products ? listings(result, guildId) : [] };
}

export async function loadShopSummary(guildId: string, account: string, signal: AbortSignal, read = get) {
  const access = await authorizeShop(guildId, account, signal, false, read);
  access.check();
  const settings = readSettings(await read(`/guilds/${guildId}/role-subscriptions/settings`, signal), guildId);
  access.check();
  let count = 0, first = Infinity;
  if (access.products) {
    const result = await read(`/guilds/${guildId}/products/listings`, signal).catch(() => null);
    access.check();
    if (record(result) && Array.isArray(result.listings)) {
      for (const product of listings(result, guildId)) {
        count++;
        if (product.published_at) {
          const time = Date.parse(product.published_at);
          if (time < first) first = time;
        }
      }
    }
  }
  return { settings, count, since: first === Infinity ? undefined : new Date(first).getFullYear() };
}
export type ShopSummary = Awaited<ReturnType<typeof loadShopSummary>>;

export async function loadServerProduct(guildId: string, productId: string, account: string, signal: AbortSignal, read = get): Promise<GuildProduct> {
  if (!snowflake(productId)) denied();
  const access = await authorizeShop(guildId, account, signal, true, read);
  access.check();
  const product = await read(`/guilds/${guildId}/products/listings/${productId}`, signal);
  access.check();
  if (!publishedProduct(product, guildId) || product.id !== productId) denied();
  return product;
}
