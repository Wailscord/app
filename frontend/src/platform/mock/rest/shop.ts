import { DAY, NOW, iso, sf } from "../util";
import { fail, notFound, ok, q1, type Req, type Route } from "./core";
import type { ShopItem, ShopProduct } from "@/stores/actions/shop";
import type { Entitlement, PurchasePreview, PurchaseResult } from "@/views/gameProfile/commerce/data";
import type { OrbOrder } from "@/views/gameProfile/commerce/orbs";
import type { MockState } from "../state";
import { GAME_COMMERCE_FIXTURE, gameCommerceApplication } from "../fixtures/gameCommerce";
import { HOSTING } from "../fixtures/hosting";
import { ME } from "../fixtures/users";
import { dispatch, later } from "../emitter";

const art = new Map<string, string>();
const base = "/media/v1/collectibles-shop/";

export function shopMedia(url: URL) {
  return art.get(url.pathname);
}

function image(path: string, width: number, height: number, content: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${content}</svg>`;
  art.set(base + path, `data:image/svg+xml,${encodeURIComponent(svg)}`);
  return `https://cdn.discordapp.com${base}${path}`;
}

function stars(count: number, width: number, height: number) {
  return Array.from({ length: count }, (_, i) =>
    `<path fill="white" transform="translate(${(i * 193) % width} ${(i * 97) % height}) scale(${0.3 + i % 4 / 4})" d="M0 -6Q0 0 5 0Q0 0 0 6Q0 0 -5 0Q0 0 0 -6"/>`,
  ).join("");
}

function banner(id: string, sky: string, horizon: string, sun: string) {
  return image(`${id}/banner`, 1200, 300, `
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${horizon}"/></linearGradient>
    <rect width="1200" height="300" fill="url(#sky)"/>${stars(80, 1200, 280)}
    <circle cx="907" cy="151" r="130" fill="${sun}" opacity=".1"/><circle cx="907" cy="151" r="109" fill="${sun}" opacity=".2"/>
    <circle cx="907" cy="151" r="88" fill="${sun}"/>
    <path d="M0 245L130 210L340 245L535 140L668 193L726 160L825 215L969 176L1098 100L1200 161V300H0Z" fill="${sky}" opacity=".6"/>
    <path d="M0 260L226 207L482 266L590 215L826 265L924 243L1100 185L1200 192V300H0Z" fill="${sky}"/>`);
}

function decoration(id: string, color: string) {
  const ring = `<circle cx="80" cy="80" r="67" fill="none" stroke="${color}" stroke-width="5"/>
    <ellipse cx="80" cy="80" rx="86" ry="28" fill="none" stroke="${color}" stroke-width="2" transform="rotate(-36 80 80)"/>
    <circle cx="30" cy="133" r="11" fill="${color}"/><circle cx="26" cy="129" r="4" fill="white"/>
    <path fill="${color}" d="M134 3L139 21L155 26L139 31L134 49L129 31L113 26L129 21Z"/>`;
  image(`${id}/static`, 160, 160, ring);
  image(`${id}/animated`, 160, 160, ring);
  return { type: 0, sku_id: id };
}

function effect(id: string, color: string) {
  const src = image(`${id}/preview`, 180, 300, `<path d="M0 0v300h180v-60Q60 320 0 0" fill="${color}" opacity=".65"/>
    <path d="M180 190Q85 280 0 224V300H180" fill="${color}" opacity=".5"/>${stars(40, 180, 300)}`);
  return { type: 1, sku_id: id, thumbnailPreviewSrc: src, reducedMotionSrc: src };
}

function plate(id: string, color: string) {
  const band = `<rect width="300" height="52" fill="${color}"/><circle cx="243" cy="26" r="20" fill="#ffdfa8"/>
    <path d="M118 52L195 15L211 31L232 20L257 44L300 5V52Z" fill="#291b52"/>${stars(14, 300, 52)}`;
  image(`${id}/static`, 300, 52, band);
  image(`${id}/animated`, 300, 52, band);
  return { type: 2, sku_id: id };
}

function prices(amount?: number, orbs?: number) {
  const values = [];
  if (amount != null) values.push({ currency: "usd", amount });
  if (orbs != null) values.push({ currency: "discord_orb", amount: orbs });
  return { 0: { country_prices: { country_code: "US", prices: values } } };
}

const sku = (n: number) => sf(NOW - DAY, n);
const orbit = { sku_id: sku(2), name: "Moonstone", variant_label: "Moonstone", variant_value: "#b0efff", type: 0, items: [decoration(sku(2), "#b0efff")], prices: prices(499, 3500) };
const amber = { ...orbit, sku_id: sku(3), name: "Amber", variant_label: "Amber", variant_value: "#ffc166", items: [decoration(sku(3), "#ffc166")] };
const sky = { sku_id: sku(4), name: "Meteor Shower", type: 1, summary: "Watch shooting stars drift across your profile.", items: [effect(sku(4), "#a887ff")], prices: prices(599) };
const dusk = { sku_id: sku(5), name: "Dusk", type: 2, items: [plate(sku(5), "#6246b4")], prices: prices(undefined, 1800) };
const night = {
  sku_id: sku(0), name: "After Midnight", summary: "Orbit a distant moon and catch a meteor shower.",
  hero_banner_url: banner(sku(0), "#32285f", "#b89aff", "#e2ddff"), unpublished_at: iso(NOW + 7 * DAY),
  products: [
    { sku_id: sku(1), type: 2000, name: "Satellite", summary: "A tiny moon of your own.", variants: [orbit, amber] }, sky, dusk,
    { sku_id: sku(6), name: "Night Sky Bundle", type: 1000, items: [...sky.items, ...dusk.items], bundled_products: [sky, dusk], prices: prices(799) },
  ],
};
const day = {
  sku_id: sku(7), name: "Golden Hour", summary: "The last rays of a summer sunset.",
  hero_banner_url: banner(sku(7), "#822e5d", "#f48468", "#ffe699"),
  products: [
    { sku_id: sku(8), name: "Solar Flare", type: 0, items: [decoration(sku(8), "#ff8864")], prices: prices(399) },
    { sku_id: sku(9), name: "Sunset Ridge", type: 2, items: [plate(sku(9), "#b7495b")], prices: prices(399, 2800) },
    { sku_id: sku(10), name: "Daybreak", type: 1, items: [effect(sku(10), "#ff974f")], premium_type: 2 },
  ],
};
const wideBanner = banner(`${sku(7)}/wide`, "#4a2352", "#e07a5f", "#ffd58c");
const categories = [night, day];
const promotion = { id: sku(90), application_id: "1096190356233670716", display_name: "Meteor Week", reward_type: 1, reward_status: 1, sku_ids: [4, 6].map(sku),
  applies_to_all_skus: false, include_bundles: true, ends_at: iso(NOW + 3 * DAY),
  reward_config: { discount: { id: sku(91), type: 2, amount: 15, fiat_enabled: true } },
  tenant_metadata: { collectibles: { type: "COLLECTION_SALE", collection_id: night.sku_id, countdown_style: "DARK", show_upsell_blocks: true } } };
const collecting = new URLSearchParams(globalThis.location?.search).get("shop-promo");
const voidBanner = new URLSearchParams(globalThis.location?.search).has("void")
  ? "https://cdn.discordapp.com/assets/content/8f774ab3b8482a9fd205e8b7285cc372448c4893d8fe9b50d37ddb70c922240d.png" : undefined;
const collectPromotion = {
  id: sku(92), application_id: "1096190356233670716", display_name: "Night Walk", reward_type: 3, reward_status: collecting === "earned" ? 1 : 2,
  sku_ids: [4].map(sku), ends_at: iso(NOW + 6 * DAY), redemption_ends_at: iso(NOW + 12 * DAY), progress: collecting === "earned" ? null : { current: 2, target: 4 },
  reward_config: { action: { action_type: 2, orbs_back_quantity: 300, sku_ids: [sku(8)] } },
  tenant_metadata: { collectibles: { type: "COLLECT_AND_CLAIM", subtype: collecting === "basic" ? "BASIC" : "TAKEOVER", collection_id: night.sku_id,
    shop_home: { title: "Night Walk", description: "Collect four items before {promotion_end_date}. [Learn more]({help_center_url})", reward_states: null },
    index_page: { description: "Every item on this page counts.", reward_states: null },
    shared: { help_center: { id: "30593690165783" }, progress_indicator: { title: "Collect four, get one free", description: "Your reward waits until {claim_end_date}.",
      assets: { background_url: night.hero_banner_url, reward_preview: { hidden_url: night.hero_banner_url, revealed_url: night.hero_banner_url } },
      style: { content_theme: "dark", progress_color: "#ffd58c" } } } } } };
const products: ShopProduct[] = [...night.products, ...day.products, orbit, amber];
const productById = new Map(products.map((product) => [product.sku_id, product]));
const applicationId = "1096190356233670716";
function wishlistProduct(product: ShopProduct): Record<string, unknown> & { id: string; name: string; product_line: number; application_id: string } {
  return { id: product.sku_id, name: product.name, application_id: applicationId, flags: 4, product_line: 7, type: 2,
    summary: product.summary, prices: product.prices, tenant_metadata: { collectibles: {
      type: product.type, item: product.bundled_products ? undefined : product.items?.[0], premium_type: product.premium_type, option_selector_display_value: product.variant_value,
    } },
    selected_options: product.variant_label ? [{ option_value: product.variant_label }] : [],
    bundled_skus: product.bundled_products?.flatMap(({ sku_id }) => {
      const part = productById.get(sku_id);
      return part ? [wishlistProduct(part)] : [];
    }) };
}
export const wishlistCollectibles = products.filter((p) => p.premium_type == null && !p.variants).map(wishlistProduct);
interface ShopPurchase extends ShopProduct { purchased_at: string; expires_at: string | null; purchase_type: number }
export interface ShopMockState {
  purchases: Map<string, ShopPurchase>;
  orders: Map<string, OrbOrder>;
  orderEntitlements: Map<string, Entitlement[]>;
  receipts: Map<string, PurchaseResult>;
  priceOverrides: Map<string, { amount: number; currency: string }>;
  orbPrices: Map<string, number>;
  profileCollectibles: { sku_id: string; type: number }[];
  guildCollectibles: Map<string, { sku_id: string; type: number }[]>;
  sequence: number;
  pending: boolean;
  decline: boolean;
}
export function shopMockState(): ShopMockState {
  return { purchases: new Map([[dusk.sku_id, { ...structuredClone(dusk), purchased_at: iso(NOW - DAY), expires_at: null, purchase_type: 1 }]]),
    orders: new Map(), orderEntitlements: new Map(), receipts: new Map(), priceOverrides: new Map(), orbPrices: new Map(),
    profileCollectibles: [], guildCollectibles: new Map(), sequence: 0, pending: false, decline: false };
}
export function ownedShopItem(state: ShopMockState, id: string, type: number): ShopItem | undefined {
  for (const purchase of state.purchases.values()) {
    if (purchase.expires_at != null && !(Date.parse(purchase.expires_at) > Date.now()) || purchase.purchase_type === 7 && ME.premium_type !== 2) continue;
    const item = purchase.items?.find((item) => item.sku_id === id && item.type === type);
    if (item) return item;
  }
}
export function shopDecorationAsset(item: ShopItem): string {
  const asset = `offline_collectible_${item.sku_id}`;
  const original = art.get(`${base}${item.sku_id}/static`);
  if (original) {
    art.set(`/avatar-decoration-presets/${asset}.png`, original);
    art.set(`/avatar-decoration-presets/${asset}.webp`, original);
  }
  return asset;
}
function fiatPrice(product: ShopProduct, state: ShopMockState, currency?: string) {
  const override = state.priceOverrides.get(product.sku_id);
  if (override) return override;
  const prices = product.prices?.[ME.premium_type === 2 ? 4 : 0]?.country_prices.prices ?? product.prices?.[0]?.country_prices.prices ?? [];
  return prices.find((price) => price.currency !== "discord_orb" && (!currency || price.currency === currency));
}
function orbPrice(product: ShopProduct, state: ShopMockState) {
  return state.orbPrices.get(product.sku_id) ?? product.prices?.[0]?.country_prices.prices.find((price) => price.currency === "discord_orb")?.amount;
}
function shopQuote(r: Req, s: MockState): PurchasePreview | undefined {
  const product = productById.get(r.params[0]);
  const price = product && fiatPrice(product, s.shop, q1(r, "currency"));
  if (!price) return;
  const apply = q1(r, "apply_wallet_balance") === "true";
  const applied = apply ? Math.min(price.amount, s.gameCommerce.walletBalance) : 0;
  return { amount: price.amount, subtotal: price.amount, tax: 0, tax_inclusive: false, currency: price.currency,
    ...(apply ? { apply_wallet_balance: true, payment_legs: [
      { amount: applied, currency: price.currency, payment_gateway: 10, amount_short: 0, available_balance: s.gameCommerce.walletBalance },
      { amount: price.amount - applied, currency: price.currency, payment_gateway: 1, amount_short: 0 },
    ] } : {}) };
}
export const giftRewards = [sku(8), sku(9), sku(4)];
export function grantGiftReward(s: MockState, id: string) {
  const product = products.find((item) => item.sku_id === id);
  if (product) grantCollectible(s, product);
}
function grantCollectible(s: MockState, product: ShopProduct): Entitlement {
  const entitlement: Entitlement = { id: String(1400000000000090000n + BigInt(++s.shop.sequence)), application_id: applicationId, sku_id: product.sku_id, user_id: ME.id };
  s.shop.purchases.set(product.sku_id, { ...structuredClone(product), purchased_at: new Date().toISOString(), expires_at: null,
    purchase_type: product.premium_type === 2 ? 7 : 1 });
  later(0, () => dispatch("ENTITLEMENT_CREATE", entitlement));
  return entitlement;
}
function refreshOrder(order: OrbOrder, s: MockState): void {
  if (order.status !== 1 && order.status !== 5) return;
  const skuId = order.order_line_items[0].sku_id;
  const product = productById.get(skuId);
  const amount = product && orbPrice(product, s.shop);
  if (amount != null && order.billing_facet.invoice_preview.total !== amount) {
    order.revision++; order.billing_facet.invoice_preview.total = amount; order.billing_facet.invoice_preview.subtotal = amount;
  }
  order.unsatisfied_constraints = s.shop.purchases.has(skuId) ? [{ reason_code: 1003, message: "You already own this offline collectible." }] :
    s.orbs.balance < order.billing_facet.invoice_preview.total ? [{ reason_code: 1000, message: "Not enough offline Orbs." }] : [];
}
const checkoutRoutes: Route[] = [
  { method: "GET", pattern: /^\/store\/skus\/(\d+)$/, matches: (r) => productById.has(r.params[0]), handler: (r, s) => {
    const product = productById.get(r.params[0]);
    if (!product) return notFound("offline collectible");
    return ok({ id: product.sku_id, application_id: applicationId, name: product.name, summary: product.summary, flags: 4, type: 2, product_line: 7, prices: product.prices,
      bundled_sku_ids: product.bundled_products?.map((product) => product.sku_id) });
  } },
  { method: "GET", pattern: /^\/store\/skus\/(\d+)\/purchase$/, matches: (r) => productById.has(r.params[0]), handler: (r, s) => {
    const quote = shopQuote(r, s), id = r.params[0];
    if (!quote) return fail(400, 50035, "This offline collectible has no fiat price.");
    return ok(promotion.sku_ids.includes(id) ? { ...quote, invoice_items: [{ sku_id: id, quantity: 1, amount: quote.amount,
      discounts: [{ discount_id: promotion.reward_config.discount.id }] }] } : quote);
  } },
  { method: "POST", pattern: /^\/store\/skus\/(\d+)\/purchase$/, matches: (r) => productById.has(r.params[0]), handler: (r, s) => {
    const product = productById.get(r.params[0]);
    if (!product) return notFound("offline collectible");
    const key = typeof r.body.load_id === "string" ? r.body.load_id : undefined;
    if (!key) return fail(400, 50035, "Missing offline purchase context.");
    const receipt = s.shop.receipts.get(key);
    if (receipt) return ok(structuredClone(receipt));
    const query = { ...r.query, currency: [String(r.body.expected_currency)], apply_wallet_balance: [String(r.body.apply_wallet_balance === true)] };
    const quote = shopQuote({ ...r, query }, s);
    if (!quote || quote.amount !== r.body.expected_amount || quote.currency !== r.body.expected_currency) return fail(400, 50035, "The offline price changed.");
    const applied = quote.payment_legs?.filter((leg) => leg.payment_gateway === 10).reduce((sum, leg) => sum + leg.amount, 0) ?? 0;
    if (r.body.apply_wallet_balance && JSON.stringify(r.body.expected_payment_legs) !== JSON.stringify(quote.payment_legs?.map((leg) => ({ amount: leg.amount, payment_gateway: leg.payment_gateway })))) return fail(400, 50035, "The offline wallet split changed.");
    const source = s.paymentSources.find((source) => source.id === r.body.payment_source_id && !source.invalid);
    if (quote.amount - applied > 0 && !source) return fail(400, 50035, "Choose an offline payment source.");
    if (!r.body.gift && s.shop.purchases.has(product.sku_id)) return fail(400, 50035, "This offline collectible is already owned.");
    if (s.shop.decline) return fail(402, 0, "Offline payment declined.");
    if (s.shop.pending) { const result = { pending: true }; s.shop.receipts.set(key, result); return ok(result); }
    s.gameCommerce.walletBalance -= applied;
    const result = r.body.gift ? { gift_code: `offline-collectible-${++s.shop.sequence}` } : { entitlements: [grantCollectible(s, product)] };
    s.shop.receipts.set(key, result); return ok(structuredClone(result));
  } },
  { method: "PUT", pattern: /^\/users\/@me\/claim-premium-collectibles-product$/, handler: (r, s) => {
    const product = typeof r.body.sku_id === "string" ? productById.get(r.body.sku_id) : undefined;
    if (!product || product.premium_type !== 2) return fail(400, 50035, "Unknown offline Nitro collectible.");
    if (ME.premium_type !== 2) return fail(403, 50013, "Nitro is required.");
    if (!s.shop.purchases.has(product.sku_id)) grantCollectible(s, product);
    return ok(structuredClone([...s.shop.purchases.values()]));
  } },
  { method: "POST", pattern: /^\/billing\/orders$/, matches: (r) => Array.isArray(r.body.order_line_items) && r.body.order_line_items.some((item) => item && typeof item === "object" && "sku_id" in item && typeof item.sku_id === "string" && productById.has(item.sku_id)), handler: (r, s) => {
    const lines = r.body.order_line_items as { sku_id: string; quantity: number; purchase_type: number }[];
    const facet = r.body.billing_facet as { payment_gateway?: number } | undefined;
    const product = productById.get(lines[0]?.sku_id);
    const amount = product && orbPrice(product, s.shop);
    if (lines.length !== 1 || lines[0].quantity !== 1 || lines[0].purchase_type !== 1 || facet?.payment_gateway !== 8 || amount == null) return fail(400, 50035, "Invalid offline Orbs order.");
    const id = String(1400000000000095000n + BigInt(++s.shop.sequence));
    const order: OrbOrder = { id, revision: 1, status: 1, order_line_items: [{ id: `${id}1`, ...lines[0] }],
      billing_facet: { payment_gateway: 8, invoice_preview: { total: amount, subtotal: amount, tax: 0, currency: "discord_orb" } }, unsatisfied_constraints: [] };
    refreshOrder(order, s); s.shop.orders.set(id, order); return ok(structuredClone(order));
  } },
  { method: "GET", pattern: /^\/billing\/orders\/(\d+)$/, matches: (r, s) => s.shop.orders.has(r.params[0]), handler: (r, s) => {
    const order = s.shop.orders.get(r.params[0]);
    if (!order) return notFound("offline order");
    refreshOrder(order, s); return ok(structuredClone(order));
  } },
  { method: "POST", pattern: /^\/billing\/orders\/(\d+)\/sign$/, matches: (r, s) => s.shop.orders.has(r.params[0]), handler: (r, s) => {
    const order = s.shop.orders.get(r.params[0]);
    if (!order) return notFound("offline order");
    if (order.status === 2 || order.status === 4) return ok(structuredClone(order));
    refreshOrder(order, s);
    if (r.body.expected_revision !== order.revision) return ok(structuredClone(order), 409);
    if (order.unsatisfied_constraints.length || s.shop.decline) return fail(402, 0, "Offline Orbs redemption declined.");
    if (s.shop.pending) { order.status = 4; return ok(structuredClone(order)); }
    const product = productById.get(order.order_line_items[0].sku_id);
    if (!product) return notFound("offline collectible");
    s.orbs.balance -= order.billing_facet.invoice_preview.total; s.orbs.totalRedeemed += order.billing_facet.invoice_preview.total; order.status = 2;
    s.shop.orderEntitlements.set(order.id, [grantCollectible(s, product)]); return ok(structuredClone(order));
  } },
  { method: "GET", pattern: /^\/billing\/orders\/(\d+)\/entitlements$/, matches: (r, s) => s.shop.orders.has(r.params[0]), handler: (r, s) => ok(structuredClone(s.shop.orderEntitlements.get(r.params[0]) ?? [])) },
];

type Category = typeof categories[number];

function storefrontProduct(category: Category, product: ShopProduct) {
  return {
    application_id: applicationId, name: product.name, summary: product.summary, skus: (product.variants ?? [product]).map(wishlistProduct),
    tenant_metadata: { collectibles: { primary_collection_id: category.sku_id } },
  };
}

const itemTypes: Record<number, string> = { 0: "AVATAR_DECORATION", 1: "PROFILE_EFFECT", 2: "NAMEPLATE", 3: "PROFILE_FRAME", 1000: "BUNDLE" };
const searchItems = categories.flatMap((category) => category.products.flatMap((family: ShopProduct) =>
  (family.variants ?? [family]).map((product) => {
    const prices = product.prices?.[0]?.country_prices.prices ?? [];
    const color = product === orbit ? "BLUE" : product === amber ? "YELLOW" : category === night ? "PURPLE" : "ORANGE";
    const theme = category === night ? "SCI_FI" : "NATURE";
    return { category, family, product, color: `COLLECTIBLES_COLOR_${color}`, theme: `COLLECTIBLES_THEME_${theme}`,
      orbs: prices.some((price) => price.currency === "discord_orb"), amount: prices.find((price) => price.currency === "usd")?.amount,
      text: [product.name, family.name, family.summary, category.name, theme.replace("_", "-")].join(" ").toLowerCase() };
  })));

function searchShop(req: Req) {
  const offset = Number(q1(req, "offset")), limit = Number(q1(req, "limit"));
  const { item_types, colors, themes } = req.query;
  const term = q1(req, "search")?.toLowerCase();
  const results = searchItems.filter((row) => (!item_types || item_types.includes(itemTypes[row.product.type])) &&
    (!colors || colors.includes(row.color)) && (!themes || themes.includes(row.theme)) && (!term || row.text.includes(term)) &&
    (q1(req, "orbs_eligible") !== "true" || row.orbs) && (q1(req, "is_first_party") !== "false" || row.category === day));
  if (q1(req, "sort_type") === "price") {
    const direction = q1(req, "sort_direction") === "asc" ? 1 : -1;
    results.sort((a, b) => a.amount == null ? Number(b.amount != null) : b.amount == null ? -1 : (a.amount - b.amount) * direction);
  } else if (q1(req, "sort_type") === "recency") results.reverse();
  return ok({ skus: results.slice(offset, offset + limit).map((row) => row.product.sku_id),
    pagination: { offset, limit, total: results.length, has_more: offset + limit < results.length } });
}

function storefrontCollection(category: typeof categories[number], includeProducts: boolean) {
  return {
    id: category.sku_id, application_id: applicationId, name: category.name, description: category.summary,
    unpublish_settings: "unpublished_at" in category ? { will_unpublish_at: category.unpublished_at } : undefined,
    tenant_metadata: { collectibles: { hero_banner_url: category.hero_banner_url, featured_block_url: category.hero_banner_url } },
    products: includeProducts ? category.products.map((product) => storefrontProduct(category, product)) : undefined,
  };
}

export const shopRoutes: Route[] = [
  ...checkoutRoutes,
  { method: "GET", pattern: /^\/storefront\/collections$/, handler: (req) => ok({
    collections: categories.filter((category) => req.query.collection_ids?.includes(category.sku_id)).map((category) => storefrontCollection(category, true)),
  }) },
  { method: "GET", pattern: /^\/storefront\/collections\/applications$/, handler: (req) => {
    if (q1(req, "application_id") !== applicationId) return notFound("application");
    const offset = Number(q1(req, "offset") ?? 0), limit = Number(q1(req, "limit"));
    return ok({ total: categories.length, collections: categories.slice(offset, offset + limit)
      .map((category) => storefrontCollection(category, q1(req, "include_products") !== "false")) });
  } },
  { method: "GET", pattern: /^\/shop\/search$/, handler: searchShop },
  { method: "GET", pattern: /^\/storefront\/products\/sku\/(\d+)$/, handler: ({ params }) => params[0] === HOSTING.small || params[0] === HOSTING.big
    ? ok({ id: params[0], tenant_metadata: { guild_monetization: { game_server: { instructions: {
      pc: ["Open **Multiplayer** from the main menu.", "Select **Add Server** and paste the server address.", "Select **Join**."] } } } } })
    : notFound("game server plan") },
  { method: "GET", pattern: /^\/storefront\/products\/skus$/, handler: (req) => {
    const requested = new Set(req.query.sku_ids);
    const families = new Map<string, ReturnType<typeof storefrontProduct>>();
    for (const { category, family, product } of searchItems) {
      if (requested.has(product.sku_id)) families.set(family.sku_id, storefrontProduct(category, family));
    }
    return ok({ products: [...families.values()].reverse() });
  } },
  { method: "GET", pattern: /^\/collectibles-categories\/v2$/, handler: () => ok({ categories: structuredClone(categories) }) },
  { method: "GET", pattern: /^\/users\/@me\/valid-collectibles-gift-recipient$/, handler: (req) => ok({ valid: q1(req, "sku_id") !== dusk.sku_id }) },
  { method: "GET", pattern: /^\/storefront\/promotions$/, handler: (req) => ok({ promotions: req.query.application_ids?.includes(applicationId) ? [collecting ? collectPromotion : promotion] : [] }) },
  { method: "GET", pattern: /^\/applications\/(\d+)\/public$/, matches: (r) => r.params[0] === gameCommerceApplication.id, handler: () => ok({ ...gameCommerceApplication, description: "" }) },
  { method: "POST", pattern: /^\/storefront\/promotions\/(\d+)\/claim$/, matches: (r) => r.params[0] === collectPromotion.id, handler: (_r, s) => {
    if (collectPromotion.reward_status !== 1) return fail(400, 50035, "The reward is not ready.");
    const reward = products.find((product) => product.sku_id === sku(8));
    if (reward) grantCollectible(s, reward);
    collectPromotion.reward_status = 4;
    return ok(structuredClone(collectPromotion));
  } },
  { method: "GET", pattern: /^\/collectibles-shop$/, handler: (req) => {
    const orbs = q1(req, "tab") === "orbs";
    const hero = orbs ? day : night;
    const popular = orbs ? [5, 1, 9] : [1, 4, 5, 8, 6, 9, 10];
    return ok({ categories, shop_blocks: [
      { type: 0, category_sku_id: hero.sku_id, name: hero.name, summary: hero.summary, hero_banner_url: orbs && voidBanner || hero.hero_banner_url, ranked_sku_ids: [6, 4, 5].map(sku) },
      { type: 3, title: orbs ? "Orbs Exclusives" : "Golden Hour is here", body: "Warm up your profile with the last rays of summer.", wide_banner_url: wideBanner,
        banner_text_color: "#fff", cta_route: orbs ? undefined : `/shop/collection/${day.sku_id}`, is_dismissible: true, dismissible_content_version: 1 },
      ...(orbs ? [] : [{ type: 1, subblocks: [night, day].map((category) => ({ category_sku_id: category.sku_id, name: category.name,
        body_text: category.summary, asset_url: category.hero_banner_url })) }]),
      { type: 2, sorted_sku_ids: { popular: popular.map(sku), recommended: [...popular].reverse().map(sku) } },
      ...(orbs ? [] : [{ type: 9, application_id: GAME_COMMERCE_FIXTURE.applicationId, header_text: "New in the game shop", subheader_text: "Gear for your next voyage.",
        gradient_colors: ["#273c8a", "#7d3cff"], gradient_angle: 90, sku_ids: [GAME_COMMERCE_FIXTURE.skuId, GAME_COMMERCE_FIXTURE.bundleId], end_time: iso(NOW + 2 * DAY), cta_type: "storefront",
        terms_url: "https://discord.com/terms" }]),
      ...(orbs ? [] : [{ type: 4, name: "Picked for You", ranked_sku_ids: [4, 1, 5, 8].map(sku) }, { type: 12, is_dismissible: true }]),
    ] });
  } },
  { method: "GET", pattern: /^\/users\/@me\/collectibles-purchases$/, handler: (_r, s) => ok(structuredClone([...s.shop.purchases.values()])) },
  { method: "GET", pattern: /^\/collectibles-products\/(\d+)$/, handler: ({ params }) => {
    const product = products.find((p) => p.sku_id === params[0]);
    return product ? ok(product) : notFound("collectible");
  } },
];
