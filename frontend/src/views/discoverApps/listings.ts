import type { DirectoryApplication } from "@/discord/appDirectory";
import { api } from "@/stores/actions/messages";
import { isApplicationRestricted } from "@/stores/applications";
import { useLurkingStore } from "@/stores/lurking";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import type { CommerceSKU, Price, StorefrontAsset } from "@/views/gameProfile/commerce/data";

export interface Benefit {
  id: string; name: string; description?: string;
  icon?: { type: 1; store_asset_id: string } | { type: 2; emoji: string };
}
export interface Listing {
  id: string;
  published: boolean;
  sku: CommerceSKU & { deleted?: boolean; show_age_gate?: boolean; available?: boolean };
  summary?: string; description?: string; benefits?: Benefit[];
  header_background?: StorefrontAsset; thumbnail?: StorefrontAsset;
}
export interface LayoutListing extends Pick<Listing, "id" | "published" | "benefits" | "header_background" | "thumbnail"> {
  sku: Pick<CommerceSKU, "application_id" | "id" | "type" | "flags">;
  description?: { default?: string }; summary?: { default?: string };
}
interface Layout { subscriptions: LayoutListing[]; otps: LayoutListing[] }

export function validPrice(price?: Price | null): price is Price {
  return !!price && Number.isSafeInteger(price.amount) && price.amount >= 0 && /^[a-z]{3}$/i.test(price.currency);
}

export function available(sku: Listing["sku"]) {
  return !!(sku.flags & 4) && sku.available !== false && !sku.external_purchase_url;
}

export async function appListings(id: string) {
  if (!snowflake(id)) throw new Error("Invalid app");
  const [layout, published] = await Promise.all([
    api<Layout>("GET", `/applications/${id}/store-layout`),
    api<Listing[]>("GET", "/store/published-listings/skus", undefined, { application_id: [id] }),
  ]);
  const byId = new Map<string, Listing>();
  for (const listing of published) {
    const { sku } = listing;
    if (listing.published !== true || sku.application_id !== id || !snowflake(sku.id) || !snowflake(listing.id) || sku.deleted) continue;
    if (byId.has(sku.id)) throw new Error("Ambiguous store listing");
    byId.set(sku.id, listing);
  }
  function match(item: LayoutListing, subscription: boolean) {
    const listing = byId.get(item.sku.id);
    if (!listing || item.published !== true || item.id !== listing.id || item.sku.application_id !== id) return;
    const { sku } = listing;
    if (item.sku.type !== sku.type || !Number.isSafeInteger(sku.flags) || item.sku.flags !== sku.flags ||
      !sku.name?.trim() || sku.show_age_gate && getCurrentUser()?.nsfw_allowed !== true) return;
    if (subscription ? sku.type !== 5 : !validPrice(sku.price) || (sku.type !== 2 && sku.type !== 3)) return;
    return listing;
  }
  return { layout, byId, match };
}

export function appStoreSession() {
  const owner = useUserStore.getState().authSession;
  const generation = useLurkingStore.getState().generation;
  const nsfw = getCurrentUser()?.nsfw_allowed;
  return function assertCurrent() {
    const gateway = useLurkingStore.getState();
    if (!owner || owner !== useUserStore.getState().authSession || !gateway.connected || generation !== gateway.generation ||
        nsfw !== getCurrentUser()?.nsfw_allowed) throw new DOMException("Reopen the app store.", "AbortError");
  };
}

export function storeTestGeneration(id: string) {
  return isApplicationInTestMode(id) ? useApplicationTestMode.getState().authorizationGeneration : 0;
}

export function appPurchase(listingId: string, sku: CommerceSKU) {
  const current = appStoreSession();
  const generation = storeTestGeneration(sku.application_id);
  function assertCurrent() {
    current();
    if (generation !== storeTestGeneration(sku.application_id)) {
      throw new DOMException("Test mode changed. Reopen checkout to review this purchase.", "AbortError");
    }
  }
  return { listingId, sku, assertCurrent };
}
export type AppPurchase = ReturnType<typeof appPurchase>;

export async function storefrontApp(applicationId: string) {
  if (!snowflake(applicationId)) throw new Error("Invalid app");
  const app = await api<DirectoryApplication>("GET", `/applications/${applicationId}/public`);
  if (app.id !== applicationId || !app.name?.trim() || app.storefront_available !== true || isApplicationRestricted(app, getCurrentUser()?.nsfw_allowed)) {
    throw new Error("This app store is no longer available.");
  }
  return app;
}

export async function fetchAppPurchase(applicationId: string, skuId: string, order: AppPurchase) {
  order.assertCurrent();
  if (order.sku.application_id !== applicationId || order.sku.id !== skuId || !snowflake(skuId)) throw new Error("Invalid app item");
  const [app, listings] = await Promise.all([
    storefrontApp(applicationId), appListings(applicationId),
  ]);
  order.assertCurrent();
  const row = listings.layout.otps.find((item) => item.sku.id === skuId);
  const listing = row && listings.match(row, false);
  if (!listing || listing.id !== order.listingId || !available(listing.sku) || listing.sku.name !== order.sku.name || listing.sku.type !== order.sku.type) {
    throw new Error("This app item is no longer available.");
  }
  return { applicationName: app.name, sku: listing.sku };
}
