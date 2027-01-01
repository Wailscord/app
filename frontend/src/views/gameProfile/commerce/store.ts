import { useEffect } from "react";
import { getLocale, useLocale } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { loadMyWishlist, requestRecommendations } from "@/stores/actions/wishlist";
import { fetchProfileWishlist, getProfileContent } from "@/views/profile/profileContent";
import { defineStore, touch, type Versioned } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getCurrentUserId, useCurrentUser, useUserStore } from "@/stores/user";
import { useOrbStore } from "@/stores/orbs";
import { gameOrbOffer, orbGate } from "./offers";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import type { GameRecord } from "@/discord/games";
import { clearGameEligibility, invalidateGameEligibility } from "./eligibility";
import { commerceAccount, fetchEntitlements, fetchListing, guardCheckout, readConfig, readStorefront, readStorefrontPricing, type StorefrontPricing, storefrontApplication,
  isEntitlement, readSKU, type CommerceConfig, type Storefront, type StoreListing, type Entitlement, type CommerceSKU, type CommerceScope } from "./data";

interface Resource<T> { state: "loading" | "success" | "error"; value?: T; error?: string; fetchedAt?: number }
interface Catalog extends Resource<Storefront> { prices?: Map<string, Resource<StorefrontPricing>> }
export interface StorefrontEntry { id: string; title: string; published_at: string | null }
interface CommerceState extends Versioned {
  config?: Resource<CommerceConfig>; storefronts: Map<string, Catalog>;
  storefrontEntries: Map<string, Resource<StorefrontEntry[]>>; previewIds: Map<string, string>; previews: Map<string, Catalog>;
  recommendations: Map<string, { skus: CommerceSKU[]; fetchedAt: number }>;
  listings: Map<string, StoreListing>; entitlements: Map<string, Entitlement[]>; generation: number; locale: string;
}
export const useCommerceStore = defineStore<CommerceState>(() => ({ v: 0, storefronts: new Map(), storefrontEntries: new Map(), previewIds: new Map(), previews: new Map(), recommendations: new Map(), listings: new Map(), entitlements: new Map(), generation: 0, locale: getLocale() }));
const inFlight = new Map<string, Promise<void>>();
function errorMessage(error: unknown): string { return error instanceof Error ? error.message : "Unable to load the shop."; }
function publish(): void { touch(useCommerceStore); }
function resourceKey(scope = commerceAccount()): string { return `${scope.account}:${scope.session}:${getLocale()}`; }
function loadOnce(key: string, operation: () => Promise<void>): Promise<void> {
  const running = inFlight.get(key);
  if (running) return running;
  const task = operation().finally(() => { if (inFlight.get(key) === task) inFlight.delete(key); });
  inFlight.set(key, task);
  return task;
}
export function loadCommerceConfig(force = false): Promise<void> {
  const scope = commerceAccount(), locale = getLocale();
  return loadOnce(`${resourceKey()}:config`, async () => {
    const state = useCommerceStore.getState();
    if (state.locale !== getLocale()) {
      state.locale = getLocale(); state.config = undefined; state.storefronts.clear(); state.storefrontEntries.clear(); state.previewIds.clear(); state.previews.clear(); state.recommendations.clear(); state.listings.clear(); state.entitlements.clear(); state.generation++;
      clearGameEligibility();
    }
    if (!force && state.config?.fetchedAt != null && Date.now() - state.config.fetchedAt < (state.config.state === "success" ? 3600_000 : 30_000)) return;
    state.config = { state: "loading" }; publish();
    try {
      const config = readConfig(await api<unknown>("GET", "/partner-sdk/storefront-config"));
      guardCheckout(scope);
      if (locale !== getLocale()) return;
      useCommerceStore.getState().config = { state: "success", value: config, fetchedAt: Date.now() }; publish();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      try { guardCheckout(scope); } catch { return; }
      if (locale !== getLocale()) return;
      useCommerceStore.getState().config = { state: "error", error: errorMessage(error), fetchedAt: Date.now() }; publish();
    }
  });
}
function catalogScope(applicationId: string) {
  const account = commerceAccount(), state = useCommerceStore.getState();
  const generation = state.generation, locale = getLocale(), testMode = isApplicationInTestMode(applicationId);
  return { account, testMode, generation, current: () => {
    guardCheckout(account);
    if (generation !== useCommerceStore.getState().generation || locale !== getLocale() || testMode !== isApplicationInTestMode(applicationId)) throw new DOMException("Shop preview changed.", "AbortError");
  } };
}
function cacheStorefront(storefront: Storefront, testMode: boolean): void {
  const state = useCommerceStore.getState();
  for (const listing of storefront.store_listings ?? []) {
    if (listing.published === false && !testMode) continue;
    const previous = state.listings.get(listing.sku.id);
    if (previous?.published !== false || listing.published === false || !testMode) state.listings.set(listing.sku.id, listing);
  }
}
export function loadStorefront(applicationId: string, force = false): Promise<void> {
  const scope = catalogScope(applicationId);
  return loadOnce(`${resourceKey()}:${scope.generation}:${applicationId}:live`, async () => {
    const state = useCommerceStore.getState(), previous = state.storefronts.get(applicationId);
    if (!force && previous?.state === "success" && previous.value && Date.now() - (previous.fetchedAt ?? 0) < 1800_000) {
      return;
    }
    state.storefronts.set(applicationId, { state: "loading" }); publish();
    try {
      const [raw] = await Promise.all([
        api<unknown>("GET", `/partner-sdk/applications/${applicationId}/application-storefront`, undefined, scope.testMode ? { test_mode: ["true"] } : undefined),
        refreshCommerceEntitlements(applicationId),
      ]);
      scope.current();
      const storefront = readStorefront(raw, applicationId);
      state.storefronts.set(applicationId, { state: "success", value: storefront, fetchedAt: Date.now() });
      if (!state.previewIds.has(applicationId)) cacheStorefront(storefront, scope.testMode);
      publish();
    } catch (error) {
      try { scope.current(); } catch { return; }
      state.storefronts.set(applicationId, { state: "error", error: errorMessage(error) }); publish();
    }
  });
}
export function loadStorefrontEntries(applicationId: string, force = false): Promise<void> {
  if (!isApplicationInTestMode(applicationId)) return Promise.resolve();
  const scope = catalogScope(applicationId), state = useCommerceStore.getState();
  return loadOnce(`${resourceKey()}:${scope.generation}:${applicationId}:entries`, async () => {
    const previous = state.storefrontEntries.get(applicationId);
    if (!force && previous?.state === "success" && Date.now() - (previous.fetchedAt ?? 0) < 300_000) return;
    state.storefrontEntries.set(applicationId, { state: "loading" }); publish();
    try {
      const raw = await api<unknown>("GET", `/partner-sdk/applications/${applicationId}/storefronts/preview`);
      scope.current();
      if (!Array.isArray(raw) || raw.some((entry) => !entry || typeof entry !== "object" || typeof entry.id !== "string" || !/^\d{1,20}$/.test(entry.id) || typeof entry.title !== "string" || entry.published_at != null && typeof entry.published_at !== "string")) throw new Error("Discord returned incomplete shop versions.");
      state.storefrontEntries.set(applicationId, { state: "success", value: raw.map((entry) => ({ id: entry.id, title: entry.title, published_at: entry.published_at != null && Number.isFinite(Date.parse(entry.published_at)) ? entry.published_at : null })), fetchedAt: Date.now() }); publish();
    } catch (error) {
      try { scope.current(); } catch { return; }
      state.storefrontEntries.set(applicationId, { state: "error", error: errorMessage(error) }); publish();
    }
  });
}
export async function selectStorefrontPreview(applicationId: string, storefrontId: string | null): Promise<void> {
  if (!isApplicationInTestMode(applicationId)) return;
  const state = useCommerceStore.getState(), liveId = state.storefronts.get(applicationId)?.value?.id;
  if (storefrontId !== null && storefrontId !== liveId && !state.storefrontEntries.get(applicationId)?.value?.some((entry) => entry.id === storefrontId)) return;
  if (storefrontId === liveId) storefrontId = null;
  if ((state.previewIds.get(applicationId) ?? null) === storefrontId) return;
  if (storefrontId === null) state.previewIds.delete(applicationId); else state.previewIds.set(applicationId, storefrontId);
  state.previews.delete(applicationId); state.listings.clear(); state.generation++;
  clearGameEligibility();
  for (const [id, resource] of state.storefronts) {
    const active = state.previewIds.has(id) ? state.previews.get(id) : resource;
    if (active?.value) cacheStorefront(active.value, isApplicationInTestMode(id));
  }
  inFlight.clear(); publish();
  await (storefrontId === null ? loadStorefront(applicationId) : loadSelectedStorefront(applicationId));
}
function loadSelectedStorefront(applicationId: string): Promise<void> {
  const state = useCommerceStore.getState(), id = state.previewIds.get(applicationId);
  if (!id || !isApplicationInTestMode(applicationId)) return Promise.resolve();
  const scope = catalogScope(applicationId);
  return loadOnce(`${resourceKey()}:${scope.generation}:${applicationId}:preview:${id}`, async () => {
    state.previews.set(applicationId, { state: "loading" }); publish();
    try {
      const raw = await api<unknown>("GET", `/partner-sdk/applications/${applicationId}/storefront/${id}/preview`, undefined, { test_mode: ["true"] });
      scope.current();
      const storefront = readStorefront(raw, applicationId);
      if (storefront.id !== id) throw new Error("Discord returned a different shop version.");
      cacheStorefront(storefront, true);
      state.previews.set(applicationId, { state: "success", value: storefront, fetchedAt: Date.now() }); publish();
    } catch (error) {
      try { scope.current(); } catch { return; }
      await selectStorefrontPreview(applicationId, null);
    }
  });
}
function currentCatalog(storefront: Storefront) {
  const state = useCommerceStore.getState(), app = storefront.application_id;
  const catalog = state.previewIds.has(app) ? state.previews.get(app) : state.storefronts.get(app);
  if (catalog?.value === storefront) return catalog;
}
export function productPricing(storefront: Storefront | undefined, skuId: string) {
  if (!storefront) return;
  const refreshed = currentCatalog(storefront)?.prices?.get(skuId);
  return refreshed ? refreshed.value : storefront.storefront_pricing;
}
export async function loadProductPricing(storefront: Storefront, skuId: string) {
  const catalog = currentCatalog(storefront), app = storefront.application_id;
  if (!catalog || useCommerceStore.getState().listings.get(skuId)?.sku.application_id !== app) return;
  const previous = catalog.prices?.get(skuId);
  const fetchedAt = previous?.fetchedAt ?? (storefront.storefront_pricing?.sku_price_map[skuId] ? catalog.fetchedAt : undefined);
  if (previous?.state === "loading" || fetchedAt != null && Date.now() - fetchedAt < (previous?.state === "error" ? 600_000 : 60_000)) return;
  const scope = catalogScope(app), country = useUserStore.getState().countryCode;
  const prices = catalog.prices ??= new Map<string, Resource<StorefrontPricing>>();
  prices.set(skuId, { state: "loading" }); publish();
  try {
    const result = await api<unknown>("GET", "/storefront/pricing", undefined, { sku_ids: [skuId], ...(country && { country_code: [country] }) });
    scope.current();
    if (currentCatalog(storefront) !== catalog) return;
    prices.set(skuId, { state: "success", value: readStorefrontPricing(result), fetchedAt: Date.now() });
  } catch {
    if (currentCatalog(storefront) !== catalog) return;
    prices.set(skuId, { state: "error", fetchedAt: Date.now() });
  }
  publish();
}
export function assertOrbOffer(storefront: Storefront, skuId: string) {
  const sku = useCommerceStore.getState().listings.get(skuId)?.sku;
  const offer = sku && currentCatalog(storefront) && gameOrbOffer(storefront, sku, productPricing(storefront, skuId));
  if (orbGate(offer, useOrbStore.getState().balance) !== "redeem") throw new Error("This Orbs offer is no longer available. Review the item again.");
}
export async function loadCommerceListing(applicationId: string, skuId: string): Promise<StoreListing> {
  const scope = catalogScope(applicationId), state = useCommerceStore.getState();
  const cached = state.listings.get(skuId);
  if (scope.testMode && cached?.sku.application_id === applicationId && cached.published === false) return cached;
  await loadOnce(`${resourceKey(scope.account)}:${scope.generation}:${applicationId}:listing:${skuId}`, async () => {
    const listing = await fetchListing(applicationId, skuId, scope.account);
    scope.current();
    state.listings.set(skuId, listing);
    publish();
  });
  scope.current();
  const listing = state.listings.get(skuId);
  if (listing?.sku.application_id !== applicationId) throw new DOMException("Shop listing changed.", "AbortError");
  return listing;
}
const entitlementReads = new Map<string, Map<string, Entitlement | null>>();
export async function refreshCommerceEntitlements(applicationId: string): Promise<void> {
  const scope = commerceAccount(), changes = new Map<string, Entitlement | null>();
  entitlementReads.set(applicationId, changes);
  try {
    const rows = await fetchEntitlements(applicationId, scope);
    guardCheckout(scope);
    if (entitlementReads.get(applicationId) !== changes) return;
    const testMode = isApplicationInTestMode(applicationId);
    const grants = rows.filter((entry) => entry.user_id === scope.account && entry.guild_id == null && !entry.deleted && !entry.consumed &&
      (entry.type !== 4 || testMode) && !changes.has(entry.id));
    for (const entry of changes.values()) if (entry) grants.push(entry);
    useCommerceStore.getState().entitlements.set(applicationId, grants);
    publish();
  } finally {
    if (entitlementReads.get(applicationId) === changes) entitlementReads.delete(applicationId);
  }
}
export function useStorefrontConfig() {
  const user = useCurrentUser();
  const locale = useLocale();
  const generation = useCommerceStore((state) => state.generation);
  const config = useCommerceStore((state) => state.config);
  useEffect(() => { if (user) void loadCommerceConfig(); }, [user?.id, locale, generation]);
  return config;
}
export function useGameStorefront(game: GameRecord | string, mode: "open" | "cached" = "open") {
  const user = useCurrentUser();
  const locale = useLocale();
  const config = useStorefrontConfig();
  useCommerceStore((state) => state.v);
  const state = useCommerceStore.getState();
  const authorizedApplication = useApplicationTestMode.getState().applicationId;
  const authorizedGame = typeof game !== "string" && authorizedApplication !== null && isApplicationInTestMode(authorizedApplication) &&
    (game.id === authorizedApplication || game.linked_applications?.some((application) => application.type === 2 && application.id === authorizedApplication));
  const applicationId = typeof game === "string" ? game : authorizedGame ? authorizedApplication : storefrontApplication(game, state.config?.value);
  const testMode = applicationId !== null && isApplicationInTestMode(applicationId);
  useEffect(() => {
    if (mode === "cached" || !applicationId || !user) return;
    void loadStorefront(applicationId);
    if (testMode) { void loadStorefrontEntries(applicationId); void loadSelectedStorefront(applicationId); }
  }, [mode, applicationId, user?.id, locale, state.generation, testMode]);
  const previewId = applicationId && testMode ? state.previewIds.get(applicationId) : undefined;
  return { applicationId, resource: applicationId ? previewId ? state.previews.get(applicationId) : state.storefronts.get(applicationId) : undefined, config, account: user?.id, testMode };
}
let authorizationKey = "";
useApplicationTestMode.subscribe((next) => {
  const key = `${next.authorizationGeneration}:${next.applicationId ?? ""}`;
  if (key === authorizationKey) return;
  authorizationKey = key;
  const state = useCommerceStore.getState();
  entitlementReads.clear();
  for (const [id, grants] of state.entitlements) {
    if (grants.some((grant) => grant.type === 4)) state.entitlements.set(id, grants.filter((grant) => grant.type !== 4));
  }
  state.storefronts.clear(); state.storefrontEntries.clear(); state.previewIds.clear(); state.previews.clear();
  state.listings.clear(); state.generation++;
  clearGameEligibility();
  inFlight.clear(); publish();
});
on(["READY", "LOGOUT"], () => {
  const state = useCommerceStore.getState();
  entitlementReads.clear();
  state.config = undefined; state.storefronts.clear(); state.storefrontEntries.clear(); state.previewIds.clear(); state.previews.clear(); state.recommendations.clear(); state.listings.clear(); state.entitlements.clear(); state.generation++;
  inFlight.clear(); publish();
});
function updateGrant(event: Entitlement, remove: boolean) {
  if (!isEntitlement(event) || event.guild_id != null || !event.user_id || event.user_id !== getCurrentUserId() ||
    event.type === 4 && !isApplicationInTestMode(event.application_id)) return;
  const state = useCommerceStore.getState(), app = event.application_id;
  const grants = state.entitlements.get(app), changes = entitlementReads.get(app);
  const previous = grants?.find((row) => row.id === event.id);
  if (previous && previous.sku_id !== event.sku_id) return;
  const next = remove || event.deleted || event.consumed ? null : event;
  changes?.set(event.id, next);
  invalidateGameEligibility(app, event.sku_id);
  if (grants && (previous || next)) {
    const updated = previous ? grants.filter((row) => row !== previous) : grants.slice();
    if (next) updated.push(next);
    state.entitlements.set(app, updated);
    publish();
  }
}
on<Entitlement>(["ENTITLEMENT_CREATE", "ENTITLEMENT_UPDATE"], (event) => updateGrant(event, false));
on<Entitlement>("ENTITLEMENT_DELETE", (event) => updateGrant(event, true));
on("GIFT_CODE_CREATE", publish);
const recommendationLimit = 6;
async function recommendedSKUs(applicationId: string, scope: CommerceScope, owner: string, count: number): Promise<CommerceSKU[] | undefined> {
  const key = `${resourceKey(scope)}:${applicationId}:${owner}:${count}`;
  const cache = useCommerceStore.getState().recommendations;
  const previous = cache.get(key);
  if (previous && Date.now() - previous.fetchedAt < 1800_000) return previous.skus;
  const [result, applications] = await Promise.all([
    requestRecommendations<CommerceSKU>(owner, [applicationId], count),
    api<{ id: string; guild_id?: string }[]>("GET", "/applications/public", undefined, { application_ids: [applicationId] }),
  ]);
  guardCheckout(scope);
  if (!Array.isArray(result?.skus)) throw new Error("Discord did not return recommendations.");
  if (!Array.isArray(applications)) throw new Error("Discord did not return application data.");
  if (!applications.some((application) => application.id === applicationId && application.guild_id != null)) return;
  for (const sku of result.skus) readSKU(sku, applicationId);
  if (result.skus.length >= count) cache.set(key, { skus: result.skus, fetchedAt: Date.now() });
  return result.skus;
}
async function ownerWishlist(owner: string, account: string) {
  if (owner === account) return loadMyWishlist();
  await fetchProfileWishlist(owner);
  return getProfileContent(owner)?.wishlist?.value;
}
export async function fetchGiftRecommendations(applicationId: string, owner?: string, count = recommendationLimit) {
  const scope = commerceAccount(), user = owner ?? scope.account;
  const [skus, wishlist] = await Promise.all([recommendedSKUs(applicationId, scope, user, count), ownerWishlist(user, scope.account)]);
  guardCheckout(scope);
  if (!skus) return [];
  const combined = new Map<string, { sku: CommerceSKU; wished: boolean }>();
  for (const item of wishlist?.wishlist_items ?? []) {
    if (item.is_owned || item.sku?.application_id !== applicationId) continue;
    const sku = readSKU(item.sku, applicationId);
    combined.set(sku.id, { sku, wished: true });
    if (combined.size === count) break;
  }
  for (const sku of skus) {
    if (combined.size === count) break;
    if (!combined.has(sku.id)) combined.set(sku.id, { sku, wished: false });
  }
  return [...combined.values()];
}

export async function fetchGameRecommendations(applicationId: string) {
  return (await fetchGiftRecommendations(applicationId)).map(({ sku }) => sku);
}
