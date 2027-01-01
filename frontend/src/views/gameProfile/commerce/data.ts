import type { ApplicationRecord, GameRecord } from "@/discord/games";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { on } from "@/stores/dispatcher";
import { t } from "@/i18n";
import { fetchOwnedCollectibles } from "@/stores/actions/shop";
import { getCurrentUserId } from "@/stores/user";
import { loadLibrary } from "@/stores/library";
import { billingAccess, billingSessionId, purchaseFields, type CheckoutSource, type PaymentSource } from "@/views/billing/data";
import { prepareSavedPayment, authenticatePayment, PaymentAuthenticationFailed, PaymentRedirectVerificationPending } from "@/views/billing/provider";
import { postPayment, type ActivityPayment } from "@/views/billing/activityPayment";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { fetchAppPurchase, type AppPurchase } from "@/views/discoverApps/listings";
import type { ServerPurchase } from "@/views/serverShop/purchase";
import { snowflake } from "@/utils/snowflake";
import type { OrbPurchase } from "./orbs";
import { captureGameEligibility } from "./eligibility";

export interface GameShopTemplate { tenant_id: string; template_id: string }
export interface CommerceConfig { game_shop_template?: GameShopTemplate | null; storefronts: { application_id: string; game_id?: string; guild_id?: string; excluded_platforms?: string[] }[] }
export interface Price { amount: number; currency: string }
export interface CommerceSKU {
  id: string; application_id: string; name: string; description?: string; summary?: string; flags: number;
  type?: number; slug?: string; thumbnail_asset_id?: string; bundled_sku_ids?: string[]; eligible_payment_gateways?: number[];
  external_purchase_url?: string | null; exclusive?: boolean; price?: Price | null; orbs_reward?: number | null;
  prices?: Record<string, { country_prices?: { prices: Price[] } }>;
  tenant_metadata?: { social_layer?: { expires_at?: string | null; card_image_asset_id?: string; card_background_image_asset_id?: string; carousel_items?: { asset_id?: string; thumbnail_asset_id?: string; background_asset_id?: string; label?: string; title?: string; description?: string; label_icon_asset_id?: string }[] } };
}
export interface StorefrontAsset { id: string; mime_type: string }
export interface StoreListing { id: string; sku: CommerceSKU; published?: boolean; summary?: string; description?: string; assets?: StorefrontAsset[] }
export interface StorefrontPromotion { id: string; flavor?: string; ends_at?: string | null; storefront?: { header_text?: string }; pdp?: { label?: string; tooltip?: string }; checkout?: { label?: string; tooltip?: string }; vc_stream?: { label?: string | null; tooltip?: string | null; icon?: string | null } | null }
export interface StorefrontPage { title?: string; sku_ids: string[]; sections?: { title?: string; sku_ids: string[] }[]; leaderboard?: { title?: string; description?: string; background_image_asset_id?: string } }
export interface StorefrontPricing {
  sku_price_map: Record<string, { pricing_result_id: string; storefront_promotion_ids?: string[]; offer_result_ids?: string[] }>;
  pricing_result_id_map: Record<string, Record<string, { user_price: Price[] }>>;
  offer_result_id_map?: Record<string, { type: number; reward_status: number; purchase_types: number[]; promotion_id: string }>;
}
export interface Storefront {
  id: string; application_id: string; title?: string; pages: StorefrontPage[]; assets: StorefrontAsset[];
  logo_asset_id?: string; light_theme_logo_asset_id?: string;
  store_listings?: StoreListing[]; storefront_pricing?: StorefrontPricing; promotions?: Record<string, StorefrontPromotion>;
}
export interface Entitlement {
  id: string; sku_id: string; application_id: string; user_id?: string; guild_id?: string | null;
  type?: number; gifter_user_id?: string | null; deleted?: boolean; consumed?: boolean | null;
  starts_at?: string | null; ends_at?: string | null; metadata?: { orbs_reward?: number | null } | null;
}
export interface PurchasePreview {
  amount: number; subtotal: number; tax: number; tax_inclusive: boolean; currency: string;
  invoice_items?: { sku_id?: string; subscription_plan_id?: string; quantity: number; amount?: number; description?: string; discounts?: { discount_id?: string | null }[] }[];
  orbs_reward?: number | null;
  checkout_context?: { payment_sources?: CheckoutSource[]; allowed_currencies?: string[] };
  payment_legs?: { amount: number; currency?: string; payment_gateway: number; amount_short?: number; available_balance?: number }[];
  apply_wallet_balance?: boolean;
}
export interface Effects { emoji?: { id?: string; name: string }; soundId?: string }
export const effectFields = ({ emoji, soundId }: Effects) => ({ emoji_id: emoji?.id, emoji_name: emoji?.id ? undefined : emoji?.name, sound_id: soundId });
export interface GiftDelivery extends Effects { recipientId: string; message: string }
export interface GameCheckout {
  delivery?: GiftDelivery;
  account: string; session: number; applicationId: string; applicationName: string; sku: CommerceSKU; gift: boolean; testMode: boolean; testModeGeneration: number;
  sources: PaymentSource[]; sourceId: string | null; preview: PurchasePreview; loadId: string;
  wallet?: { id: string; balance: number; currency: string }; applyWalletBalance: boolean; catalog?: "collectibles" | AppPurchase | ServerPurchase;
}
export interface PurchaseResult {
  entitlements?: Entitlement[]; library_applications?: unknown[] | null; gift_code?: string | { code: string };
  payment_id?: string; pending?: boolean; pendingCustomerAction?: boolean; redirectConfirmation?: boolean;
}
const idPattern = /^\d{1,20}$/;
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const validId = (value: unknown): value is string => typeof value === "string" && idPattern.test(value);
const money = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const optionalText = (value: unknown): boolean => value == null || typeof value === "string";
function readPrices(value: unknown): void {
  if (!Array.isArray(value) || value.some((price) => !record(price) || !money(price.amount) || typeof price.currency !== "string" || !/^(?:[a-z]{3}|discord_orb)$/i.test(price.currency))) invalid();
}
function invalid(): never { throw new Error("Discord returned incomplete shop data."); }
export function readConfig(value: unknown): CommerceConfig { assertConfig(value); return value; }
function assertConfig(value: unknown): asserts value is CommerceConfig {
  if (!record(value) || !Array.isArray(value.storefronts)) return invalid();
  const template = value.game_shop_template;
  if (template != null && (!record(template) || typeof template.tenant_id !== "string" || typeof template.template_id !== "string")) return invalid();
  for (const item of value.storefronts) {
    if (!record(item) || !validId(item.application_id) || item.game_id != null && !validId(item.game_id) || item.guild_id != null && !validId(item.guild_id)) return invalid();
    if (item.excluded_platforms != null && (!Array.isArray(item.excluded_platforms) || item.excluded_platforms.some((platform) => typeof platform !== "string"))) return invalid();
  }
}
export function storefrontApplication(game: GameRecord, config: CommerceConfig | undefined): string | null {
  if (!config) return null;
  const mapped = config.storefronts.findLast((entry) => entry.game_id === game.id || entry.application_id === game.id);
  if (mapped) return mapped.application_id;
  const official = game.linked_applications?.find((application) => application.type === 2)?.id;
  return official && config.storefronts.some((entry) => entry.application_id === official) ? official : null;
}
export function storefrontPageForSKU(storefront: Storefront, skuId: string) {
  return storefront.pages.findIndex((page) => page.sku_ids.includes(skuId) || page.sections?.some((section) => section.sku_ids.includes(skuId)));
}
export function readSKU(value: unknown, applicationId: string): CommerceSKU { assertSKU(value, applicationId); return value; }
function assertSKU(value: unknown, applicationId: string): asserts value is CommerceSKU {
  if (!record(value) || !validId(value.id) || value.application_id !== applicationId || typeof value.name !== "string" || !Number.isSafeInteger(value.flags) || !optionalText(value.description) || !optionalText(value.summary)) return invalid();
  if (!optionalText(value.slug)) return invalid();
  if (value.price != null) readPrices([value.price]);
  if (value.external_purchase_url != null) {
    if (typeof value.external_purchase_url !== "string") return invalid();
    const url = URL.parse(value.external_purchase_url);
    if (!url || url.protocol !== "https:" || url.username || url.password) return invalid();
  }
  if (value.bundled_sku_ids != null && (!Array.isArray(value.bundled_sku_ids) || !value.bundled_sku_ids.every(validId))) return invalid();
  if (value.eligible_payment_gateways != null && (!Array.isArray(value.eligible_payment_gateways) || !value.eligible_payment_gateways.every(Number.isInteger))) return invalid();
  if (value.tenant_metadata != null) {
    if (!record(value.tenant_metadata)) return invalid();
    const social = value.tenant_metadata.social_layer;
    if (social != null) {
      if (!record(social) || !optionalText(social.card_image_asset_id) || !optionalText(social.card_background_image_asset_id)) return invalid();
      if (social.carousel_items != null && (!Array.isArray(social.carousel_items) || social.carousel_items.some((item) => !record(item) || !optionalText(item.asset_id) || !optionalText(item.title) || !optionalText(item.label) || !optionalText(item.description)))) return invalid();
    }
  }
  if (value.prices != null) {
    if (!record(value.prices)) return invalid();
    for (const price of Object.values(value.prices)) {
      if (!record(price) || !record(price.country_prices)) return invalid();
      readPrices(price.country_prices.prices);
    }
  }
}
function validAssets(value: unknown): value is StorefrontAsset[] {
  return Array.isArray(value) && value.every((asset) => record(asset) && validId(asset.id) && typeof asset.mime_type === "string");
}
export function readStorefront(value: unknown, applicationId: string): Storefront { assertStorefront(value, applicationId); return value; }
function assertStorefront(value: unknown, applicationId: string): asserts value is Storefront {
  if (!record(value) || !validId(value.id) || value.application_id !== applicationId || !Array.isArray(value.pages) || !validAssets(value.assets)) return invalid();
  if (!optionalText(value.title) || value.logo_asset_id != null && !validId(value.logo_asset_id) || value.light_theme_logo_asset_id != null && !validId(value.light_theme_logo_asset_id)) return invalid();
  for (const page of value.pages) {
    if (!record(page) || !optionalText(page.title) || !Array.isArray(page.sku_ids) || !page.sku_ids.every(validId)) return invalid();
    if (page.sections != null && (!Array.isArray(page.sections) || page.sections.some((section) => !record(section) || !optionalText(section.title) || !Array.isArray(section.sku_ids) || !section.sku_ids.every(validId)))) return invalid();
  }
  if (value.store_listings != null) {
    if (!Array.isArray(value.store_listings)) return invalid();
    for (const listing of value.store_listings) {
      if (!record(listing) || listing.published != null && typeof listing.published !== "boolean") return invalid();
      if (listing.assets != null && !validAssets(listing.assets)) return invalid();
      readSKU(listing.sku, applicationId);
    }
  }
  if (value.promotions != null) {
    if (!record(value.promotions)) return invalid();
    for (const promotion of Object.values(value.promotions)) {
      if (!record(promotion) || typeof promotion.id !== "string" || !optionalText(promotion.flavor) || !optionalText(promotion.ends_at)) return invalid();
      if (promotion.storefront != null && (!record(promotion.storefront) || !optionalText(promotion.storefront.header_text))) return invalid();
      if (promotion.pdp != null && (!record(promotion.pdp) || !optionalText(promotion.pdp.label) || !optionalText(promotion.pdp.tooltip))) return invalid();
      if (promotion.vc_stream != null && (!record(promotion.vc_stream) || !optionalText(promotion.vc_stream.label) || !optionalText(promotion.vc_stream.tooltip) ||
        !optionalText(promotion.vc_stream.icon))) return invalid();
    }
  }
  if (value.storefront_pricing != null) assertStorefrontPricing(value.storefront_pricing);
}
export function readStorefrontPricing(value: unknown): StorefrontPricing { assertStorefrontPricing(value); return value; }
function assertStorefrontPricing(pricing: unknown): asserts pricing is StorefrontPricing {
  if (!record(pricing) || !record(pricing.sku_price_map) || !record(pricing.pricing_result_id_map)) return invalid();
  for (const assignment of Object.values(pricing.sku_price_map)) {
    if (!record(assignment) || typeof assignment.pricing_result_id !== "string") return invalid();
    for (const ids of [assignment.storefront_promotion_ids, assignment.offer_result_ids]) {
      if (ids != null && (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))) return invalid();
    }
  }
  for (const result of Object.values(pricing.pricing_result_id_map)) {
    if (!record(result)) return invalid();
    for (const purchase of Object.values(result)) { if (!record(purchase)) return invalid(); readPrices(purchase.user_price); }
  }
  if (pricing.offer_result_id_map != null) {
    if (!record(pricing.offer_result_id_map)) return invalid();
    for (const offer of Object.values(pricing.offer_result_id_map)) {
      if (!record(offer) || typeof offer.promotion_id !== "string" || !Number.isInteger(offer.type) || !Number.isInteger(offer.reward_status) ||
        !Array.isArray(offer.purchase_types) || !offer.purchase_types.every(Number.isInteger)) return invalid();
    }
  }
}
export function readPreview(value: unknown): PurchasePreview {
  assertPreview(value);
  gameAmountDue(value);
  return value;
}
function assertPreview(value: unknown): asserts value is PurchasePreview {
  if (!record(value) || !money(value.amount) || !money(value.subtotal) || !money(value.tax) || typeof value.tax_inclusive !== "boolean" || typeof value.currency !== "string" || !/^[a-z]{3}$/i.test(value.currency)) return invalid();
  if (value.payment_legs != null && (!Array.isArray(value.payment_legs) || value.payment_legs.some((leg) => !record(leg) || !money(leg.amount) || leg.currency != null && leg.currency !== value.currency || !Number.isSafeInteger(leg.payment_gateway) || leg.amount_short != null && (!money(leg.amount_short) || leg.amount_short > leg.amount)))) return invalid();
  if (value.apply_wallet_balance === true && !Array.isArray(value.payment_legs)) return invalid();
  if (value.checkout_context != null && (!record(value.checkout_context) || value.checkout_context.payment_sources != null && (!Array.isArray(value.checkout_context.payment_sources) || value.checkout_context.payment_sources.some((source) => !record(source) || !validId(source.id) || typeof source.enabled !== "boolean")))) return invalid();
}
export function isEntitlement(entry: unknown): entry is Entitlement {
  return record(entry) && snowflake(entry.id) && snowflake(entry.sku_id) && snowflake(entry.application_id) &&
    (entry.type === undefined || typeof entry.type === "number" && Number.isSafeInteger(entry.type) && entry.type > 0) &&
    (entry.deleted === undefined || typeof entry.deleted === "boolean") && (entry.consumed == null || typeof entry.consumed === "boolean") &&
    optionalText(entry.starts_at) && optionalText(entry.ends_at);
}
export function readEntitlements(value: unknown, applicationId: string): Entitlement[] {
  if (!Array.isArray(value) || value.some((entry) => !isEntitlement(entry) || entry.application_id !== applicationId)) return invalid();
  return value;
}
export function activeEntitlement(entry: Entitlement, now: number, testMode: boolean): boolean {
  return !entry.deleted && !entry.consumed && (entry.type !== 4 || testMode) && (entry.type !== 6 || snowflake(entry.gifter_user_id)) &&
    (entry.starts_at == null || Date.parse(entry.starts_at) <= now) && (entry.ends_at == null || Date.parse(entry.ends_at) > now);
}
export function ownsSKU(entitlements: readonly Entitlement[], skuId: string, account: string, now = Date.now(), testMode = false): boolean {
  return entitlements.some((entry) => entry.sku_id === skuId && entry.user_id === account && entry.guild_id == null && activeEntitlement(entry, now, testMode));
}
export function storefrontPrice(pricing: StorefrontPricing | undefined, sku: CommerceSKU, gift = false): Price | undefined {
  const priceId = pricing?.sku_price_map[sku.id]?.pricing_result_id;
  const choices = priceId != null ? pricing?.pricing_result_id_map[priceId]?.[gift ? "1" : "0"]?.user_price : sku.prices?.[gift ? "1" : "0"]?.country_prices?.prices ?? sku.prices?.["0"]?.country_prices?.prices;
  const price = choices?.find((entry) => money(entry.amount) && /^[a-z]{3}$/i.test(entry.currency));
  return priceId != null ? price : price ?? (sku.price && /^[a-z]{3}$/i.test(sku.price.currency) ? sku.price : undefined);
}
export function promotionActive(promotion: StorefrontPromotion, now = Date.now()): boolean {
  return promotion.ends_at == null || Number.isFinite(Date.parse(promotion.ends_at)) && Date.parse(promotion.ends_at) > now;
}
export interface CommerceScope { account: string; session: number }
export function commerceAccount(): CommerceScope {
  const account = getCurrentUserId();
  if (!account) throw new DOMException("Sign in to view this shop.", "AbortError");
  const session = billingSessionId();
  billingAccess(null, account, session);
  return { account, session };
}
export function guardCheckout(checkout: Pick<GameCheckout, "account" | "session">): void { billingAccess(null, checkout.account, checkout.session); }
export function checkoutModeCurrent(checkout: Pick<GameCheckout, "applicationId" | "testMode" | "testModeGeneration" | "catalog">) {
  return checkout.testMode === (checkout.catalog !== "collectibles" && isApplicationInTestMode(checkout.applicationId)) &&
    (!checkout.testMode || checkout.testModeGeneration === useApplicationTestMode.getState().authorizationGeneration);
}
export function guardGameCheckout(checkout: Pick<GameCheckout, "account" | "session" | "applicationId" | "testMode" | "testModeGeneration" | "catalog">): void {
  guardCheckout(checkout);
  if (typeof checkout.catalog === "object") checkout.catalog.assertCurrent();
  if (!checkoutModeCurrent(checkout)) {
    throw new DOMException("Test mode changed. Reopen checkout to review this purchase.", "AbortError");
  }
}
export async function fetchEntitlements(applicationId: string, scope = commerceAccount()): Promise<Entitlement[]> {
  guardCheckout(scope);
  const data = await api<unknown>("GET", `/users/@me/applications/${applicationId}/entitlements`, undefined, { exclude_consumed: ["true"] });
  guardCheckout(scope);
  return readEntitlements(data, applicationId);
}
interface ListingRequest { guildId?: string; signal?: AbortSignal }
export async function fetchListing(applicationId: string, skuId: string, scope = commerceAccount(), request?: ListingRequest): Promise<StoreListing> {
  guardCheckout(scope);
  const testMode = isApplicationInTestMode(applicationId);
  const context = { ...scope, applicationId, testMode, testModeGeneration: testMode ? useApplicationTestMode.getState().authorizationGeneration : 0 };
  const route = request?.guildId ? `guilds/${request.guildId}/application-storefront` : `applications/${applicationId}/storefront`;
  const data = await api<{ store_listing: StoreListing; assets?: StorefrontAsset[] }>("GET", `/partner-sdk/${route}/skus/${skuId}`,
    undefined, testMode ? { test_mode: ["true"] } : undefined, undefined, request?.signal);
  guardGameCheckout(context);
  const sku = readSKU(data?.store_listing?.sku, applicationId);
  const published = data.store_listing.published;
  if (sku.id !== skuId || published != null && typeof published !== "boolean") return invalid();
  if (!testMode && published === false) throw new Error("This item is not published.");
  if (data.assets != null && !validAssets(data.assets)) return invalid();
  return { ...data.store_listing, assets: data.assets };
}
export async function fetchCheckoutSKU(applicationId: string, skuId: string, scope: CommerceScope, catalog?: "collectibles" | ServerPurchase): Promise<CommerceSKU> {
  if (!catalog) return (await fetchListing(applicationId, skuId, scope)).sku;
  guardCheckout(scope);
  const sku = readSKU(await api<unknown>("GET", `/store/skus/${skuId}`), applicationId);
  guardCheckout(scope);
  if (sku.id !== skuId) return invalid();
  return sku;
}
export async function checkoutOwnership(applicationId: string, skuId: string, scope: CommerceScope & { testMode: boolean }, catalog?: GameCheckout["catalog"]): Promise<{ owned: boolean; entitlements: Entitlement[] }> {
  guardCheckout(scope);
  if (catalog === "collectibles") {
    const owned = await fetchOwnedCollectibles();
    guardCheckout(scope);
    return { owned: owned.has(skuId), entitlements: [] };
  }
  if (catalog && "guildId" in catalog) {
    const owned = await catalog.checkOwnership(applicationId, skuId);
    guardCheckout(scope);
    return { owned, entitlements: [] };
  }
  const entitlements = await fetchEntitlements(applicationId, scope);
  catalog?.assertCurrent();
  return { owned: ownsSKU(entitlements, skuId, scope.account, Date.now(), scope.testMode), entitlements };
}
async function preview(checkout: Omit<GameCheckout, "preview">, previous?: PurchasePreview): Promise<GameCheckout> {
  guardGameCheckout(checkout);
  const query: Record<string, string[]> = { gift: [String(checkout.gift)], apply_wallet_balance: [String(checkout.applyWalletBalance)] };
  if (checkout.testMode) query.test_mode = ["true"];
  if (checkout.sourceId) query.payment_source_id = [checkout.sourceId];
  if (previous) { query.currency = [checkout.applyWalletBalance && checkout.wallet ? checkout.wallet.currency : previous.currency]; query.previous_total = [String(previous.amount)]; }
  const result = await api<unknown>("GET", `/store/skus/${checkout.sku.id}/purchase`, undefined, query);
  guardGameCheckout(checkout);
  return { ...checkout, preview: readPreview(result) };
}
async function checkoutItem(applicationId: string, skuId: string, scope: CommerceScope, catalog: GameCheckout["catalog"]) {
  if (typeof catalog === "object") {
    if ("guildId" in catalog) {
      const sku = await fetchCheckoutSKU(applicationId, skuId, scope, catalog);
      if (sku.type !== 2 || sku.name !== catalog.product.name || !(sku.flags & 4) || sku.external_purchase_url) return invalid();
      return { applicationName: catalog.assertCurrent().name, sku };
    }
    const item = await fetchAppPurchase(applicationId, skuId, catalog);
    return { applicationName: item.applicationName, sku: readSKU(item.sku, applicationId) };
  }
  const [sku, applications] = await Promise.all([fetchCheckoutSKU(applicationId, skuId, scope, catalog),
    catalog ? undefined : api<ApplicationRecord[]>("GET", "/applications/public", undefined, { application_ids: [applicationId] })]);
  const applicationName = catalog ? t("pWG4ze") : Array.isArray(applications) ? applications.find((entry) => entry.id === applicationId)?.name : undefined;
  if (typeof applicationName !== "string") return invalid();
  return { applicationName, sku };
}
export async function prepareGameCheckout(applicationId: string, skuId: string, gift = false, catalog?: GameCheckout["catalog"]): Promise<GameCheckout> {
  const testMode = catalog !== "collectibles" && isApplicationInTestMode(applicationId);
  const scope = { ...commerceAccount(), applicationId, catalog, testMode, testModeGeneration: testMode ? useApplicationTestMode.getState().authorizationGeneration : 0 };
  guardGameCheckout(scope);
  if (typeof catalog === "object" && gift) return invalid();
  const [{ sku, applicationName }, sources, ownership] = await Promise.all([
    checkoutItem(applicationId, skuId, scope, catalog),
    testMode ? [] : api<PaymentSource[]>("GET", "/users/@me/billing/payment-sources"),
    checkoutOwnership(applicationId, skuId, scope, catalog),
  ]);
  guardGameCheckout(scope);
  if (!Array.isArray(sources) || sources.some((source) => !validId(source.id) || !Number.isInteger(source.type) || !Number.isInteger(source.payment_gateway))) return invalid();
  if (!scope.testMode && !(sku.flags & 4)) throw new Error("This item is no longer available.");
  if (!gift && sku.type !== 3 && ownership.owned) throw new Error("You already own this item.");
  const eligible = sources.filter((source) => !source.invalid && (!sku.eligible_payment_gateways?.length || sku.eligible_payment_gateways.includes(source.payment_gateway)));
  const walletSource = eligible.find((source) => source.type === 19);
  let wallet: GameCheckout["wallet"];
  if (walletSource) {
    const information = await api<{ balance: number; currency: string }>("GET", `/users/@me/billing/wallet/${walletSource.id}/information`, undefined, { get_history: ["false"] });
    guardCheckout(scope);
    if (!money(information?.balance) || typeof information.currency !== "string" || !/^[a-z]{3}$/i.test(information.currency)) return invalid();
    wallet = { id: walletSource.id, ...information };
  }
  const initial = await preview({ ...scope, applicationId, applicationName, sku, gift, catalog, sources: eligible, sourceId: null, wallet, applyWalletBalance: false, loadId: crypto.randomUUID() });
  const source = eligible.find((source) => source.default && source.type !== 19) ?? eligible.find((source) => source.type !== 19);
  return source ? selectGamePayment(initial, source.id) : initial;
}
export async function selectGamePayment(checkout: GameCheckout, sourceId: string, newSource?: PaymentSource): Promise<GameCheckout> {
  guardGameCheckout(checkout);
  if (checkout.testMode) throw new Error("Test mode does not use a payment method.");
  const sources = newSource ? [...checkout.sources.filter((source) => source.id !== newSource.id), newSource] : checkout.sources;
  const source = sources.find((source) => source.id === sourceId);
  if (!source || source.invalid || checkout.sku.eligible_payment_gateways?.length && !checkout.sku.eligible_payment_gateways.includes(source.payment_gateway)) throw new Error("This payment method isn't available for this item.");
  if (source.type === 19) {
    const information = await api<{ balance: number; currency: string }>("GET", `/users/@me/billing/wallet/${source.id}/information`, undefined, { get_history: ["false"] });
    guardGameCheckout(checkout);
    if (!money(information?.balance) || typeof information.currency !== "string" || !/^[a-z]{3}$/i.test(information.currency)) return invalid();
    const wallet = { id: source.id, ...information };
    const payment = sources.find((entry) => entry.id === checkout.sourceId && !entry.invalid && entry.type !== 19) ?? sources.find((entry) => !entry.invalid && entry.type !== 19);
    return preview({ ...checkout, sources, wallet, applyWalletBalance: true, sourceId: payment?.id ?? null }, checkout.preview);
  }
  return preview({ ...checkout, sources, sourceId }, checkout.preview);
}
export function walletPaymentAmount(preview: PurchasePreview): number {
  return preview.payment_legs?.reduce((total, leg) => leg.payment_gateway === 10 ? total + leg.amount - (leg.amount_short ?? 0) : total, 0) ?? 0;
}
export function gameAmountDue(preview: PurchasePreview): number {
  const due = preview.amount - walletPaymentAmount(preview);
  if (!Number.isSafeInteger(due) || due < 0) return invalid();
  return due;
}
export async function selectGameCurrency(checkout: GameCheckout, currency: string): Promise<GameCheckout> {
  return preview(checkout, { ...checkout.preview, currency });
}
export async function selectGameWallet(checkout: GameCheckout, applyWalletBalance: boolean): Promise<GameCheckout> {
  if (!checkout.wallet) throw new Error("No gift card wallet is available.");
  return preview({ ...checkout, applyWalletBalance }, checkout.preview);
}
export class GamePriceChanged extends Error {
  constructor(readonly checkout: GameCheckout) { super("The price or currency changed. Review the updated total before purchasing."); }
}
export type PurchaseState = "review" | "submitting" | "authentication" | "pending" | "completed";
type Purchase = GamePurchaseTransaction | OrbPurchase;
const purchaseLocks = new Map<string, Purchase>();
function purchaseKey(scope: CommerceScope, skuId: string, sandbox: number) {
  return `${scope.account}:${scope.session}:${skuId}:${sandbox}`;
}
function transactionKey(tx: Purchase) {
  if ("checkout" in tx) return purchaseKey(tx.checkout, tx.checkout.sku.id, tx.checkout.testModeGeneration);
  return purchaseKey(tx.scope, tx.skuId, tx.scope.testModeGeneration);
}
export function reservePurchase(tx: Purchase): boolean {
  const key = transactionKey(tx), active = purchaseLocks.get(key);
  if (active && active !== tx) return false;
  purchaseLocks.set(key, tx);
  return true;
}
export function releasePurchase(tx: Purchase) {
  const key = transactionKey(tx);
  if (purchaseLocks.get(key) === tx) purchaseLocks.delete(key);
}
on(["READY", "LOGOUT"], () => purchaseLocks.clear());
useApplicationTestMode.subscribe((next, previous) => {
  if (next.authorizationGeneration === previous.authorizationGeneration) return;
  for (const [key, tx] of purchaseLocks) {
    const scope = "checkout" in tx ? tx.checkout : tx.scope;
    if (scope.testMode && !checkoutModeCurrent(scope)) purchaseLocks.delete(key);
  }
});
export function pendingPurchase(applicationId: string, skuId: string, catalog?: GameCheckout["catalog"]) {
  const generation = catalog !== "collectibles" && isApplicationInTestMode(applicationId) ? useApplicationTestMode.getState().authorizationGeneration : 0;
  const tx = purchaseLocks.get(purchaseKey(commerceAccount(), skuId, generation));
  if (!tx || ("checkout" in tx ? tx.checkout : tx).applicationId !== applicationId) return;
  const pending = "checkout" in tx ? tx.checkout.catalog : tx.catalog;
  const guildId = (value: GameCheckout["catalog"]) => typeof value === "object" && "guildId" in value ? value.guildId : undefined;
  if (guildId(pending) === guildId(catalog)) return tx;
}
export function pendingGamePurchase(applicationId: string, skuId: string, catalog?: GameCheckout["catalog"]) {
  const tx = pendingPurchase(applicationId, skuId, catalog);
  if (tx && "checkout" in tx) return tx;
}
on<{ sku_id: string; code: string; uses: number }>("GIFT_CODE_CREATE", (gift) => {
  if (gift.uses !== 0 || typeof gift.code !== "string" || !/^[A-Za-z0-9_-]+$/.test(gift.code)) return;
  for (const [key, transaction] of purchaseLocks) {
    if (!("checkout" in transaction) || transaction.checkout.testMode || !transaction.checkout.gift || transaction.checkout.sku.id !== gift.sku_id ||
      transaction.state !== "pending" && transaction.state !== "authentication") continue;
    guardCheckout(transaction.checkout);
    transaction.result = { gift_code: gift.code };
    transaction.state = "completed"; purchaseLocks.delete(key);
  }
});
export class GamePurchaseTransaction {
  state: PurchaseState = "review";
  result: PurchaseResult | undefined;
  private task: Promise<void> | undefined;
  private challenge: { id: string; redirect?: string; initialized: boolean } | undefined;
  private previousEntitlements = new Set<string>();
  constructor(public checkout: GameCheckout) {}
  private newGrant(row: Entitlement, now: number) {
    const { account, applicationId, sku, testMode } = this.checkout;
    return row.application_id === applicationId && row.sku_id === sku.id && row.user_id === account && row.guild_id == null &&
      !this.previousEntitlements.has(row.id) && (row.type === 4) === testMode && activeEntitlement(row, now, testMode);
  }
  activityReceipt(): string[] {
    if (this.state !== "completed" || this.checkout.gift || !Array.isArray(this.result?.entitlements)) return [];
    const now = Date.now();
    return this.result.entitlements.filter((row) => isEntitlement(row) && this.newGrant(row, now)).map((row) => row.id);
  }
  submit(acceptedTerms: boolean, review?: ActivityPayment): Promise<void> {
    guardGameCheckout(this.checkout);
    review?.check();
    if (this.task) return this.task;
    if (this.state !== "review") return Promise.reject(new Error("This purchase is awaiting confirmation. Check its status before trying again."));
    if (!acceptedTerms) return Promise.reject(new Error("Accept the purchase terms to continue."));
    if (!reservePurchase(this)) return Promise.reject(new Error("Another purchase of this item is still awaiting confirmation."));
    this.task = this.purchase(review).finally(() => { this.task = undefined; if (this.state === "review") releasePurchase(this); });
    return this.task;
  }
  private async purchase(review?: ActivityPayment): Promise<void> {
    this.state = "submitting";
    let posted = false;
    try {
      const { applicationId, sku, catalog } = this.checkout;
      const recheck = !catalog && !this.checkout.gift ? captureGameEligibility(applicationId, sku.id) : undefined;
      const [latest, ownership, item] = await Promise.all([
        preview(this.checkout, this.checkout.preview),
        checkoutOwnership(applicationId, sku.id, this.checkout, catalog),
        typeof catalog === "object" ? checkoutItem(applicationId, sku.id, this.checkout, catalog) : undefined,
      ]);
      guardGameCheckout(this.checkout);
      if (item && item.applicationName !== this.checkout.applicationName) throw new Error("Reopen the store to review this app.");
      if (!this.checkout.gift && this.checkout.sku.type !== 3 && ownership.owned) throw new Error("You already own this item.");
      this.previousEntitlements = new Set(ownership.entitlements.map((entry) => entry.id));
      if (latest.preview.amount !== this.checkout.preview.amount || latest.preview.currency.toLowerCase() !== this.checkout.preview.currency.toLowerCase() || latest.preview.tax !== this.checkout.preview.tax || latest.preview.subtotal !== this.checkout.preview.subtotal ||
        JSON.stringify(latest.preview.payment_legs) !== JSON.stringify(this.checkout.preview.payment_legs)) throw new GamePriceChanged(latest);
      const due = gameAmountDue(latest.preview);
      const source = !this.checkout.testMode && due > 0 ? this.checkout.sources.find((source) => source.id === this.checkout.sourceId) : undefined;
      if (!this.checkout.testMode && due > 0 && !source) throw new Error("Choose a payment method.");
      const gateways = item?.sku.eligible_payment_gateways;
      if (gateways?.length && (source && !gateways.includes(source.payment_gateway) || walletPaymentAmount(latest.preview) > 0 && !gateways.includes(10))) {
        throw new Error("This payment method is no longer available.");
      }
      if (source && latest.preview.checkout_context?.payment_sources?.some((entry) => entry.id === source.id && !entry.enabled)) throw new Error("This payment method is no longer available.");
      recheck?.();
      const payment = this.checkout.testMode ? {} : await prepareSavedPayment(null, this.checkout.account, source, false, review?.check);
      guardGameCheckout(this.checkout);
      recheck?.();
      const body = { gift: this.checkout.gift, payment_source_id: source?.id, ...payment, expected_amount: latest.preview.amount, expected_currency: latest.preview.currency,
        ...purchaseFields(), load_id: this.checkout.loadId, apply_wallet_balance: this.checkout.applyWalletBalance,
        ...(this.checkout.testMode ? { test_mode: true } : {}),
        ...(this.checkout.delivery ? { gift_info_options: { recipient_id: this.checkout.delivery.recipientId, custom_message: this.checkout.delivery.message, reward_sku_ids: [],
          ...effectFields(this.checkout.delivery) } } : {}),
        ...(this.checkout.applyWalletBalance ? { expected_payment_legs: latest.preview.payment_legs?.map((leg) => ({ payment_gateway: leg.payment_gateway, amount: leg.amount })) } : {}) };
      this.result = await postPayment<PurchaseResult>({ path: `/store/skus/${this.checkout.sku.id}/purchase`, body },
        () => guardGameCheckout(this.checkout), (pending) => { posted = pending; }, review);
      guardGameCheckout(this.checkout);
      this.state = "pending";
    } catch (error) {
      if (error instanceof GamePriceChanged) { this.checkout = error.checkout; this.state = "review"; throw error; }
      if (error instanceof DiscordAPIError && error.status >= 400 && error.status < 500 && error.status !== 408) {
        const body = error.body as typeof error.body & { payment_id?: string; adyen_redirect_url?: string };
        if (!this.checkout.testMode && (error.code === 100047 || error.code === 100029) && validId(body.payment_id)) {
          this.challenge = { id: body.payment_id, redirect: body.adyen_redirect_url, initialized: false };
          this.state = "authentication";
          await this.resumePending();
          return;
        }
        this.state = "review";
      } else this.state = posted ? "pending" : "review";
      throw error;
    }
    await this.settle();
  }
  resume(): Promise<void> {
    guardGameCheckout(this.checkout);
    if (this.task) return this.task;
    if (this.state !== "pending" && this.state !== "authentication") return Promise.reject(new Error("There is no pending purchase to check."));
    this.task = this.resumePending().finally(() => { this.task = undefined; });
    return this.task;
  }
  private async resumePending(): Promise<void> {
    if (this.challenge && !this.challenge.initialized) {
      const source = this.checkout.sources.find((source) => source.id === this.checkout.sourceId);
      const challenge = this.challenge;
      try {
        await authenticatePayment(null, this.checkout.account, challenge.id, source, challenge.redirect, (event) => {
          if (event.type === "redirect-ready") { challenge.redirect = event.url; challenge.initialized = false; }
          else challenge.initialized = true;
        });
      } catch (error) {
        if (error instanceof PaymentRedirectVerificationPending) challenge.initialized = false;
        else if (error instanceof PaymentAuthenticationFailed) { this.challenge = undefined; this.state = "review"; releasePurchase(this); }
        throw error;
      }
    }
    this.state = "pending";
    await this.settle();
  }
  private async settle(): Promise<void> {
    guardGameCheckout(this.checkout);
    if (this.checkout.gift) {
      const gift = this.result?.gift_code;
      const code = typeof gift === "string" ? gift : gift?.code;
      if (code && /^[A-Za-z0-9_-]+$/.test(code) && !this.result?.pending && !this.result?.pendingCustomerAction && !this.result?.redirectConfirmation) {
        this.state = "completed"; releasePurchase(this);
      }
      return;
    }
    const ownership = await checkoutOwnership(this.checkout.applicationId, this.checkout.sku.id, this.checkout, this.checkout.catalog);
    guardGameCheckout(this.checkout);
    const needsNewGrant = this.checkout.testMode || this.checkout.sku.type === 3 && this.checkout.catalog !== "collectibles";
    const now = Date.now();
    if (ownership.owned && (!needsNewGrant || ownership.entitlements.some((entry) => this.newGrant(entry, now)))) {
      this.state = "completed"; releasePurchase(this);
      const rows = this.result?.library_applications;
      if (!this.checkout.testMode && this.checkout.catalog !== "collectibles" && Array.isArray(rows) && rows.some((row) => row != null)) {
        void loadLibrary(true);
      }
    }
  }
}
