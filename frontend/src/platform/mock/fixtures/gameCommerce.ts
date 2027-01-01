import type { Entitlement, PurchaseResult, Storefront, StoreListing } from "@/views/gameProfile/commerce/data";
import type { OrbOrder } from "@/views/gameProfile/commerce/orbs";
import type { GameRecord } from "@/discord/games";
import type { OrbsMockState } from "./orbs";
import type { PaymentSource } from "@/views/billing/data";
import type { AppSubscription } from "@/views/discoverApps/storeData";
import { G } from "./guilds";
import { cloudPlay, orbitApp, pixelStore } from "./channelActivity";
import { ME } from "./users";

export const GAME_COMMERCE_FIXTURE = { applicationId: "1400000000000081000", gameId: "1400000000000081001", parentId: "1400000000000081003", grantId: "1400000000000081004", skuId: "1400000000000081010", bundleId: "1400000000000081011", storefrontId: "1400000000000081020", walletId: "1400000000000081030" };
export const gameCommerceGame: GameRecord = { id: GAME_COMMERCE_FIXTURE.gameId, name: "Moonvale (offline demo)", linked_applications: [{ id: GAME_COMMERCE_FIXTURE.applicationId, type: 2 }] };
if (cloudPlay) gameCommerceGame.linked_applications?.push({ id: orbitApp.id, type: 3 });
export const gameCommerceApplication = { id: GAME_COMMERCE_FIXTURE.applicationId, name: "Moonvale (offline demo)", guild_id: G.lounge.id };
export const gameCommerceWalletSource: PaymentSource = { id: GAME_COMMERCE_FIXTURE.walletId, type: 19, payment_gateway: 10, billing_address: { country: "US" } };
export const APPLICATION_TEST_MODE_FIXTURE = {
  applicationId: GAME_COMMERCE_FIXTURE.applicationId, embeddedApplicationId: orbitApp.id,
  draftStorefrontId: "1400000000000081021", scheduledStorefrontId: "1400000000000081022", betaBranchId: "1400000000000081050",
};
type TestModeFixtureMode = "allowed" | "embedded" | "directory" | "denied" | "branches-error";
interface TestModeFixture {
  mode: TestModeFixtureMode; applicationId: string; authorized: boolean;
  storefronts: (Storefront & { published_at: string | null })[];
  requests: { method: string; path: string; query: Record<string, string[]>; body: Record<string, unknown> }[];
  orders: Set<string>;
}
export interface GameCommerceMockState {
  storefront: Storefront; listings: StoreListing[]; entitlements: Entitlement[]; orders: Map<string, OrbOrder>; orderEntitlements: Map<string, Entitlement[]>;
  purchases: Map<string, PurchaseResult>; sequence: number;
  appEntitlements: Entitlement[];
  appSubscriptions: AppSubscription[];
  amount: number; currency: string; walletBalance: number; orbs: OrbsMockState; decline: boolean; pending: boolean;
  testMode?: TestModeFixture;
}
export function gameCommerceMockState(orbs: OrbsMockState): GameCommerceMockState {
  const { applicationId, skuId, bundleId, storefrontId } = GAME_COMMERCE_FIXTURE;
  const listings: StoreListing[] = [
    { id: "1400000000000081040", sku: { id: skuId, application_id: applicationId, name: "Moonvale Lantern (offline demo)", description: "A lantern for a fictional game. Offline purchases do not charge a payment method.", flags: 4, tenant_metadata: { social_layer: {} }, prices: { "0": { country_prices: { prices: [{ amount: 499, currency: "usd" }, { amount: 1200, currency: "discord_orb" }] } } } } },
    { id: "1400000000000081041", sku: { id: bundleId, application_id: applicationId, name: "Moonvale Camp (offline demo)", description: "A fictional camp bundle. Includes Moonvale in your offline game library.", flags: 4,
      tenant_metadata: { social_layer: { card_image_asset_id: "1400000000000081060", carousel_items: [
        { asset_id: "1400000000000081060", label: "Campsite", title: "Moonvale Ridge", description: "A hilltop clearing for your camp." },
        { asset_id: "1400000000000081061", label: "Trail preview", title: "Mountain trail", description: "Watch a preview of the route.", thumbnail_asset_id: "1400000000000081062" },
      ] } }, prices: { "0": { country_prices: { prices: [{ amount: 799, currency: "usd" }] } } } } },
  ];
  const storefront: Storefront = { id: storefrontId, application_id: applicationId, title: "Moonvale offline shop", pages: [{ title: "Featured", sku_ids: [skuId], sections: [{ title: "Camp supplies", sku_ids: [bundleId] }] }, { title: "Camp", sku_ids: [bundleId] }], assets: [], store_listings: listings,
    promotions: { offline: { id: "offline", flavor: "nitro", storefront: { header_text: "Offline demo promotion" }, pdp: { label: "Offline demo" } } } };
  storefront.assets.push({ id: "1400000000000081060", mime_type: "image/webp" }, { id: "1400000000000081061", mime_type: "video/mp4" });
  const params = new URLSearchParams(globalThis.location?.search);
  const offer = params.get("gameOrbs");
  storefront.storefront_pricing = {
    sku_price_map: { [skuId]: { pricing_result_id: "lamp", offer_result_ids: offer === "hidden" ? [] : ["redeem"] }, [bundleId]: { pricing_result_id: "camp" } },
    pricing_result_id_map: { lamp: { 0: { user_price: [{ amount: 499, currency: "usd" }, { amount: 1200, currency: "discord_orb" }] } }, camp: { 0: { user_price: [{ amount: 799, currency: "usd" }] } } },
    offer_result_id_map: { redeem: { promotion_id: "offline", type: 1, reward_status: offer === "nitro" ? 3 : 1, purchase_types: [0] } },
  };
  if (params.has("gameDeal") && storefront.promotions) storefront.promotions.offline.vc_stream = { label: "15% off Moonvale items", tooltip: "Spend Orbs to unlock this deal", icon: "ORBS" };
  const mode = params.get("testMode");
  const testMode: TestModeFixture | undefined = mode === "allowed" || mode === "embedded" || mode === "directory" || mode === "denied" || mode === "branches-error" ? {
    mode, applicationId: mode === "embedded" ? orbitApp.id : mode === "directory" ? pixelStore.id : applicationId, authorized: false, requests: [], orders: new Set(),
    storefronts: [
      { ...storefront, published_at: "2025-07-12T12:00:00.000Z", store_listings: listings.map((listing) => ({ ...listing, published: true })) },
      { ...storefront, id: APPLICATION_TEST_MODE_FIXTURE.draftStorefrontId, title: "Moonvale lantern workshop (offline draft)", published_at: null,
        pages: [{ title: "Draft workshop", sku_ids: [skuId, bundleId] }],
        store_listings: listings.map((listing) => ({ ...listing, id: String(BigInt(listing.id) + 2n), published: false, description: "Unpublished offline preview. Test purchases do not charge a payment method." })) },
      { ...storefront, id: APPLICATION_TEST_MODE_FIXTURE.scheduledStorefrontId, title: "Moonvale winter camp (offline scheduled)", published_at: "2099-12-24T12:00:00.000Z",
        pages: [{ title: "Scheduled camp", sku_ids: [bundleId, skuId] }],
        store_listings: listings.map((listing) => ({ ...listing, id: String(BigInt(listing.id) + 4n), published: false })) },
    ],
  } : undefined;
  const appEntitlements: Entitlement[] = params.get("appStore") === "server" ? [{
    id: "1400000000000081070", application_id: pixelStore.id, sku_id: pixelStore.server, type: 8, guild_id: G.lounge.id,
  }] : [];
  if (params.get("appStore") === "timed") {
    const start = Date.now() + 5_000;
    appEntitlements.push({ id: "1400000000000081071", application_id: pixelStore.id, sku_id: pixelStore.item, type: 1, user_id: ME.id,
      starts_at: new Date(start).toISOString(), ends_at: new Date(start + 5_000).toISOString() });
  }
  return { storefront, listings, entitlements: [], appEntitlements, appSubscriptions: [], orders: new Map(), orderEntitlements: new Map(), purchases: new Map(), sequence: 200, amount: 499, currency: "usd", walletBalance: 200, orbs, decline: false, pending: false,
    ...(testMode && { testMode }) };
}
