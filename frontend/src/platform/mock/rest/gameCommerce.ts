import type { Entitlement, PurchasePreview, PurchaseResult } from "@/views/gameProfile/commerce/data";
import { addLibraryBundle } from "./activity";
import type { OrbOrder } from "@/views/gameProfile/commerce/orbs";
import { dispatch, later } from "../emitter";
import { APPLICATION_TEST_MODE_FIXTURE as testIds, GAME_COMMERCE_FIXTURE as ids, gameCommerceApplication, type GameCommerceMockState } from "../fixtures/gameCommerce";
import { accounts, ME } from "../fixtures/users";
import { orbitApp } from "../fixtures/channelActivity";
import { activeAccount } from "../app";
import type { MockState } from "../state";
import { fail, noContent, notFound, ok, q1, type Route, type Req } from "./core";

const params = new URLSearchParams(globalThis.location?.search);
const restriction = params.get("billingRestriction");
const eligibility = params.get("gameEligibility");

export function offlineBillingFailure(state: GameCommerceMockState) {
  if (restriction === "spending") return fail(400, 100151, "Offline spending limit reached.");
  if (restriction === "age") return fail(400, 100166, "Offline regional age restriction.");
  if (state.decline) return fail(402, 50051, "The offline payment was declined.");
  if (state.pending) return ok({ pending: true });
}

function entitlement(state: GameCommerceMockState, skuId: string, applicationId: string, sandbox: boolean): Entitlement {
  return { id: String(1400000000000082000n + BigInt(state.sequence++)), sku_id: skuId, application_id: applicationId, user_id: ME.id, type: sandbox ? 4 : 1, ends_at: null };
}
function price(state: GameCommerceMockState, skuId: string): number { return skuId === ids.bundleId ? state.amount + 300 : state.amount; }
export function purchaseQuote(state: GameCommerceMockState, request: Req, amount: number): PurchasePreview {
  const apply = q1(request, "apply_wallet_balance") === "true";
  const wallet = apply ? Math.min(amount, state.walletBalance) : 0;
  const legs = apply ? [{ payment_gateway: 10, amount: wallet, currency: state.currency }, ...(wallet < amount ? [{ payment_gateway: 1, amount: amount - wallet, currency: state.currency }] : [])] : undefined;
  return { amount, subtotal: amount, tax: 0, tax_inclusive: false, currency: state.currency, apply_wallet_balance: apply, payment_legs: legs };
}
export function offlinePurchase(r: Req, s: MockState, item: {
  applicationId: string; amount: number; grants: Entitlement[]; sandbox?: boolean; repeatable?: boolean;
}) {
  const state = s.gameCommerce;
  const { applicationId, amount, grants, sandbox, repeatable } = item;
  const key = `${sandbox ? "test:" : ""}${String(r.body.load_id)}:${r.params[0]}`;
  const previous = state.purchases.get(key);
  if (previous) return ok(structuredClone(previous));
  if (r.body.expected_amount !== amount || r.body.expected_currency !== state.currency) return fail(400, 50035, "The offline price changed.");
  const failure = offlineBillingFailure(state);
  if (failure) return failure;
  const applied = r.body.apply_wallet_balance === true ? Math.min(amount, state.walletBalance) : 0;
  const source = s.paymentSources.find((entry) => entry.id === r.body.payment_source_id && !entry.invalid);
  if (!sandbox && applied < amount && !source) return fail(400, 50035, "Choose an offline payment source.");
  const expectedLegs = r.body.expected_payment_legs;
  if (applied > 0 && (!Array.isArray(expectedLegs) || !expectedLegs.some((leg) => typeof leg === "object" && leg !== null && "payment_gateway" in leg && leg.payment_gateway === 10 && "amount" in leg && leg.amount === applied))) return fail(400, 50035, "The offline gift card balance changed.");
  const now = Date.now();
  if (!repeatable && r.body.gift !== true && grants.some((entry) => entry.sku_id === r.params[0] && (entry.type !== 4 || sandbox) &&
      !entry.deleted && !entry.consumed && (entry.starts_at == null || Date.parse(entry.starts_at) <= now) &&
      (entry.ends_at == null || Date.parse(entry.ends_at) > now))) {
    return fail(400, 50035, "You already own the offline item.");
  }
  if (!sandbox) state.walletBalance -= applied;
  const result: PurchaseResult = r.body.gift === true ? { gift_code: `offline-demo-${state.sequence++}` } : { entitlements: [entitlement(state, r.params[0], applicationId, !!sandbox)] };
  if (result.entitlements) {
    grants.push(...result.entitlements);
    if (!sandbox && applicationId === ids.applicationId && r.params[0] === ids.bundleId) {
      result.library_applications = [addLibraryBundle(s, ids.gameId, ids.bundleId)];
    }
    if (!sandbox) for (const entry of result.entitlements) later(0, () => dispatch("ENTITLEMENT_CREATE", entry));
  }
  state.purchases.set(key, result);
  return ok(structuredClone(result));
}

function permitted(state: GameCommerceMockState, applicationId: string): state is GameCommerceMockState & { testMode: NonNullable<GameCommerceMockState["testMode"]> } {
  const fixture = state.testMode;
  return fixture != null && fixture.mode !== "denied" && fixture.applicationId === applicationId && accounts.primary && activeAccount(ME.id);
}
export function sandboxAccess(state: GameCommerceMockState, id = ids.applicationId): state is GameCommerceMockState & { testMode: NonNullable<GameCommerceMockState["testMode"]> } {
  return permitted(state, id) && state.testMode.authorized;
}
function recordSandboxRequest(state: GameCommerceMockState, request: Req): void {
  state.testMode?.requests.push({ method: request.method, path: request.path, query: structuredClone(request.query), body: structuredClone(request.body) });
}
function sandboxPurchase(state: GameCommerceMockState, request: Req, marker: boolean) {
  recordSandboxRequest(state, request);
  if (!sandboxAccess(state)) return fail(403, 50001, "The offline developer account cannot access this application's Test Mode.");
  if (!marker) return fail(400, 50035, "An explicit Test Mode request is required by this offline fixture.");
}
export const applicationTestModeRoutes: Route[] = [
  { method: "GET", pattern: /^\/applications-with-assets$/, handler: (r, s) => {
    const state = s.gameCommerce;
    if (!permitted(state, orbitApp.id) || q1(r, "with_team_applications") !== "true") return ok([]);
    const now = Date.now();
    return ok([{ ...orbitApp, embedded_surfaces: [0], embedded_activity_config: {
      supported_platforms: ["web"], activity_preview_video_asset_id: "1400000000000081002",
      client_platform_config: { web: { label_type: 2, label_from: new Date(now - 60_000).toISOString(), label_until: new Date(now + 86_400_000).toISOString() } },
    }, description: "A quiet farming adventure among the stars.", cover_id: orbitApp.id }]);
  } },
  { method: "GET", pattern: /^\/applications$/, handler: (r, s) => {
    const state = s.gameCommerce, id = state.testMode?.applicationId;
    return ok(id && permitted(state, id) && q1(r, "with_team_applications") === "true" ? [{ id }] : []);
  } },
  { method: "GET", pattern: /^\/activities\/(\d+)\/test-mode$/, matches: (_r, s) => s.gameCommerce.testMode != null, handler: (r, s) => {
    const state = s.gameCommerce;
    recordSandboxRequest(state, r);
    if (!permitted(state, r.params[0])) return fail(403, 50001, "Only the owner or a developer on the application's team can use Test Mode.");
    state.testMode.authorized = true;
    return noContent();
  } },
  { method: "GET", pattern: /^\/applications\/(\d+)\/public$/, matches: (r, s) => s.gameCommerce.testMode != null && (r.params[0] === ids.applicationId || r.params[0] === orbitApp.id),
    handler: (r) => ok(r.params[0] === orbitApp.id
      ? { ...orbitApp, description: "A quiet farming adventure among the stars.", bot: { id: orbitApp.id }, embedded_surfaces: [0], flags: 0,
        integration_types_config: { 1: { oauth2_install_params: { scopes: ["applications.commands"] } } }, embedded_activity_config: { supported_platforms: ["web"] } }
      : { ...gameCommerceApplication, embedded_surfaces: [], primary_sku_id: ids.skuId, flags: 1 << 10,
        linked_games: [{ id: ids.gameId, application: { id: ids.gameId, type: 5, name: gameCommerceApplication.name } }] }) },
  { method: "GET", pattern: /^\/applications\/(\d+)\/branches$/, matches: (_r, s) => s.gameCommerce.testMode != null, handler: (r, s) => {
    const state = s.gameCommerce;
    recordSandboxRequest(state, r);
    if (!permitted(state, r.params[0]) || !state.testMode?.authorized) return fail(403, 50001, "Missing offline developer access.");
    if (state.testMode.mode === "branches-error") return fail(503, 0, "Offline branches are temporarily unavailable.");
    return ok(r.params[0] === ids.applicationId ? [
      { id: ids.applicationId, name: "master", created_at: "2025-07-12T12:00:00.000Z", primary_sku_id: ids.skuId },
      { id: testIds.betaBranchId, name: "Lantern workshop beta", created_at: "2025-07-13T12:00:00.000Z", primary_sku_id: ids.bundleId },
    ] : []);
  } },
  { method: "GET", pattern: /^\/partner-sdk\/applications\/(\d+)\/storefronts\/preview$/, matches: (_r, s) => s.gameCommerce.testMode != null, handler: (r, s) => {
    const state = s.gameCommerce;
    recordSandboxRequest(state, r);
    if (r.params[0] !== ids.applicationId || !sandboxAccess(state)) return fail(403, 50001, "Missing offline storefront preview access.");
    return ok(state.testMode.storefronts.map(({ id, title, published_at }) => ({ id, title, published_at, logo_asset_id: null, light_theme_logo_asset_id: null })));
  } },
  { method: "GET", pattern: /^\/partner-sdk\/applications\/(\d+)\/storefront\/(\d+)\/preview$/, matches: (_r, s) => s.gameCommerce.testMode != null, handler: (r, s) => {
    const state = s.gameCommerce;
    const rejected = sandboxPurchase(state, r, q1(r, "test_mode") === "true");
    if (rejected) return rejected;
    if (r.params[0] !== ids.applicationId) return fail(403, 50001, "Missing offline storefront preview access.");
    const storefront = state.testMode?.storefronts.find((entry) => entry.id === r.params[1]);
    return storefront ? ok(structuredClone(storefront)) : notFound("offline storefront preview");
  } },
];
const shopLayout = new URLSearchParams(globalThis.location?.search).get("shop-layout") === "1";
const layoutArt = (color: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 300"><rect width="800" height="300" fill="${color}"/><circle cx="650" cy="150" r="110" fill="#fff3"/></svg>`)}`;
const layoutBlocks = (skuIds: string[]) => [
  { block: "FullHero", banner_src: layoutArt("#5865f2"), href: "/shop", children: [{ block: "Heading", variant: "heading-xl/semibold", content: "Server layout" }] },
  { block: "NarrowContent", children: [
    { block: "Carousel", slide_duration: 4000, children: ["#eb459e", "#3ba55c"].map((color) => (
      { block: "ContainedHero", banner_src: { dark: layoutArt(color), light: layoutArt(color) }, href: "/shop", children: [{ block: "Text", content: `Slide ${color}` }] })) },
    { block: "Section", children: [{ block: "Stack", direction: "horizontal", children: [
      { block: "FeaturedChip", background_image: layoutArt("#faa61a"), href: "/shop", cta_text: "COLLECTIBLES_SHOP_THE_VAULT_COLLECTION" },
      { block: "Card", children: [{ block: "GradientBackground", colors: ["#5865f2", "#eb459e"], angle: 90, children: [{ block: "Tooltip", text: "TAKE_ME_THERE", children: [{ block: "Text", content: "Gradient" }] }] }] },
      { block: "Button", href: "/quest-home", cta_text: "GO_TO_QUEST_HOME_CTA" }] }] },
    { block: "FeaturedCollection", background_image: layoutArt("#ed4245"), href: "/shop", cta_text: "COLLECTIBLES_SHOP_THE_COLLECTION" },
    { block: "Section", children: [{ block: "InteractiveHScroll", gap: 16, children: [...skuIds, ...skuIds, ...skuIds].map((sku_id) => ({ block: "ShopProductCard", sku_id })) }] },
    { block: "SubLayout", tenant_id: "game-shop", layout_id: "nested" },
    { block: "Skeleton", children: [{ block: "Section", children: ["Loading"] }] },
    { block: "Grid", columns: 3, children: [{ block: "SkuList", sku_ids: skuIds }] }] }];
export const gameCommerceRoutes: Route[] = [
    { method: "GET", pattern: /^\/storefront\/pricing$/, matches: (r) => q1(r, "sku_ids") === ids.skuId || q1(r, "sku_ids") === ids.bundleId,
      handler: (_r, s) => ok(structuredClone(s.gameCommerce.storefront.storefront_pricing)) },
    { method: "GET", pattern: /^\/partner-sdk\/storefront-config$/, handler: () => ok({
      ...(shopLayout && { game_shop_template: { tenant_id: "game-shop", template_id: "offline" } }),
      storefronts: [{ application_id: ids.applicationId, game_id: ids.gameId, guild_id: gameCommerceApplication.guild_id }] }) },
    { method: "GET", pattern: /^\/templates\/game-shop\/offline$/, handler: (r, s) => {
      const page = s.gameCommerce.storefront.pages[Number(q1(r, "page_index"))];
      return page ? ok({ id: "offline", children: layoutBlocks(page.sku_ids) }) : notFound("offline shop layout");
    } },
    { method: "GET", pattern: /^\/layouts\/game-shop\/nested$/, handler: () => ok({ id: "nested", children: [{ block: "Text", content: "GLOBAL_DISCOVERY_QUESTS_HOME_ORBS_INTRO_DESCRIPTION" }] }) },
    { method: "GET", pattern: /^\/partner-sdk\/(applications|guilds)\/(\d+)\/application-storefront$/,
      matches: (r) => r.params[1] === (r.params[0] === "guilds" ? gameCommerceApplication.guild_id : ids.applicationId), handler: (r, s) => {
      if (q1(r, "test_mode") === "true") {
        const rejected = sandboxPurchase(s.gameCommerce, r, true);
        if (rejected) return rejected;
      }
      return ok(structuredClone(s.gameCommerce.testMode?.storefronts[0] ?? s.gameCommerce.storefront));
    } },
    { method: "GET", pattern: /^\/partner-sdk\/(?:applications\/(\d+)\/storefront|guilds\/(\d+)\/application-storefront)\/skus\/(\d+)$/,
      matches: (r) => r.params[0] === ids.applicationId || r.params[1] === gameCommerceApplication.guild_id, handler: (r, s) => {
      const state = s.gameCommerce;
      if (q1(r, "test_mode") === "true") {
        const rejected = sandboxPurchase(state, r, true);
        if (rejected) return rejected;
      }
      const listings = q1(r, "test_mode") === "true" ? state.testMode?.storefronts[1]?.store_listings : state.listings;
      const listing = listings?.find((entry) => entry.sku.id === r.params[2]);
      return listing ? ok({ store_listing: structuredClone(listing), assets: [] }) : notFound("offline shop item");
    } },
    { method: "POST", pattern: /^\/partner-sdk\/applications\/(\d+)\/storefront\/skus\/(\d+)\/eligibility$/, matches: (r) => r.params[0] === ids.applicationId, handler: (r, s) => {
      const state = s.gameCommerce, interaction_id = String(1400000000000083000n + BigInt(state.sequence++));
      later(eligibility === "late-denial" ? 8500 : 0, () => dispatch("SOCIAL_LAYER_SKU_PURCHASE_ELIGIBILITY_RESPONSE", {
        application_id: ids.applicationId, sku_id: r.params[1], recipient_id: ME.id, interaction_id,
        eligible: eligibility !== "denied" && eligibility !== "late-denial",
      }));
      return ok({ interaction_id });
    } },
    { method: "GET", pattern: /^\/users\/@me\/applications\/(\d+)\/entitlements$/, matches: (r) => r.params[0] === ids.applicationId, handler: (_r, s) => ok(structuredClone(s.gameCommerce.entitlements)) },
    { method: "GET", pattern: /^\/users\/@me\/billing\/wallet\/(\d+)\/information$/, matches: (r) => r.params[0] === ids.walletId, handler: (_r, s) => ok({ balance: s.gameCommerce.walletBalance, currency: s.gameCommerce.currency }) },
    { method: "GET", pattern: /^\/store\/skus\/(\d+)\/purchase$/, matches: (r) => r.params[0] === ids.skuId || r.params[0] === ids.bundleId, handler: (r, s) => {
      if (s.gameCommerce.testMode || q1(r, "test_mode") === "true") {
        const rejected = sandboxPurchase(s.gameCommerce, r, q1(r, "test_mode") === "true");
        if (rejected) return rejected;
      }
      return ok(purchaseQuote(s.gameCommerce, r, price(s.gameCommerce, r.params[0])));
    } },
    { method: "POST", pattern: /^\/store\/skus\/(\d+)\/purchase$/, matches: (r) => r.params[0] === ids.skuId || r.params[0] === ids.bundleId, handler: (r, s) => {
      const state = s.gameCommerce, amount = price(state, r.params[0]);
      const sandbox = state.testMode != null || r.body.test_mode === true;
      if (sandbox) {
        const rejected = sandboxPurchase(state, r, r.body.test_mode === true);
        if (rejected) return rejected;
      }
      return offlinePurchase(r, s, { applicationId: ids.applicationId, amount, sandbox, grants: state.entitlements });
    } },
    { method: "POST", pattern: /^\/billing\/orders$/, matches: (r) => Array.isArray(r.body.order_line_items) && r.body.order_line_items.some((entry) => typeof entry === "object" && entry !== null && "sku_id" in entry && entry.sku_id === ids.skuId), handler: (r, s) => {
      const state = s.gameCommerce;
      const applicationFacet = r.body.application_facet;
      const testMode = typeof applicationFacet === "object" && applicationFacet !== null && "test_mode" in applicationFacet && applicationFacet.test_mode === true;
      const sandbox = state.testMode != null || testMode;
      if (sandbox) {
        const rejected = sandboxPurchase(state, r, testMode);
        if (rejected) return rejected;
      }
      const id = String(1400000000000084000n + BigInt(state.sequence++));
      const facet = r.body.billing_facet as { payment_gateway?: number } | undefined;
      if (facet?.payment_gateway !== 8) return fail(400, 50035, "Offline Orbs checkout requires its own gateway.");
      const order: OrbOrder = { id, revision: 1, status: 1, order_line_items: [{ id: `${id}1`, sku_id: ids.skuId, quantity: 1, purchase_type: 1 }],
        billing_facet: { payment_gateway: 8, invoice_preview: { total: 1200, subtotal: 1200, tax: 0, currency: "discord_orb" } }, unsatisfied_constraints: state.entitlements.some((entry) => entry.sku_id === ids.skuId) ? [{ reason_code: 1003, message: "You already own this offline item." }] : !sandbox && state.orbs.balance < 1200 ? [{ reason_code: 1000, message: "Not enough offline Orbs." }] : [] };
      if (restriction === "spending") order.unsatisfied_constraints.push({ reason_code: 1035, message: "Offline spending limit reached." });
      state.orders.set(id, order);
      if (sandbox) state.testMode?.orders.add(id);
      return ok(structuredClone(order));
    } },
    { method: "GET", pattern: /^\/billing\/orders\/(\d+)$/, matches: (r, s) => s.gameCommerce.orders.has(r.params[0]), handler: (r, s) => ok(structuredClone(s.gameCommerce.orders.get(r.params[0]))) },
    { method: "POST", pattern: /^\/billing\/orders\/(\d+)\/sign$/, matches: (r, s) => s.gameCommerce.orders.has(r.params[0]), handler: (r, s) => {
      const state = s.gameCommerce, order = state.orders.get(r.params[0]);
      if (!order) return notFound("offline order");
      const sandbox = state.testMode?.orders.has(order.id) === true;
      if (sandbox) {
        recordSandboxRequest(state, r);
        if (!sandboxAccess(state)) return fail(403, 50001, "Missing offline sandbox order access.");
      }
      if (order.status === 2 || order.status === 4) return ok(structuredClone(order));
      if (r.body.expected_revision !== order.revision) return ok(structuredClone(order), 409);
      if (order.unsatisfied_constraints.length) return ok(structuredClone(order), 400);
      if (state.pending) { order.status = 4; return ok(structuredClone(order)); }
      if (state.decline || !sandbox && state.orbs.balance < order.billing_facet.invoice_preview.total) { order.status = 5; order.unsatisfied_constraints = [{ reason_code: 1000, message: "Offline redemption declined." }]; return ok(structuredClone(order)); }
      if (!sandbox) { state.orbs.balance -= order.billing_facet.invoice_preview.total; state.orbs.totalRedeemed += order.billing_facet.invoice_preview.total; }
      order.status = 2;
      const entry = entitlement(state, ids.skuId, ids.applicationId, sandbox); state.entitlements.push(entry); state.orderEntitlements.set(order.id, [entry]);
      if (!sandbox) later(0, () => dispatch("ENTITLEMENT_CREATE", entry));
      return ok(structuredClone(order));
    } },
    { method: "GET", pattern: /^\/billing\/orders\/(\d+)\/entitlements$/, matches: (r, s) => s.gameCommerce.orders.has(r.params[0]), handler: (r, s) => ok(structuredClone(s.gameCommerce.orderEntitlements.get(r.params[0]) ?? [])) },
];
